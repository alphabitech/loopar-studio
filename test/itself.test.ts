/** Studio worked on from Studio: only its folder, with its own checks, and what is kept of it isn't in its repository. */
import { afterAll, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { pretend } from "./pretended.ts";

const p = await pretend("itself"), ROOT = path.join(p.ROOT, "studio-of-mine"), A = "studio/engine/a.ts";
const put = (f: string, t: string) => p.put(`studio-of-mine/${f}`, t);
const { STUDIO, writable, applyChanges, undo } = await import("../studio/engine/files.ts");
const { failedTests, checkItself } = await import("../studio/engine/itself.ts");
const { approved } = await import("../studio/engine/flow.ts");
const { work } = await import("../studio/engine/run.ts");
const instances = await import("../studio/loopar/instances.ts");
put("studio/index.ts", ""); put("manager/loopar.ts", ""); put("CLAUDE.md", "Keep it plain.\n"); put(A, "export const a = 1;\n"); put(".gitignore", "x\n");
// Its checks: an error where there is a WRONG, and a test that wants a to be small.
put("test/a.test.ts", "");
put("bin/check.ts", `import fs from "node:fs"; if (fs.readFileSync("${A}", "utf8").includes("WRONG")) { console.log("${A}:1:14: error TS2304: Cannot find name 'WRONG'."); process.exit(1); }`);
put("bin/test.ts", `import fs from "node:fs"; fs.appendFileSync("../ran", "."); console.log("test/a.test.ts:"); if (/= \\d\\d/.test(fs.readFileSync("${A}", "utf8"))) { console.log("(fail) a is small [1.00ms]"); process.exit(1); } console.log("(pass) a is small");`);
put("package.json", JSON.stringify({ version: "7.0.0", packageManager: `bun@${Bun.version}`, scripts: { check: "bun bin/check.ts", test: "bun bin/test.ts" } }));
const sh = (...a: string[]) => Bun.spawnSync(["git", "-c", "user.name=x", "-c", "user.email=x@x", ...a], { cwd: ROOT }).stdout.toString();
sh("init", "-q"); sh("add", "-A"); sh("commit", "-qm", "it");
const cwd = process.cwd();
process.chdir(ROOT);
afterAll(() => { process.chdir(cwd); p.close(); });
const run = async (task: any, text = "", more = {}) => { p.it.heard = []; const s = p.sessions.create(ROOT, { app: STUDIO, task, text, ...more }); s.pid = process.pid; await work(ROOT, s, new AbortController().signal); return p.sessions.read(ROOT, s.id)!; };
const ran = () => { try { return fs.readFileSync(path.join(p.ROOT, "ran"), "utf8").length; } catch { return 0; } };

test("only its code is written, and never what it depends on", () => {
  for (const ok of [A, "README.md", "test/b.test.ts", "manager/src/x.ts"]) expect(writable(ROOT, STUDIO, ok).rel).toBe(ok);
  for (const no of ["package.json", "install.sh", ".env", ".git/config", "studio/../../out.ts", "apps/x/a.ts", "README.md/x.ts", "studio/node_modules/x.ts"]) expect(() => writable(ROOT, STUDIO, no)).toThrow();
  expect(failedTests("test/a.test.ts:\n(pass) one\n(fail) two > three [12.30ms]\n\ntest/b.test.ts:\n(fail) four\n")).toEqual([{ file: "test/a.test.ts", line: 0, text: "two > three" }, { file: "test/b.test.ts", line: 0, text: "four" }]);
});

test("it is told its own rules, reads its own files, and what it proposes is checked with its tests", async () => {
  p.it.says = [p.uses("read_file", { path: A }), p.uses("search_code", { text: "const a" }), p.uses("edit_file", { path: A, old_text: "a = 1", new_text: "a = 2" }), p.uses("propose", { explanation: "x", summary: "Two", see: "/" })];
  const s = await run("change", "Make a two");
  expect([s.status, s.error, s.changes!.map((c) => c.path), s.see]).toEqual(["done", "", [A], ""]);
  const [first] = p.it.heard, tools = first.tools.map((t: any) => t.function.name);
  expect(first.messages[0].content).toMatch(/Loopar Studio ITSELF[\s\S]*Keep it plain/);
  for (const no of ["see_page", "framework_limit", "make_entities"]) expect(tools).not.toContain(no);
  expect(String(p.it.heard[1].messages.at(-1).content)).toContain("export const a = 1;");
  expect(String(p.it.heard[2].messages.at(-1).content)).toContain(`${A}:1:`);
  const n = approved(s)!, done = await run(n.task, n.text, n.more);
  expect([done.applied, done.checks!.map((c) => [c.name, c.ok])]).toEqual([true, [["types", true], ["tests", true]]]);
  expect(done.answer).toMatch(/its tests pass\. It is used once it is built/);
  // Seen already: the same code isn't tried twice.
  const was = ran();
  expect((await checkItself(ROOT, "tests")).ok).toBe(true);
  expect(ran()).toBe(was);
  // Nothing of it is left in its repository, that is public.
  expect(sh("status", "--short").trim()).toBe(`M ${A}`);
  expect(fs.existsSync(path.join(ROOT, ".loopar"))).toBe(false);
});

test("what breaks it is said, with where, and it can be taken back", async () => {
  const write = (after: string) => { const before = fs.readFileSync(path.join(ROOT, A), "utf8"); applyChanges(ROOT, STUDIO, `z${after.length}`, [{ path: A, before, after }]); };
  write("export const a = 100;\n");
  expect(await checkItself(ROOT, "tests")).toMatchObject({ ok: false, note: "1 fail", problems: [{ file: "test/a.test.ts", text: "a is small" }] });
  await undo(ROOT, STUDIO);
  write("export const a = WRONG;\n");
  expect(await checkItself(ROOT, "types")).toMatchObject({ ok: false, problems: [{ file: A, line: 1 }] });
  await undo(ROOT, STUDIO);
  expect(fs.readFileSync(path.join(ROOT, A), "utf8")).toBe("export const a = 2;\n");
});

test("in the window it is one more of the list, with nothing that is of a Loopar", async () => {
  instances.noteStudio(ROOT);
  const it = (await import("../studio/window/server.ts")).serve(), at = `http://127.0.0.1:${it.port}`;
  const { key } = await (await fetch(`${at}/key`, { headers: { "x-studio-secret": it.secret } })).json();
  const cookie = (await fetch(`${at}/?key=${key}`, { redirect: "manual" })).headers.get("set-cookie")?.split(";")[0] ?? "";
  const get = async (what: string, q = {}) => (await fetch(`${at}/api/${what}?${new URLSearchParams({ root: ROOT, ...q })}`, { headers: { cookie } })).json();
  const post = async (what: string, b = {}) => { const r = await fetch(`${at}/api/${what}`, { method: "POST", headers: { cookie, "content-type": "application/json", "x-studio": "1", origin: at }, body: JSON.stringify({ root: ROOT, ...b }) }); return { ok: r.ok, body: await r.json() }; };
  const one = (await get("state")).loopars.find((l: any) => l.path === ROOT);
  expect(one).toMatchObject({ studio: true, version: "7.0.0", locked: false, sites: [], server: null });
  expect((await get("apps")).apps.map((a: any) => a.name)).toEqual([STUDIO]);
  expect((await get("files", { app: STUDIO })).files).toEqual(expect.arrayContaining(["CLAUDE.md", A]));
  expect((await get("file", { app: STUDIO, path: A })).why).toBe("");
  for (const text of ["/new a shop", "/repair", "/update"]) expect((await post("ask", { text })).body.error).toMatch(/is for a Loopar/);
  expect((await post("power", { what: "start" })).ok).toBe(false);
  expect((await post("save", { app: "loopar", path: A, content: "", hash: "" })).ok).toBe(false);
  instances.noteStudio(null);
  expect((await get("apps")).error).toMatch(/isn't on the list/);
});
