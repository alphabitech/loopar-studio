/** A stronger model goes on when the usual one doesn't get it right: told by the checks, or by the user. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { pretend } from "./pretended.ts";

const P = await pretend("ladder");
const { ROOT, put, it, uses, run, sessions } = P;
const { PRESETS, readConfig, writeConfig } = await import("../studio/engine/settings.ts");
const { above, climb, mayAsk } = await import("../studio/engine/ladder.ts");
const { approved, correcting, onward, reply, stronger } = await import("../studio/engine/flow.ts");
const cwd = process.cwd();
process.chdir(ROOT);
after(() => { process.chdir(cwd); P.close(); });

const url = readConfig().other!.baseURL, A = "apps/shop/modules/a.ts";
for (const id of ["luna", "sol", "astra"]) PRESETS[id]!.baseURL = url;
const config = (more = {}) => writeConfig({ use: "luna", tries: 2, monthly: 100, perTask: 10, keys: { openai: "a-key" }, ...more });
config();
put("apps/shop/installer.json", "{}"); put(A, "export const a = 0;\n");
P.agent(`check: { name: a.what, ok: !(a.what === "types" && /BAD/.test(fs.readFileSync("${A}", "utf8"))), note: "", problems: /BAD/.test(fs.readFileSync("${A}", "utf8")) ? [{ file: "${A}", line: 1, text: "BAD " + fs.readFileSync("${A}", "utf8").length }] : [] }`);
let now = "a = 0;";
const writes = (to: string) => { const from = now; now = to; return [uses("edit_file", { path: A, old_text: from, new_text: to }), uses("propose", { explanation: "It was that.", summary: "Change a" })]; };
const go = (n: any) => run(n.task, n.app, n.text, n.more), model = () => it.heard[0]?.model;
const wrong = uses("still_wrong", { what: "It is the same" });

test("the user says twice that it isn't right: a stronger one takes it, told not to trust what was said", async () => {
  it.says = writes("a = 1;");
  const one = await go(approved(await run("change", "shop", "Fix it"))!);
  it.says = [wrong, ...writes("a = 2;")];
  const again = await go(reply(one, "sigue igual"));
  assert.deepEqual([model(), again.wrong, again.diffs?.length, onward(again)], ["gpt-6-luna", true, 1, null]);
  assert.match(it.heard[1].messages.at(-1).content, /from the start/);
  it.says = [wrong, { content: "never said" }];
  const third = await go(reply(await go(approved(again)!), "tampoco"));
  assert.deepEqual([it.heard.length, third.given!.climb, third.answer], [1, "sol", ""]);
  it.says = [wrong, ...writes("a = 3;")];
  const sol = await go(onward(third)!);
  assert.deepEqual([model(), sol.model, sol.use, sol.text, sol.wrong], ["gpt-6.2-sol", "GPT-6.2 Sol", "sol", "tampoco", undefined]);
  assert.match(it.heard[0].messages.at(-1).content, /another model tried this before you/);
  // It stays in that conversation, and a new one starts with the usual one.
  const next = await go(reply(await go(approved(sol)!), "And now?"));
  assert.deepEqual([model(), next.use], ["gpt-6.2-sol", "sol"]);
  assert.equal((await run("change", "shop", "Another thing")).use, "");
  // Above it, only if it is asked for, or it was allowed.
  it.says = [wrong, { content: "I don't see it." }];
  const lost = await go(reply(next, "no"));
  assert.deepEqual([lost.given?.climb, mayAsk([lost], false)], [undefined, "astra"]);
  assert.equal((await go(stronger(lost, "astra"))).model, "GPT-6.3 Astra");
  assert.equal(climb(sessions.thread(ROOT, lost.id), { ...readConfig(), upTo: "astra", tries: 1 }), "astra");
  assert.equal(climb(sessions.thread(ROOT, third.id), { ...readConfig(), tries: undefined }), "", "three, unless it is said");
  assert.equal(climb(sessions.thread(ROOT, third.id).map((t) => ({ ...t, review: true }))), "", "with Review on, the user says");
  assert.equal(climb(sessions.thread(ROOT, third.id), { ...readConfig(), upTo: "none" }), "");
});

test("the checks say it twice: the third time a stronger one corrects it", async () => {
  it.says = writes("a = BAD1;");
  const one = await go(approved(await run("change", "shop", "Break it"))!);
  it.says = writes("a = BAD10;");
  const fix = await go(correcting(one)!);
  assert.equal(model(), "gpt-6-luna");
  const two = await go(approved(fix)!);
  it.says = writes("a = 5;");
  const three = await go(correcting(two)!);
  assert.deepEqual([model(), three.given?.climbed], ["gpt-6.2-sol", true]);
  assert.match(it.heard[0].messages.at(-1).content, /another model tried this/);
  const done = await go(approved(three)!);
  assert.deepEqual([done.checks!.every((c) => c.ok), mayAsk([done], false)], [true, ""]);
});

test("something else asked for after a change that was right starts the count again", async () => {
  it.says = writes("a = 6;");
  let s = await go(approved(await run("change", "shop", "One"))!);
  it.says = [wrong, ...writes("a = 7;")];
  s = await go(approved(await go(reply(s, "no")))!);
  it.says = writes("a = 8;");
  s = await go(approved(await go(reply(s, "Good. Now this")))!);
  it.says = [wrong, { content: "Hm." }];
  s = await go(reply(s, "no"));
  assert.deepEqual([s.given?.climb, mayAsk([s], false)], [undefined, "sol"]);
});

test("above is only of the same account, and with its key", () => {
  assert.deepEqual(["luna", "sol", "astra", "flash", "other"].map((id) => above(id)), ["sol", "astra", "", "", ""]);
  assert.equal(above("pro", { ...readConfig(), keys: { deepseek: "a-key" } }), "flash");
  const order = Object.values(PRESETS).map((p) => p.power);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), "they are shown as they are written: from the least capable");
});
