/** The Loopars of a machine: of any version, asked and never loaded. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { withLoopar } from "./a-loopar.ts";

const TMP = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "studio-apart-"));
process.env.LOOPAR_HOME = path.join(TMP, "home");
const { isLoopar, noteInstance, forgetInstance, readInstances } = await import("../src/loopar/instances.ts");
const { about, call, serverStatus } = await import("../src/engine/loopar.ts");
const { mergeLogs } = await import("../src/loopars.ts");
const ROOT = process.cwd();
const HERE = path.join(import.meta.dirname, "..");
after(() => fs.rmSync(TMP, { recursive: true, force: true }));

/** Every file reached from one, and the packages. */
function reached(from: string) {
  const files = new Set<string>(), packages = new Set<string>();
  const visit = (file: string) => {
    if (files.has(file)) return;
    files.add(file);
    if (file.endsWith(".json")) return;
    for (const { path: to } of new Bun.Transpiler({ loader: "ts" }).scanImports(fs.readFileSync(file, "utf8").replace(/^#!.*/, ""))) {
      if (to.startsWith("node:")) continue;
      if (to.startsWith(".")) visit(path.resolve(path.dirname(file), to)); else packages.add(to);
    }
  };
  visit(path.join(HERE, from));
  return { files: [...files].map((f) => path.relative(HERE, f)), packages: [...packages] };
}

test("nothing of a Loopar is loaded, and the work knows nothing of the screen", () => {
  const all = reached("src/index.ts");
  assert.deepEqual(all.files.filter((f) => f.startsWith("..")), []);
  assert.deepEqual(all.packages, ["openai"]);
  assert.deepEqual(reached("src/engine/run.ts").files.filter((f) => !/^src\/(engine|lib|loopar)\//.test(f)), []);
});

const old = (name: string, more: Record<string, unknown> = {}) => {
  const dir = path.join(TMP, name);
  const put = (f: string, v: unknown) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), typeof v === "string" ? v : JSON.stringify(v)); };
  put("package.json", { version: "7.1.0" }); put("packages/loopar/package.json", {}); put("config/core.json", { port: 4100, nodeEnv: "production" });
  put("sites/shop/config.json", { domain: "shop.test", status: "active" }); put("sites/config/x", "");
  for (const [f, v] of Object.entries(more)) put(f, v);
  return dir;
};

test("a Loopar is on the list once, wherever it is reached from, until it is taken off", () => {
  const dir = old("one");
  fs.symlinkSync(dir, path.join(TMP, "link"));
  noteInstance(dir); noteInstance(path.join(TMP, "link")); noteInstance(TMP);
  assert.deepEqual(readInstances().map((i) => i.path), [dir]);
  assert.equal(isLoopar(TMP), false);
  forgetInstance(dir);
  assert.deepEqual(readInstances(), []);
  fs.writeFileSync(path.join(TMP, "home/instances.json"), "{ half");
  assert.deepEqual(readInstances(), []);
});

test("one too old to be asked is read from its files, and says what it can't do", async () => {
  const dir = old("two");
  assert.deepEqual(await about(dir), { contract: 0, version: "7.1.0", mode: "production", locked: true, port: 4100, edge: null, sites: [{ name: "shop", domain: "shop.test", url: "https://shop.test", on: true, controlPlane: false }] });
  assert.equal(await serverStatus(dir), "stopped");
  await assert.rejects(call(dir, "check", { app: "x", what: "types" }), { code: "OLD" });
});

test("one whose code doesn't load says so with its reason", async () => {
  const dir = old("three", { "packages/loopar/bin/agent.ts": 'import "./nothing.ts";' });
  await assert.rejects(call(dir, "about", {}), (e: any) => e.code === "BROKEN" && /nothing/.test(e.message));
  assert.equal((await about(dir)).port, 4100);
});

withLoopar("a real one says what it is, and what it doesn't know how to do", async () => {
  const me = await about(ROOT);
  assert.ok(me.contract >= 1);
  assert.equal(me.version, JSON.parse(fs.readFileSync("package.json", "utf8")).version);
  await assert.rejects(call(ROOT, "nonsense" as any, {} as any), { code: "OLD" });
});

test("both logs in the order things happened, each detail after its line", () => {
  const at = (s: number) => `2026-12-27 10:00:0${s}.000: `;
  assert.deepEqual(mergeLogs([`${at(1)}start`, `${at(3)}end`], [`${at(2)}Error: x`, "    at y"]).map((l) => [l.text, l.err]), [["start", false], ["Error: x", true], ["    at y", true], ["end", false]]);
});
