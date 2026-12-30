/** How it is installed: install.sh for the manager, and Loopar Studio as its plugin. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pkg from "../package.json" with { type: "json" };
import { makeStudio } from "../bin/pack.ts";

const HERE = path.join(import.meta.dirname, ".."), TMP = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "loopar-command-")), HOME = path.join(TMP, "home"), OUT = path.join(TMP, "out");
const BUN = /^BUN=(.+)$/m.exec(fs.readFileSync(path.join(HERE, "install.sh"), "utf8"))![1]!, NAME = "loopar-studio.tar.gz";
const files = new Map<string, Uint8Array | string>();
let server: ReturnType<typeof Bun.serve>;

async function run(command: string[]) {
  const p = Bun.spawn(command, { cwd: OUT, env: { PATH: "/usr/bin:/bin:/usr/sbin", HOME: TMP, LOOPAR_HOME: HOME, SHELL: "/bin/zsh", LOOPAR_DOWNLOAD: `http://127.0.0.1:${server.port}`, NO_PROXY: "127.0.0.1" }, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { out: out + err, code };
}
const loopar = (...args: string[]) => run([path.join(HOME, "bin/loopar"), ...args]);

beforeAll(() => {
  fs.mkdirSync(OUT);
  // Its Bun is there already: bringing one is in manager.test.ts.
  fs.mkdirSync(path.join(HOME, "bun", BUN), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(HOME, "bun", BUN, "bun"));
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => { const f = files.get(new URL(r.url).pathname.slice(1)); return f === undefined ? new Response("", { status: 404 }) : new Response(f as BodyInit); } });
});
afterAll(() => { server.stop(true); fs.rmSync(TMP, { recursive: true, force: true }); });

test("the Bun it brings is the one it is made for", () => { expect(`bun@${BUN}`).toBe(pkg.packageManager); });
test("runs in the sh of a Mac: what isn't ASCII right after a variable is part of its name there", () => {
  expect(fs.readFileSync(path.join(HERE, "install.sh"), "utf8").match(/\$\w+[^\x00-\x7f]/g)).toBeNull();
});

test("from its repository it is this one, once in the PATH, and nothing of the folder it is used from is for it", async () => {
  for (let i = 0; i < 2; i++) expect(await run(["sh", path.join(HERE, "install.sh")])).toEqual({ code: 0, out: expect.stringContaining(`✓ loopar ${pkg.version}`) });
  expect(fs.readFileSync(path.join(TMP, ".zshrc"), "utf8").split("# Loopar\n")).toHaveLength(2);
  fs.writeFileSync(path.join(OUT, "bunfig.toml"), 'preload = ["./not-there.ts"]');
  expect(await loopar("--version")).toEqual({ code: 0, out: `${pkg.version}\n` });
});

test("Studio is brought when it is asked for, only if it is what was published, and brought up to date with it", async () => {
  const dir = path.join(TMP, "made");
  await makeStudio(dir);
  const publish = (version: string) => {
    const at = path.join(dir, "package.json");
    fs.writeFileSync(at, JSON.stringify({ ...JSON.parse(fs.readFileSync(at, "utf8")), version }));
    Bun.spawnSync(["tar", "-czf", path.join(TMP, NAME), "-C", dir, "."]);
    const packed = fs.readFileSync(path.join(TMP, NAME));
    files.set(NAME, packed).set("version.txt", `${version}\n`).set("SHA256SUMS", `${new Bun.CryptoHasher("sha256").update(packed).digest("hex")}  ${NAME}\n`);
  };
  const there = () => { try { return JSON.parse(fs.readFileSync(path.join(HOME, "plugins/studio/package.json"), "utf8")).version; } catch { return null; } };
  publish("1.0.0");
  files.set("SHA256SUMS", `${"0".repeat(64)}  ${NAME}\n`);
  // Without anybody to ask it isn't installed: asked for by its app of the Mac, it says so.
  expect((await loopar("studio", "--url")).out).toContain("isn't installed");
  fs.mkdirSync(path.join(HOME, "plugins/studio"), { recursive: true }); fs.writeFileSync(path.join(HOME, "plugins/studio/index.js"), "");
  expect((await loopar("studio", "upgrade")).out).toContain("isn't what was published");
  publish("1.0.0");
  expect((await loopar("studio", "upgrade")).code).toBe(0);
  expect([there(), (await loopar("studio", "help")).out]).toEqual(["1.0.0", expect.stringContaining("loopar studio model")]);
  expect(fs.readdirSync(HOME).filter((f) => f.startsWith(".studio-"))).toEqual([]);
}, 60_000);
