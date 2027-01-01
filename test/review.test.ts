/** Another model looks once at what is proposed, when the user wants it: without what its author says. It corrects what a test of its own proves, and the rest are notes. */
import { afterAll, beforeEach, expect, test } from "bun:test";
import { pretend } from "./pretended.ts";

const P = await pretend("review", { apart: true }), { ROOT, put, it, uses, run } = P;
const { PRESETS, readConfig, writeConfig } = await import("../studio/engine/settings.ts");
const { modelInfo, setModel } = await import("../studio/engine/model.ts");
const { noApart } = await import("../studio/engine/apart.ts");
const { climb } = await import("../studio/engine/ladder.ts");
const { reply, stronger } = await import("../studio/engine/flow.ts");
const cwd = process.cwd();
process.chdir(ROOT);
afterAll(() => { process.chdir(cwd); P.close(); });
const closes = !noApart(ROOT), A = "apps/shop/modules/a.ts";
PRESETS.sol!.baseURL = readConfig().other!.baseURL;
const base = { ...readConfig(), keys: { other: "a-key", openai: "b-key" }, reviewer: "sol" };
put("apps/shop/installer.json", "{}"); put(A, "export const a = 1;\n");
P.agent(`check: { name: a.what, ok: true, note: "", problems: [] }`);
beforeEach(() => { writeConfig(base); process.env.STUDIO_APART = "off"; });

const edits = (from: string, to: string) => uses("edit_file", { path: A, old_text: from, new_text: to }), propose = (more = {}) => uses("propose", { explanation: "SECRET REASONS", summary: "x", ...more });
const note = { title: "Empty fails", why: "With nothing, it breaks.", file: A, line: 1 }, verdict = (more = {}) => uses("verdict", { overview: "I looked at a.", fixed: [], notes: [], ...more }), says = (...objections: any[]) => uses("verdict", { overview: "I looked at a.", objections });
const by = () => it.heard.map((h) => h.model), all = (n: number) => JSON.stringify(it.heard[n].messages);

test("only when it is wanted; and it stays so in that conversation", async () => {
  it.says = [edits("a = 1", "a = 2"), propose()];
  expect([(await run("change", "shop", "Two")).reviews, by()]).toEqual([undefined, ["fake", "fake"]] as any);
  it.says = [edits("a = 1", "a = 2"), propose(), verdict()];
  const s = await run("change", "shop", "Two, please", { review: true });
  expect([by(), s.reviews!.map((r) => [r.by, r.objections.length, r.fixed]), s.findings]).toEqual([["fake", "fake", "gpt-6.2-sol"], [["GPT-6.2 Sol", 0, []]], null] as any);
  expect(all(2)).toContain("Two, please"); expect(all(2)).toContain("+export const a = 2;"); expect(all(2)).not.toContain("SECRET REASONS");
  // Nothing can be run here: it only reads, and leaves notes.
  expect(it.heard[2].tools.map((t: any) => t.function.name)).toEqual(["read_file", "search_code", "read_attached", "what_changed", "verdict"]);
  it.says = [{ content: "Yes." }];
  const n = reply(s, "Is it?");
  expect((await run(n.task, n.app, n.text, n.more)).review).toBe(true);
});

test("it may be asked for in words, of what waits already too", async () => {
  it.says = [edits("a = 1", "a = 2"), propose()];
  const one = await run("change", "shop", "Two"), n = reply(one, "que lo revise el otro modelo");
  it.says = [propose({ review: true }), verdict()];
  const s = await run(n.task, n.app, n.text, n.more);
  expect([by(), s.review, s.reviews!.length, s.changes!.length]).toEqual([["fake", "gpt-6.2-sol"], true, 1, 1]);
  expect(all(1)).toContain("not only what is asked last"); expect(all(1)).toContain("- Two");
  writeConfig({ ...base, reviewer: undefined });
  it.says = [edits("a = 1", "a = 2"), propose({ review: true })];
  expect((await run("change", "shop", "Two, reviewed")).reviews![0]!.error).toContain("Nobody is chosen");
});

test("what it can't prove is a note, and nothing goes round again; one that can't review stops nothing", async () => {
  it.says = [edits("a = 1", "a = 2"), propose(), verdict({ notes: [note] })];
  const s = await run("change", "shop", "Two", { review: true });
  expect([by(), s.status, s.changes!.length, s.reviews![0]!.objections.map((o) => o.title), s.findings]).toEqual([["fake", "fake", "gpt-6.2-sol"], "done", 1, ["Empty fails"], null] as any);
  // With Review on nobody goes on by itself, and who reviews isn't reviewed.
  expect(climb([{ ...s, wrong: true, diffs: null, use: "" }], { ...readConfig(), use: "luna", tries: 1 })).toBe("");
  expect([stronger(s, "sol").more.review, stronger(s, "astra").more.review]).toEqual([false, undefined]);
  // Without a verdict, it doesn't say that nothing is wrong.
  it.says = [edits("a = 1", "a = 2"), propose(), { content: "Fine." }];
  expect((await run("change", "shop", "Two", { review: true })).reviews![0]!.error).toContain("without saying");
  PRESETS.sol!.baseURL = "http://127.0.0.1:1/v1";
  try {
    it.says = [edits("a = 1", "a = 2"), propose()];
    const lost = await run("change", "shop", "Two", { review: true });
    expect([lost.status, lost.changes!.length, !!lost.reviews![0]!.error]).toEqual(["done", 1, true]);
  } finally { PRESETS.sol!.baseURL = readConfig().other!.baseURL; }
}, 60_000);

const LONG = "In a.ts there is a constant that anybody can change, and that breaks the shop when it is empty. ".repeat(3);
test("what is said of the code is checked too, once, and only the right one is told", async () => {
  it.says = [uses("read_file", { path: A }), { content: LONG }, says({ ...note, title: "Nobody can change it" }), { content: `${LONG} But nobody can change it.` }];
  const s = await run("change", "shop", "Evaluate it", { review: true });
  expect(by()).toEqual(["fake", "fake", "gpt-6.2-sol", "fake"]);
  expect(all(2)).toContain("breaks the shop when it is empty"); expect(all(2)).toContain("Evaluate it");
  expect(all(3)).toContain("Nobody can change it");
  expect([s.answer.endsWith("But nobody can change it."), s.reviews!.map((r) => r.objections.length), s.findings, s.changes]).toEqual([true, [1], null, null]);
  it.says = [{ content: LONG }];
  expect([(await run("change", "shop", "Hello", { review: true })).reviews, by()]).toEqual([undefined, ["fake"]] as any);
});

test("and so is what an analysis finds", async () => {
  const report = (...findings: any[]) => uses("report", { overview: "Seen.", findings }), f = (title: string) => ({ title, why: "x", file: A, line: 1, level: "high", fix: true });
  it.says = [report(f("Real"), f("Invented")), says({ ...note, title: "Invented isn't so" }), report(f("Real"))];
  const s = await run("analyze", "shop", "", { review: true });
  expect([by(), s.findings!.map((x) => x.title), s.reviews!.length]).toEqual([["fake", "gpt-6.2-sol", "fake"], ["Real"], 1]);
});

const T = "apps/shop/test/a.test.ts", small = (name = "a is small") => `import { test } from "node:test";\nimport assert from "node:assert/strict";\nimport { a } from "../modules/a.ts";\ntest("${name}", () => assert.ok(a < 10));\n`;
const tryIt = uses("try_case", { name: "small", test: small() }), fixed = [{ title: "It was too big", why: "Now it is small.", case: "small", file: A, line: 1 }];
test.if(closes)("what it proves it corrects itself, with its test in those of the app, and all is tried again", async () => {
  delete process.env.STUDIO_APART;
  it.says = [edits("a = 1", "a = 50"), propose(), edits("a = 50", "a = 5"), tryIt, edits("a = 50", "a = 5"), verdict({ fixed }), uses("write_file", { path: T, content: small() }), verdict({ fixed })];
  const s = await run("change", "shop", "Bigger", { review: true });
  expect(by()).toEqual(["fake", "fake", ...Array(6).fill("gpt-6.2-sol")]);
  expect(all(3)).toContain("Prove it first");
  expect(JSON.parse(it.heard[4].messages.at(-1).content)).toMatchObject({ passes: false });
  expect(all(6)).toContain("Add what you corrected to the tests of the app");
  expect([s.reviews![0]!.fixed!.map((f) => [f.title, !!f.proof]), s.changes!.map((c) => c.path).sort(), s.changes!.find((c) => c.path === A)!.after, s.tried!.files, s.tried!.checks.every((c) => c.ok)]).toEqual([[["It was too big", true]], [A, T], "export const a = 5;\n", [T], true] as any);
  // Who made it is told, for what comes next.
  it.says = [{ content: "Yes." }];
  const n = reply(s, "Is it?");
  await run(n.task, n.app, n.text, n.more);
  expect(all(0)).toContain("GPT-6.2 Sol corrected this in it");
}, 120_000);

test.if(closes)("if what it corrects doesn't pass, the proposal is as its author left it, and what it found is a note", async () => {
  delete process.env.STUDIO_APART;
  it.says = [edits("a = 1", "a = 50"), propose(), tryIt, edits("a = 50", "a = 40"), uses("write_file", { path: T, content: small() }), verdict({ fixed }), verdict({ fixed }), verdict({ fixed })];
  const s = await run("change", "shop", "Bigger", { review: true });
  expect(all(6)).toMatch(/With what you corrected this fails/);
  expect([s.status, s.changes!.map((c) => [c.path, c.after]), s.reviews![0]!.fixed, s.reviews![0]!.objections.map((o) => o.title)]).toEqual(["done", [[A, "export const a = 50;\n"]], [], ["It was too big"]] as any);
}, 120_000);

test.if(closes)("a case that fails isn't kept quiet", async () => {
  delete process.env.STUDIO_APART;
  it.says = [edits("a = 1", "a = 50"), propose(), tryIt, verdict(), verdict({ notes: [note] })];
  const s = await run("change", "shop", "Bigger", { review: true });
  expect(all(4)).toContain("This failed, and you say nothing of it: small");
  expect(s.reviews![0]!.objections.length).toBe(1);
}, 60_000);

test("it is one for all Studio, with its key", () => {
  expect(modelInfo().reviewer).toBe("sol");
  expect(() => setModel({ reviewer: "pro" })).toThrow("no key");
  expect(setModel({ use: "luna", monthly: 5, reviewer: "none" }).reviewer).toBeUndefined();
});

test("a model is tried: it has to answer, and to use what it is given", async () => {
  const { tryModel } = await import("../studio/engine/chat.ts");
  writeConfig(base as any);
  it.says = [uses("ready", { word: "yes" })];
  expect((await tryModel("other")).said).toContain("Fake answers, and uses the tools");
  it.says = [{ content: "yes" }];
  await expect(tryModel("other")).rejects.toThrow("doesn't use the tools");
  await expect(tryModel("pro")).rejects.toThrow("no key");
});
