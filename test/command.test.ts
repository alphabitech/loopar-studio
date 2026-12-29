/** The command `loopar`: what is its own, what it hands to a Loopar, how it is installed and brought up to date. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pkg from "../package.json" with { type: "json" };
import { bestBun } from "../src/engine/loopar.ts";
import { target } from "../src/upgrade.ts";

const HERE = path.join(import.meta.dirname, "..");
const TMP = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "studio-command-"));
const LP = path.join(TMP, "My Loopar");
const OUT = path.join(TMP, "out");
const ENV = { ...process.env, LOOPAR_HOME: path.join(TMP, "home"), HOME: TMP, SHELL: "/bin/zsh", ZDOTDIR: "" } as Record<string, string>;

const write = (file: string, text: string) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };

async function run(command: string[], cwd: string, env = {}) {
  const p = Bun.spawn(command, { cwd, env: { ...ENV, ...env }, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { out, err, code };
}
const loopar = (args: string[], cwd: string) => run([process.execPath, path.join(HERE, "src/index.ts"), ...args], cwd);

beforeAll(() => {
  write(path.join(LP, "package.json"), "{}");
  write(path.join(LP, "packages/loopar/package.json"), "{}");
  write(path.join(LP, "bin/cli/index.js"), "console.log(JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() })); process.exit(7);");
  fs.mkdirSync(path.join(LP, "apps/shop/modules"), { recursive: true });
  fs.mkdirSync(OUT);
});
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

describe("the command", () => {
  test("inside a Loopar, what isn't its own goes to it, from any folder, with how it ends", async () => {
    const { out, code } = await loopar(["backup", "create", "--all"], path.join(LP, "apps/shop/modules"));
    expect(JSON.parse(out)).toEqual({ args: ["backup", "create", "--all"], cwd: LP });
    expect(code).toBe(7);
  });
  test("outside of one it says so", async () => {
    const { err, code } = await loopar(["restart"], OUT);
    expect(err).toContain("isn't inside one");
    expect(code).toBe(2);
  });
  test("its own ones are never handed over", async () => {
    expect((await loopar(["--version"], LP)).out.trim()).toBe(pkg.version);
    expect((await loopar(["--help"], LP)).out).toContain("loopar install");
    expect((await loopar(["list"], LP)).code).toBe(0);
    expect((await loopar(["upgrade"], LP)).err).toContain("git pull");
  });
});

test("of the Buns there are, the first that is new enough; if none is, the first", () => {
  const bun = (name: string, says: string) => { const f = path.join(TMP, "buns", name); write(f, `#!/bin/sh\necho ${says}\n`); fs.chmodSync(f, 0o755); return f; };
  const old = bun("old", "1.4.5"), good = bun("good", "1.5.0"), next = bun("next", "2.0.1"), odd = bun("odd", "hello");
  expect(bestBun([null, odd, old, path.join(TMP, "none"), good, next])).toEqual({ file: good, version: "1.5.0", old: false });
  expect(bestBun([old, odd])).toEqual({ file: old, version: "1.4.5", old: true });
  expect(bestBun([odd, undefined])).toBeNull();
});

describe.skipIf(!target())("install.sh and upgrade", () => {
  const files = new Map<string, Uint8Array | string>();
  const name = `${target()}.tar.gz`;
  let server: ReturnType<typeof Bun.serve>;

  /** Something that says it is that version, packed as the program is. */
  function publish(version: string) {
    const dir = fs.mkdtempSync(path.join(TMP, "made-"));
    fs.writeFileSync(path.join(dir, "loopar"), `#!/bin/sh\necho ${version}\n`, { mode: 0o755 });
    Bun.spawnSync(["tar", "-czf", "it.tar.gz", "loopar"], { cwd: dir });
    const packed = fs.readFileSync(path.join(dir, "it.tar.gz"));
    files.set(name, packed).set("version.txt", `${version}\n`).set("SHA256SUMS", `${new Bun.CryptoHasher("sha256").update(packed).digest("hex")}  ${name}\n`);
  }
  beforeAll(() => { server = Bun.serve({ port: 0, fetch: (r) => { const f = files.get(new URL(r.url).pathname.slice(1)); return f === undefined ? new Response("", { status: 404 }) : new Response(f as BodyInit); } }); });
  afterAll(() => server.stop(true));

  const from = () => ({ LOOPAR_DOWNLOAD: `http://127.0.0.1:${server.port}` });
  const sh = () => run(["sh", path.join(HERE, "install.sh")], OUT, from());
  const there = path.join(TMP, "home/bin/loopar");
  const says = () => Bun.spawnSync([there]).stdout.toString().trim();

  test("runs in the sh of a Mac: what isn't ASCII right after a variable is part of its name there", () => {
    expect(fs.readFileSync(path.join(HERE, "install.sh"), "utf8").match(/\$\w+[^\x00-\x7f]/g)).toBeNull();
  });
  test("installs it, and adds it to the PATH once", async () => {
    publish("1.2.0");
    for (let i = 0; i < 2; i++) expect((await sh()).code).toBe(0);
    expect(says()).toBe("1.2.0");
    expect(fs.readFileSync(path.join(TMP, ".zshrc"), "utf8").split("# Loopar Studio")).toHaveLength(2);
  }, 30_000);
  test("what isn't what was published isn't installed", async () => {
    publish("1.3.0");
    files.set("SHA256SUMS", `${"0".repeat(64)}  ${name}\n`);
    const { err, code } = await sh();
    expect(code).toBe(1);
    expect(err).toContain("isn't what was published");
    expect(says()).toBe("1.2.0");
  }, 30_000);

  const upgrade = () => run([process.execPath, "-e", `process.exit(await (await import(${JSON.stringify(path.join(HERE, "src/upgrade.ts"))})).upgrade(${JSON.stringify(there)}, true))`], OUT, from());
  test("upgrade: the same check, the last one over it, and nothing when it is the last", async () => {
    publish("99.0.0");
    const good = files.get("SHA256SUMS")!;
    files.set("SHA256SUMS", `${"0".repeat(64)}  ${name}\n`);
    expect((await upgrade()).code).toBe(1);
    expect(says()).toBe("1.2.0");
    files.set("SHA256SUMS", good);
    expect((await upgrade()).out).toContain("✓ Loopar Studio 99.0.0");
    expect(says()).toBe("99.0.0");
    publish(pkg.version);
    expect((await upgrade()).out).toContain("is the last one");
    expect(says()).toBe("99.0.0");
  }, 30_000);
});
