/** A conversation: what it knows of the files, what each piece of work is told of the ones before, and its history. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pretend } from "./pretended.ts";

const P = await pretend("talk");
const { ROOT, put, it, uses, run, sessions } = P;
const { lighten } = await import("../studio/engine/kept.ts");
const { knew } = await import("../studio/engine/talk.ts");
const { approved, reply } = await import("../studio/engine/flow.ts");
// A piece of work runs in the folder of its Loopar: what it reads is from there.
const cwd = process.cwd();
process.chdir(ROOT);
after(() => { process.chdir(cwd); P.close(); });

const A = "apps/shop/modules/a.ts", B = "apps/shop/modules/b.ts";
P.agent(`check: { name: a.what, ok: true, note: "", problems: [] }`);
put("apps/shop/installer.json", "{}"); put(B, "export const b = 1;\n");
put(A, `${Array.from({ length: 200 }, (_, i) => `export const line${i + 1} = ${i + 1};`).join("\n")}\n`);
const heard = () => it.heard[0].messages.slice(1).map((m: any) => m.content).join("\n");

test("what is open goes with what is asked, and what is selected of it", async () => {
  it.says = [{ content: "It is a constant." }];
  const look = { file: A, from: 120, to: 121, text: "export const line120 = 120;\nexport const line121 = 121;", unsaved: false };
  const s = await run("change", "shop", "What is this?", { look });
  assert.match(heard(), /has apps\/shop\/modules\/a\.ts open, with this of it selected \(lines 120 to 121\)/);
  assert.match(heard(), /80\| export const line80[\s\S]*121\| export const line121/);
  assert.doesNotMatch(heard(), /\b2\| export const line2 /, "a long file, from near what is selected");
  assert.deepEqual(knew([s]), { [A]: "asked" });
});

const go = async (n: any) => run(n.task, n.app, n.text, n.more);
const talks = () => fs.readdirSync(path.join(ROOT, ".loopar/studio/talks")).sort();
let four: any;

test("a conversation goes on from all that was said, the same up to there", async () => {
  it.says = [uses("read_file", { path: "apps/shop/modules" }), uses("read_file", { path: B }), { content: "The shop sells apples.", reasoning_content: "I see." }];
  const one = await run("change", "shop", "What does it sell?");
  assert.deepEqual(one.seen, [B], "a folder isn't a file it knows");
  const said = it.heard.at(-1);
  it.says = [uses("read_file", { path: A }), uses("edit_file", { path: A, old_text: "line1 = 1;", new_text: "line1 = 9;" }), uses("propose", { explanation: "Now it is nine.", summary: "Nine" })];
  const two = await go(reply(one, "Make the first a nine"));
  // What the provider has in its cache: nothing of it is different, nor its tools.
  assert.deepEqual(it.heard[0].messages.slice(0, said.messages.length), said.messages);
  assert.deepEqual(it.heard[0].tools, said.tools);
  assert.deepEqual([it.heard[0].messages.at(-2).content, it.heard[0].messages.at(-2).reasoning_content], ["The shop sells apples.", "I see."]);
  assert.equal(knew(sessions.thread(ROOT, two.id))[A], "proposed");
  assert.ok(!talks().includes(`${one.id}.code`) && talks().includes(`${two.id}.code`), "one for each conversation");
  const three = await go(approved(two)!);
  assert.ok(three.applied);
  it.says = [{ content: "Yes." }];
  four = await go(reply(three, "Is it done?"));
  assert.match(heard(), /What you proposed was written\. Done, and the checks pass/);
  assert.doesNotMatch(heard(), /aren't as you last saw|Your draft/);
  const calls = it.heard[0].messages.flatMap((m: any) => m.tool_calls ?? []).length;
  assert.equal(it.heard[0].messages.filter((m: any) => m.role === "tool").length, calls, "each call has its result");
  assert.deepEqual(knew(sessions.thread(ROOT, four.id)), { [B]: "read", [A]: "changed" });
});

test("what somebody else changed since is told, and a file it knows isn't sent again", async () => {
  put(B, "export const b = 2;\n"); put("apps/shop/modules/c.ts", "export const c = 1;\n");
  it.says = [{ content: "Seen." }];
  four = await go(reply(four, "And now?"));
  assert.match(it.heard[0].messages.at(-2).content, /aren't as you last saw them[^\n]*: apps\/shop\/modules\/b\.ts\n- New in the app: apps\/shop\/modules\/c\.ts/);
  it.says = [{ content: "It is a nine." }];
  const n = reply(four, "And this?");
  four = await go({ ...n, more: { ...n.more, look: { file: A, from: 1, to: 1, text: "export const line1 = 9;", unsaved: false, errors: "Not saved: it has 1 error\nLine 1: Type is wrong" } } });
  assert.match(it.heard[0].messages.at(-2).content, /selected \(line 1\)[\s\S]*line1 = 9[\s\S]*Line 1: Type is wrong[\s\S]*You read it already/);
  assert.doesNotMatch(it.heard[0].messages.at(-2).content, /<file/);
});

test("what waits for approval goes on waiting while it is asked about, and what is asked next is added to it", async () => {
  it.says = [uses("edit_file", { path: A, old_text: "line2 = 2;", new_text: "line2 = 20;" }), uses("propose", { explanation: "Twenty.", summary: "Twenty" })];
  const one = await go(reply(four, "The second, twenty"));
  it.says = [{ content: "Because you asked." }];
  const two = await go(reply(one, "Why?"));
  assert.match(it.heard[0].messages.at(-2).content, /isn't written yet: the user has it in front/);
  assert.deepEqual([two.answer, two.changes?.length, two.summary], ["Because you asked.", 1, "Twenty"]);
  it.says = [uses("edit_file", { path: A, old_text: "line3 = 3;", new_text: "line3 = 30;" }), uses("propose", { explanation: "Both.", summary: "Both" })];
  const three = await go(reply(two, "And the third, thirty"));
  assert.match(three.changes![0]!.after, /line2 = 20;\n.*line3 = 30;/);
  it.says = [uses("drop_draft", {}), { content: "Left as it was." }];
  four = await go(reply(three, "Better leave it"));
  assert.equal(four.changes, null);
});

test("what was stopped halfway is gone on with, its draft too; with another model it is told in short", async () => {
  const stop = new AbortController(), n = reply(four, "The fourth, forty");
  const s = sessions.create(ROOT, { app: n.app, task: n.task, text: n.text, ...n.more });
  s.pid = process.pid;
  it.says = [uses("edit_file", { path: A, old_text: "line4 = 4;", new_text: "line4 = 40;" }), { tool_calls: [0, 1].map((index) => ({ index, id: `s${index}`, type: "function", function: { name: "search_code", arguments: "{\"text\":\"line4\"}" } })) }];
  const { work } = await import("../studio/engine/run.ts");
  const push = it.heard.push; it.heard = []; let turns = 0;
  it.heard.push = (x: any) => { if (++turns === 3) stop.abort(new Error("stopped")); return push.call(it.heard, x); };
  await work(ROOT, s, stop.signal);
  assert.equal(s.status, "stopped");
  it.says = [uses("propose", { explanation: "Forty.", summary: "Forty" })];
  const on = await go(reply(sessions.read(ROOT, s.id)!, "Go on"));
  assert.match(it.heard[0].messages.at(-2).content, /The user stopped you[\s\S]*You had edited apps\/shop\/modules\/a\.ts, and it isn't proposed yet/);
  assert.match(on.changes![0]!.after, /line4 = 40;/);

  const { readConfig, writeConfig } = await import("../studio/engine/settings.ts"), config = readConfig();
  writeConfig({ ...config, other: { ...config.other!, model: "another" } });
  it.says = [{ content: "Yes." }];
  const other = await go(reply(on, "Is it done?"));
  writeConfig(config);
  assert.match(heard(), /The user: "What does it sell\?"\. You: The shop sells apples\./);
  assert.match(heard(), /Files of this conversation: [^\n]*b\.ts \(read\)[^\n]*a\.ts \(changed\)/);
  assert.equal(it.heard[0].messages.filter((m: any) => m.role === "tool").length, 0);
  assert.equal(other.changes?.length, 1, "it still waits");
  four = other;
});

test("too much is lightened of what was read first; what a model can't take, too", async () => {
  const messages: any[] = [{ role: "system", content: "x" }, ...["a", "b", "c"].map((id) => ({ role: "tool", tool_call_id: id, content: id.repeat(50_000) }))];
  assert.equal(lighten(messages), true);
  assert.deepEqual(messages.map((m) => m.content.length > 1000), [false, false, false, true]);
  assert.match(messages[1].content, /read it again if you need it/);
  assert.equal(lighten(messages), false, "nothing more to leave out");
});

test("the history has each conversation once, and one is taken out without touching the others nor the code", () => {
  const all = sessions.conversations(ROOT);
  assert.equal(all.length, 2);
  const code = fs.readFileSync(path.join(ROOT, A), "utf8");
  assert.equal(sessions.forget(ROOT, all[0]!.at(-1)!.id), true);
  assert.deepEqual([sessions.conversations(ROOT).length, sessions.list(ROOT).length], [1, 1]);
  assert.equal(fs.readFileSync(path.join(ROOT, A), "utf8"), code);
  assert.equal(sessions.forget(ROOT, "nothing"), false);
  assert.equal(talks().length, 1, "nor what was said");
});
