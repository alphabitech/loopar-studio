import { test, expect, beforeAll, afterAll, describe } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { wanted } from "../manager/src/bun.ts";

/* The command `loopar` (manager/): Loopars made of a few files, with a home and an npm of their own. */
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "loopar-test-manager-")));
const home = path.join(dir, "home");
const HERE = Bun.version;
let npm: ReturnType<typeof Bun.serve>, asked: string[] = [], spoiled = false;

const put = (file: string, text: string, mode?: number) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text, mode ? { mode } : {}); };
function make(name: string, pkg: object, cli = "") {
  const at = path.join(dir, name);
  put(path.join(at, "package.json"), JSON.stringify({ version: "8.0.0", ...pkg }));
  put(path.join(at, "packages/loopar/package.json"), "{}");
  put(path.join(at, "bin/cli/index.js"), cli || "console.log('cli', process.argv.slice(2).join(' '), Bun.which('bun', { PATH: process.env.PATH }));");
  return at;
}
// Not spawnSync: npm is this same process.
async function loopar(args: string[], cwd = dir) {
  const r = Bun.spawn([process.execPath, path.join(import.meta.dirname, "../manager/loopar.ts"), ...args], { cwd, env: { PATH: "/usr/bin:/bin", HOME: home, LOOPAR_HOME: home, LOOPAR_BUN_FROM: String(npm.url).slice(0, -1), NO_PROXY: "127.0.0.1,localhost" }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(r.stdout).text(), new Response(r.stderr).text(), r.exited]);
  return { code, out: `${out}${err}`.trim() };
}
const buns = () => fs.readdirSync(path.join(home, "bun")).sort();

beforeAll(() => {
  // The one that runs the tests is there already.
  fs.mkdirSync(path.join(home, "bun", HERE), { recursive: true });
  fs.symlinkSync(process.execPath, path.join(home, "bun", HERE, "bun"));
  const made = new Map<string, Buffer<ArrayBuffer>>();
  const packed = (version: string) => {
    if (made.has(version)) return made.get(version)!;
    const at = path.join(dir, "npm", version);
    put(path.join(at, "package/bin/bun"), `#!/bin/sh\nif [ "$1" = --version ]; then echo ${version}; else echo "bun ${version} ran $*"; fi\n`, 0o755);
    Bun.spawnSync(["tar", "-czf", "bun.tgz", "package"], { cwd: at });
    made.set(version, fs.readFileSync(path.join(at, "bun.tgz")));
    return made.get(version)!;
  };
  npm = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch(r) {
    const { pathname, origin } = new URL(r.url), version = /\d+\.\d+\.\d+/.exec(pathname)![0];
    if (version === "9.9.9") return new Response("", { status: 404 });
    if (pathname.endsWith(".tgz")) { asked.push(version); return new Response(packed(version)); }
    const sum = new Bun.CryptoHasher("sha512").update(spoiled ? "other" : packed(version)).digest("base64");
    return Response.json({ dist: { tarball: `${origin}/bun-${version}.tgz`, integrity: `sha512-${sum}` } });
  } });
});
afterAll(() => { npm.stop(true); fs.rmSync(dir, { recursive: true, force: true }); });

test("the version of a Loopar: the exact one it says or, without one, the newest here that it accepts", async () => {
  expect(wanted(make("a1", { packageManager: "bun@1.4.5", engines: { bun: ">=1.4.0" } }), ["1.5.0"])).toBe("1.4.5");
  const range = make("a2", { engines: { bun: ">=1.4.0" } });
  expect(wanted(range, ["1.3.0", "1.4.2", "1.5.0"])).toBe("1.5.0");
  expect(wanted(range, ["1.3.0"])).toBe("1.4.0");
  expect(wanted(make("a3", { engines: { node: ">=22" } }), ["1.5.0"])).toBe(null);
});

describe("each with its Bun", () => {
  test("a version is brought once, for whoever asks for it", async () => {
    const one = make("one", { packageManager: "bun@1.0.1" }), two = make("two", { packageManager: "bun@1.0.1" });
    for (const at of [one, two]) { expect((await loopar(["add", at])).code).toBe(0); expect((await loopar(["restart", "--force"], at)).out).toContain("bun 1.0.1 ran bin/cli/index.js restart --force"); }
    expect(asked).toEqual(["1.0.1"]);
    expect((await loopar(["bun", "run", "x"], path.join(two, "packages"))).out).toBe("bun 1.0.1 ran run x");
  });

  test("its commands find that Bun by its name", async () => {
    expect((await loopar(["verify"], make("three", { packageManager: `bun@${HERE}` }))).out).toBe(`cli verify ${path.join(home, "bun", HERE, "bun")}`);
  });

  test("what isn't what was published, or isn't there, leaves nothing", async () => {
    spoiled = true;
    expect(await loopar(["bun", "-v"], make("four", { packageManager: "bun@1.0.2" }))).toEqual({ code: 1, out: expect.stringContaining("isn't the Bun 1.0.2 that was published") });
    spoiled = false;
    expect((await loopar(["bun", "-v"], make("five", { packageManager: "bun@9.9.9" }))).out).toContain("There is no Bun 9.9.9");
    expect(buns()).toEqual(["1.0.1", HERE].sort());
  });

  test("only what nobody uses is deleted", async () => {
    expect((await loopar(["clean"])).out).toContain("is used");
    fs.writeFileSync(path.join(dir, "one/package.json"), JSON.stringify({ packageManager: `bun@${HERE}` }));
    expect((await loopar(["clean"])).out).toContain("is used");
    expect((await loopar(["forget", path.join(dir, "two")])).code).toBe(0);
    expect((await loopar(["clean"])).out).toContain("Deleted: Bun 1.0.1");
    expect(buns()).toEqual([HERE]);
  });
});

test("it tells where each one is, and what isn't for it", async () => {
  const list = JSON.parse((await loopar(["list", "--json"])).out);
  expect(list).toEqual([{ name: "one", path: path.join(dir, "one"), state: "off", version: "?", bun: HERE, port: 3000, mode: "development", boot: false, url: null }]);
  expect(await loopar(["backup"])).toEqual({ code: 1, out: expect.stringContaining("go into its folder") });
  expect((await loopar(["install", path.join(dir, "one")])).out).toContain("has something inside");
  expect((await loopar(["install", "x", "--prot", "1"])).out).toContain("--prot isn't known");
});

test("one is meant by its name, by its folder or by being in it; what is a process of it goes to it", async () => {
  put(path.join(dir, "one/bin/cli/index.js"), "require('fs').appendFileSync('asked', process.argv.slice(2).join(' ') + '\\n')");
  put(path.join(dir, "other/one/package.json"), JSON.stringify({ packageManager: `bun@${HERE}` })); put(path.join(dir, "other/one/packages/loopar/package.json"), "{}");
  const at = path.join(dir, "one"), asked = () => { const s = fs.readFileSync(path.join(at, "asked"), "utf8").trim().split("\n"); fs.rmSync(path.join(at, "asked")); return s; };
  // The only one there is needs no name.
  for (const [args, cwd] of [[["stop", "one"], dir], [["stop", at], dir], [["stop"], path.join(at, "packages")], [["stop"], dir], [["stop", "build-watch"], at], [["stop", "--all"], at]] as [string[], string][]) expect([args, (await loopar(args, cwd)).code]).toEqual([args, 0]);
  expect(asked()).toEqual(["stop", "stop", "stop", "stop", "stop build-watch", "stop --all"]);
  expect((await loopar(["add", path.join(dir, "other/one")])).code).toBe(0);
  expect((await loopar(["stop", "one"])).out).toContain("There are 2 called one");
  expect((await loopar(["stop"])).out).toContain("Say which one");
  expect((await loopar(["stop", "nobody"])).out).toContain("There is no Loopar called nobody");
  expect((await loopar(["stop", path.basename(dir) + "/one"])).code).toBe(0);
  expect((await loopar(["forget", "other/one"])).code).toBe(0);
});

describe("bringing one up to date", () => {
  const git = (at: string, ...args: string[]) => { const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: at }); if (r.exitCode) throw new Error(String(r.stderr)); return r.stdout.toString().trim(); };
  // It writes down what it is asked, and which Bun it runs on; "broken" is code that doesn't load.
  const CLI = "import fs from 'node:fs'; const a = process.argv.slice(2).join(' '); fs.appendFileSync('../asked', `${a}\\n`); if (a === 'verify' && fs.existsSync('broken')) { console.error('error: It does not load'); process.exit(1); }";
  let from: string, at: string;
  const said = () => { const s = fs.readFileSync(path.join(dir, "asked"), "utf8").trim().split("\n"); fs.rmSync(path.join(dir, "asked")); return s; };
  beforeAll(() => {
    from = make("from", { packageManager: `bun@${HERE}` }, CLI);
    git(from, "init", "-q", "-b", "master"); git(from, "add", "-A"); git(from, "commit", "-qm", "One");
    at = path.join(dir, "it");
    git(dir, "clone", "-q", from, at);
  });

  test("the new code, after a backup", async () => {
    expect((await loopar(["update"], at)).out).toContain("It is up to date");
    put(path.join(from, "new"), ""); git(from, "add", "-A"); git(from, "commit", "-qm", "Something new");
    // Without anybody to ask, it only tells.
    expect((await loopar(["update"], at)).out).toMatch(/· Something new[\s\S]*update --yes/);
    expect(fs.existsSync(path.join(at, "new"))).toBe(false);
    expect((await loopar(["update", "--yes"], at)).code).toBe(0);
    expect(fs.existsSync(path.join(at, "new"))).toBe(true);
    expect(said()).toEqual(["backup create --all --local", "verify"]);
  });

  test("what doesn't work goes back", async () => {
    const old = git(at, "rev-parse", "HEAD");
    put(path.join(from, "broken"), ""); git(from, "add", "-A"); git(from, "commit", "-qm", "Broken");
    const { code, out } = await loopar(["update", "--yes"], at);
    expect(code).toBe(1);
    expect(out).toMatch(/everything is as it was[\s\S]*It does not load/);
    expect(git(at, "rev-parse", "HEAD")).toBe(old);
    expect(git(at, "status", "--porcelain")).toBe("");
  });

  test("your work isn't touched", async () => {
    fs.appendFileSync(path.join(at, "bin/cli/index.js"), "// mine\n");
    expect((await loopar(["update", "--yes"], at)).out).toContain("1 file of the framework changed here");
    expect(fs.readFileSync(path.join(at, "bin/cli/index.js"), "utf8")).toEndWith("// mine\n");
  });
});
