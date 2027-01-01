/** A proposal is tried in a closed copy before it is shown: what fails goes back to the model, and nothing of the user is reached from there. */
import { afterAll, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { pretend } from "./pretended.ts";

const P = await pretend("apart", { apart: true }), { ROOT, put, it, uses, run } = P;
const { apart, noApart, proved } = await import("../studio/engine/apart.ts");
const { testsOf, whyOf } = await import("../studio/engine/tried.ts");
const cwd = process.cwd();
process.chdir(ROOT);
afterAll(() => { process.chdir(cwd); P.close(); });
const closes = !noApart(ROOT), A = "apps/shop/modules/a.ts", T = "apps/shop/test/a.test.ts";
if (!closes) console.log(`(not here: ${noApart(ROOT)})`);

put("apps/shop/installer.json", "{}"); put(A, "export const a = 1;\n");
put(T, 'import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { a } from "../modules/a.ts";\ntest("a is small", () => assert.ok(a < 10));\n');
put("apps/shop/test/old.test.ts", 'import { test } from "node:test";\nimport assert from "node:assert/strict";\n// of "a.ts"\ntest("it failed already", () => assert.ok(false));\n');
put("sites/dev/config.json", '{ "password": "of the site" }'); put(".env", "KEY=mine"); put("config/core.json", '{ "nodeEnv": "development" }'); put("node_modules/lib/package.json", '{ "name": "lib", "main": "index.js" }'); put("node_modules/lib/index.js", "module.exports = 7;");
fs.symlinkSync("../packages/loopar", path.join(ROOT, "node_modules/loopar"));
P.agent(`check: { name: a.what, ok: !(a.what === "types" && /WRONG/.test(fs.readFileSync("${A}", "utf8"))), note: "1 error", problems: /WRONG/.test(fs.readFileSync("${A}", "utf8")) && a.what === "types" ? [{ file: "${A}", line: 1, text: "No WRONG" }] : [] }`);
const edits = (from: string, to: string) => uses("edit_file", { path: A, old_text: from, new_text: to }), propose = uses("propose", { explanation: "x", summary: "x" });
const back = (n: number) => String(it.heard[n].messages.at(-1).content);

test.if(closes)("the copy has its code and its libraries, and nothing of yours; and it is thrown away", async () => {
  const c = await apart(ROOT);
  try {
    expect((await proved(ROOT, c)).filter((p) => !p.ok)).toEqual([]);
    const has = (f: string) => fs.existsSync(path.join(c.dir, f));
    expect([A, "node_modules/lib/index.js", "sites/dev/config.json", ".env", "config/core.json", ".loopar", "home"].map(has)).toEqual([true, true, false, false, false, false, false]);
    expect(fs.realpathSync(path.join(c.dir, "node_modules/loopar"))).toBe(path.join(c.dir, "packages/loopar"));
    expect(Object.keys(c.within.env)).not.toContain("LOOPAR_SOURCE");
    expect(() => c.put("../out", "x")).toThrow();
  } finally { c.done(); }
  expect(fs.existsSync(c.dir)).toBe(false);
}, 60_000);

test.if(closes)("what fails because of it goes back, corrected it is shown; what failed before doesn't count", async () => {
  it.says = [edits("a = 1", "a = WRONG"), propose, edits("a = WRONG", "a = 50"), propose, edits("a = 50", "a = 5"), propose];
  const s = await run("change", "shop", "Make it five");
  expect(back(2)).toMatch(/isn't shown yet[\s\S]*a\.ts:1 No WRONG/);
  expect(back(4)).toMatch(/a is small[\s\S]*AssertionError/);
  expect(back(4)).not.toContain("it failed already");
  expect([s.status, s.tried!.why, s.tried!.checks.map((c) => [c.name, c.ok]), s.tried!.files.sort()]).toEqual(["done", undefined, [["types", true], ["layers", true], ["tests", true]], [T, "apps/shop/test/old.test.ts"]] as any);
  expect(fs.readFileSync(path.join(ROOT, A), "utf8")).toBe("export const a = 1;\n");
}, 120_000);

test.if(closes)("it isn't asked for ever: the third time it is shown as it is", async () => {
  it.says = [edits("a = 1", "a = 60"), propose, propose, propose];
  const s = await run("change", "shop", "Make it big");
  expect([it.heard.length, s.changes!.length, s.tried!.checks.at(-1)!.ok, s.tried!.checks.at(-1)!.problems.map((p) => p.text)]).toEqual([4, 1, false, ["a is small"]]);
}, 120_000);

test.if(closes)("one that didn't start, for what they make at once in a new copy, is tried again", async () => {
  const F = "apps/shop/test/first.test.ts";
  put(F, 'import fs from "node:fs";\nimport { test } from "node:test";\nimport { a } from "../modules/a.ts";\nif (!fs.existsSync("made")) { fs.writeFileSync("made", ""); throw new Error("Cannot find module"); }\ntest("it starts", () => { a; });\n');
  fs.rmSync(path.join(ROOT, "apps/shop/test/old.test.ts"));
  try {
    it.says = [edits("a = 1", "a = 6"), propose];
    const s = await run("change", "shop", "Make it six");
    expect([s.tried!.files.includes(F), s.tried!.checks.every((c) => c.ok), s.changes!.length]).toEqual([true, true, 1]);
  } finally { fs.rmSync(path.join(ROOT, F)); }
}, 60_000);

test("the tests that name what changes: by its file, or by its entity", () => {
  const files: Record<string, string> = { "x/entities/work-order/work-order.def.ts": 'name: "Work Order"', "t/one.test.ts": 'newDocument("Work Order")', "t/two.test.ts": 'import "../x/reports.ts"', "t/three.test.ts": "works", "test/four.test.ts": "" };
  const of = (...changed: string[]) => testsOf(["t/one.test.ts", "t/two.test.ts", "t/three.test.ts", "test/four.test.ts"], changed.map((p) => ({ path: p, before: "", after: "" }) as any), (f) => files[f] ?? "");
  expect([of("x/entities/work-order/work-order.ts"), of("x/reports.ts", "test/four.test.ts"), of("x/index.ts")]).toEqual([["t/one.test.ts"], ["test/four.test.ts", "t/two.test.ts"], []]);
  const said = "── x/a.test.ts ──\n[history] failed to write\n7 | assert(a)\n      ^\nAssertionError: 3 !== 4\n\n  at x.ts:1\n(pass) one\n(fail) two [1ms]\n── x/b.test.ts ──\nAssertionError: from before\n(fail) old";
  expect(whyOf(said, ["two"])).toBe("── x/a.test.ts ──\n7 | assert(a)\n      ^\nAssertionError: 3 !== 4\n  at x.ts:1\n(fail) two [1ms]");
});
