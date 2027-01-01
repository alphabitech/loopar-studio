/** On an app: what it may write, what it spends, what goes up, and its work from asking to writing. */
import { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { LOOPAR, withLoopar as test } from "./a-loopar.ts";

const APP = `loopar-test-studio-${process.pid}`;
const DIR = path.join(process.cwd(), "apps", APP);
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "studio-home-"));
const REMOTE = fs.mkdtempSync(path.join(os.tmpdir(), "studio-remote-"));
process.env.LOOPAR_HOME = HOME;
process.env.LOOPAR_SOURCE_LOCK = "0";

const { Draft, applyChanges, lastUndo, undo, writable } = await import("../studio/engine/files.ts");
const { chosen, costOf, noteSpend, readConfig, spentThisMonth, writeConfig } = await import("../studio/engine/settings.ts");
const { appInfo, changedFiles, commit, nextVersion, push, secretsIn, setVersion, versionState } = await import("../studio/engine/git.ts");
const { onlyNew } = await import("../studio/engine/only-new.ts");
const sessions = await import("../studio/engine/session.ts");
const { errorLines, recent } = await import("../studio/engine/tasks.ts");
const { work } = await import("../studio/engine/run.ts");
const ROOT = process.cwd();

const git = (...args: string[]) => execFileSync("git", args, { cwd: DIR, encoding: "utf8" });
const PLAN = `apps/${APP}/modules/plan.ts`;
const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");
const SOURCE = "export const total = (price: number, quantity: number) => {\n  return price;\n};\n";
const WHO = { by: "machine" as const, name: "Ana", email: "ana@example.com" };

/** What the model says, turn by turn. */
let says: any[] = [];
let asked: any[] = [];
const server = Bun.serve({
  port: 0,
  async fetch(req) {
    asked.push(await req.json());
    const d = says.shift() ?? { content: "Done." };
    if (d.status) return Response.json({ error: { message: d.error } }, { status: d.status });
    const line = (x: any) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", ...x })}\n\n`;
    return new Response(`${line({ choices: [{ index: 0, delta: { role: "assistant", ...d } }] })}${line({ choices: [], usage: { prompt_tokens: 1_000_000, completion_tokens: 1000, prompt_cache_hit_tokens: 900_000 } })}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  },
});
const uses = (name: string, args: any) => ({ tool_calls: [{ index: 0, id: `c${Math.random()}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });
const run = async (task: any, text = "", more = {}) => {
  asked = [];
  const s = sessions.create(ROOT, { app: APP, task, text, ...more });
  s.pid = process.pid;
  await work(ROOT, s, new AbortController().signal);
  return sessions.read(ROOT, s.id)!;
};
const PRICE = { input: 1, cached: 0.1, output: 2 };

before(() => {
  if (!LOOPAR) return;
  fs.mkdirSync(path.join(DIR, "modules"), { recursive: true });
  fs.writeFileSync(path.join(DIR, "installer.json"), `${JSON.stringify({ App: { name: APP, version: "1.4.2" }, documents: { [`App:${APP}`]: { name: APP, version: "1.4.2" } } }, null, 2)}\n`);
  fs.writeFileSync(path.join(process.cwd(), PLAN), SOURCE);
  git("init", "-q", "-b", "main");
  git("add", "-A");
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "First");
  execFileSync("git", ["init", "-q", "--bare", REMOTE]);
  git("remote", "add", "origin", REMOTE);
  git("push", "-q", "-u", "origin", "main");
  writeConfig({ use: "other", monthly: 100, perTask: 10, keys: { other: "a-key" }, other: { label: "Fake", provider: "Fake", key: "other", model: "fake", baseURL: `http://127.0.0.1:${server.port}/v1`, price: PRICE } });
});
after(() => {
  void server.stop(true);
  for (const d of [DIR, HOME, REMOTE]) fs.rmSync(d, { recursive: true, force: true });
});

test("it writes neither what is hidden, nor what programs make, nor through a link", () => {
  assert.equal(writable(ROOT, PLAN).rel, PLAN);
  for (const bad of [`apps/${APP}/.git/config.json`, `apps/${APP}/.env`, `apps/${APP}/node_modules/x.ts`, `apps/${APP}/run.sh`, "/../etc/x.ts"]) assert.throws(() => writable(ROOT, bad), undefined, bad);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "studio-out-"));
  fs.symlinkSync(out, path.join(DIR, "linked"));
  try { assert.throws(() => writable(ROOT, `apps/${APP}/linked/x.ts`), /outside/); }
  finally { fs.unlinkSync(path.join(DIR, "linked")); fs.rmSync(out, { recursive: true }); }
});

test("a draft writes nothing until it is applied, and undoing never loses what you wrote", async () => {
  const d = new Draft(ROOT);
  assert.throws(() => d.edit(PLAN, "nowhere", "x"), /isn't in/);
  assert.throws(() => d.edit(PLAN, "price", "x"), /times/);
  d.edit(PLAN, "2|   return price;", "2|   return price * quantity;"); // copied with its numbers
  d.write(`apps/${APP}/modules/new.ts`, "export const a = 1;\n");
  assert.equal(read(PLAN), SOURCE);
  d.write(`apps/${APP}/modules/bad.ts`, "export const = ;\n");
  assert.match(d.problems().join(), /bad\.ts doesn't parse/);
  d.changes.delete(`apps/${APP}/modules/bad.ts`);

  applyChanges(ROOT, APP, "000-a", d.list());
  assert.match(read(PLAN), /price \* quantity/);
  assert.equal(lastUndo(ROOT, APP)!.changes.length, 2);
  fs.appendFileSync(path.join(process.cwd(), PLAN), "// mine\n");
  await assert.rejects(undo(ROOT, APP), /Edited after/);
  fs.writeFileSync(path.join(process.cwd(), PLAN), read(PLAN).replace("// mine\n", ""));
  await undo(ROOT, APP);
  assert.equal(read(PLAN), SOURCE);
  assert.ok(!fs.existsSync(path.join(DIR, "modules/new.ts")));

  // Changed since it was read: nothing is written.
  const late = new Draft(ROOT);
  late.edit(PLAN, "return price;", "return 0;");
  fs.appendFileSync(path.join(process.cwd(), PLAN), "// mine\n");
  assert.throws(() => applyChanges(ROOT, APP, "000-b", late.list()), /Changed since/);
  fs.writeFileSync(path.join(process.cwd(), PLAN), SOURCE);
});

test("the key stays out of the project and only its user reads it; what is cached costs less", () => {
  const file = path.join(HOME, "studio.json");
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.equal(chosen()!.apiKey, "a-key");
  assert.equal(chosen({ ...readConfig(), keys: {} }), null);
  assert.equal(costOf(PRICE, { input: 1_000_000, cached: 900_000, output: 1000 }).toFixed(3), "0.192");
});

test("it asks, edits and proposes; only approving writes it, and then it checks", async () => {
  says = [uses("read_guide", { topics: ["data"] }), uses("read_file", { path: PLAN }), uses("edit_file", { path: "node_modules/x.ts", old_text: "a", new_text: "b" }), uses("propose", { explanation: "-", summary: "-" }), uses("edit_file", { path: PLAN, old_text: "return price;", new_text: "return price * quantity;" }), uses("propose", { explanation: "It ignored the quantity.", summary: "Multiply by the quantity" })];
  const s = await run("change", "The total is wrong");
  assert.equal(s.error, "");
  const results = asked.at(-1).messages.filter((m) => m.role === "tool").map((m) => m.content);
  assert.match(results[2], /isn't a file of this project|made by a program|isn't a kind/);
  assert.match(results[3], /haven't edited anything/);
  assert.deepEqual([s.status, s.answer, s.diffs!.map((d) => [d.path, d.added, d.removed])], ["done", "It ignored the quantity.", [[PLAN, 1, 1]]]);
  assert.equal(read(PLAN), SOURCE, "nothing is written yet");
  assert.ok(Math.abs(s.cost - 6 * 0.192) < 0.001);

  const done = await run("apply", "", { after: s.id });
  assert.deepEqual([done.status, done.applied, done.checks!.map((c) => [c.name, c.ok])], ["done", true, [["types", true], ["layers", true]]]);
  assert.match(read(PLAN), /price \* quantity/);
  assert.equal(sessions.read(ROOT, s.id)!.changes, null, "it can't be written twice");
  await undo(ROOT, APP);
});

test("what failed before a change doesn't count against it", () => {
  const c = (problems: any[]) => [{ name: "types" as const, ok: !problems.length, note: "", problems }];
  const old = { file: "a.ts", line: 3, text: "bad" };
  assert.equal(onlyNew(c([{ ...old, line: 9 }]), c([old]))[0].ok, true);
  assert.deepEqual(onlyNew(c([{ ...old, line: 9 }, { ...old, text: "worse" }]), c([old]))[0].problems.map((p) => p.text), ["worse"]);
});

test("the review reports what it read, and without a model the free checks still answer", async () => {
  const finding = { title: "Wrong total", why: "3 at $10 say $10.", file: PLAN, line: 2, level: "high", fix: true };
  says = [uses("report", { overview: "Fine", findings: [{ ...finding, file: `apps/${APP}/ghost.ts` }] }), uses("report", { overview: "Fine", findings: [{ ...finding, level: "low", title: "Small" }, finding, { ...finding, title: "Not ours", file: "packages/loopar/index.ts" }] })];
  const s = await run("analyze");
  assert.match(asked[1].messages.at(-1).content, /don't exist/);
  assert.deepEqual(s.findings!.map((f) => [f.title, f.fix]), [["Wrong total", true], ["Not ours", true], ["Small", true]]);

  const config = readConfig();
  writeConfig({ ...config, use: "" });
  const free = await run("analyze");
  writeConfig(config);
  assert.deepEqual([free.status, free.findings, free.cost, asked.length], ["done", [], 0, 0]);
});

test("it stops at the limit of the task and of the month, before spending more", async () => {
  const config = readConfig();
  writeConfig({ ...config, perTask: 0.3 });
  says = Array.from({ length: 6 }, () => uses("search_code", { text: "total" }));
  let s = await run("change", "Go on forever");
  assert.equal(asked.length, 2);
  assert.match(s.error, /task reached its limit/);
  writeConfig({ ...config, monthly: 0.5 });
  s = await run("change", "Again");
  assert.equal(asked.length, 0);
  assert.match(s.error, /limit of this month/);
  writeConfig(config);
  const spent = spentThisMonth();
  fs.appendFileSync(path.join(HOME, "studio-spend.jsonl"), '{"month":"2020-01","cost":50}\n{"cut in ha');
  noteSpend({ app: APP, task: "x", model: "m", usage: { input: 0, output: 0 }, cost: 1 });
  assert.ok(spentThisMonth() >= spent, "a broken line doesn't lose the rest");
  assert.ok(spentThisMonth(new Date(2020, 0, 5)) === 50);
  says = [{ status: 401, error: "no" }];
  assert.match((await run("change", "Hi")).error, /doesn't accept the key/);
});

test("where apps are only run, it reviews but changes nothing", async () => {
  process.env.LOOPAR_SOURCE_LOCK = "1";
  const s = await run("change", "Change it");
  process.env.LOOPAR_SOURCE_LOCK = "0";
  assert.match(s.error, /in production/);
});

test("a commit has only what was chosen, raises the version and tags it; keys are seen", async () => {
  fs.writeFileSync(path.join(process.cwd(), PLAN), SOURCE.replace("return price;", "return price * quantity;"));
  fs.writeFileSync(path.join(DIR, "año nuevo.ts"), "export const a = 1;\n");
  fs.writeFileSync(path.join(DIR, "notes.ts"), `const k = "sk-${"a1".repeat(20)}";\n`);
  fs.mkdirSync(path.join(DIR, "modules/entities/plan"), { recursive: true });
  fs.writeFileSync(path.join(DIR, "modules/entities/plan/plan.def.ts"), "export const x = 1;\n");
  const files = await changedFiles(ROOT, APP);
  assert.deepEqual(files.map((f) => [f.path, f.untracked]), [["año nuevo.ts", true], ["modules/entities/plan/plan.def.ts", true], ["modules/plan.ts", false], ["notes.ts", true]]);
  assert.deepEqual(await secretsIn(ROOT, APP, files.map((f) => f.path)), ["notes.ts: an AI provider key"]);
  assert.deepEqual(await versionState(ROOT, APP, files), { committed: "1.4.2", current: "1.4.2", entities: true });

  assert.deepEqual([nextVersion("1.4.2", "minor"), nextVersion("1.4.2", "patch"), nextVersion("x", "patch")], ["1.5.0", "1.4.3", null]);
  setVersion(ROOT, APP, "1.5.0");
  const text = fs.readFileSync(path.join(DIR, "installer.json"), "utf8");
  assert.equal(text.match(/"version": "1\.5\.0"/g)!.length, 2);
  git("add", "notes.ts"); // staged by hand: it stays out too
  const { tag } = await commit(ROOT, APP, { files: ["modules/plan.ts", "año nuevo.ts", "installer.json"], message: "Multiply by the quantity", who: WHO });
  assert.equal(tag, `${APP}@1.5.0`);
  assert.deepEqual(git("-c", "core.quotePath=false", "show", "--name-only", "--format=%an <%ae> %s").trim().split("\n").filter(Boolean), ["Ana <ana@example.com> Multiply by the quantity", "año nuevo.ts", "installer.json", "modules/plan.ts"]);
  assert.deepEqual([(await appInfo(ROOT, APP)).ahead, (await appInfo(ROOT, APP)).changed], [1, 2]);

  await push(ROOT, APP, WHO);
  assert.equal((await appInfo(ROOT, APP)).ahead, 0);
  assert.match(execFileSync("git", ["tag"], { cwd: REMOTE, encoding: "utf8" }), /@1\.5\.0/);
  await assert.rejects(commit(ROOT, APP, { files: ["notes.ts"], message: "x", who: { ...WHO, name: "" } }), /doesn't know who you are/);
});

test("of the log only what went wrong, without keys", () => {
  assert.deepEqual(errorLines([
    "2026-12-27 10:00:00.000: [dev] GET /desk/Customer/view?name=Ana 200",
    "2026-12-27 10:00:01.000: TypeError: x is not a function token=abc123456",
    "    at Plan.total (/apps/gym/plan.ts:3:1)",
  ]), ["TypeError: x is not a function token=[redacted]", "    at Plan.total (/apps/gym/plan.ts:3:1)"]);
  const start = (d: number) => `2026-12-0${d} 10:00:00.000: [supervisor] started`;
  assert.deepEqual(recent({ out: [start(1), start(2), start(3), start(4)], err: ["2026-12-01 10:00:01.000: Error: old", "  of that day", "2026-12-02 10:00:01.000: Error: this", "  and its detail"] }), ["Error: this", "  and its detail"]);
});

test("models are added, changed and taken out, each with the key of its provider", async () => {
  const { dropModel, modelInfo, saveModel, setKey, setModel } = await import("../studio/engine/model.ts"), before = readConfig();
  const haiku = { provider: "anthropic", model: "claude-haiku-5-5", label: "Haiku", input: "0.1", output: "0.5" }, mine = () => modelInfo().models.filter((m) => m.own).map((m) => [m.id, m.label, m.key]);
  try {
    // The one that was added when it could be only one stays, with its key and what it did.
    writeConfig({ ...before, use: "luna", reviewer: "other", keys: { openai: "sk-openai", other: "sk-of-anthropic" }, other: { label: "Haiku", provider: "Haiku", key: "other", model: "claude-haiku-5-5", baseURL: "https://api.anthropic.com/v1", price: { input: 0.1, cached: 0.1, output: 0.5 } }, framework: undefined });
    saveModel({ provider: "anthropic", model: "claude-sonnet", input: 2, cached: 0.1, output: "10", power: "4" });
    assert.deepEqual([mine(), modelInfo().has, chosen(readConfig(), "", "other")!.apiKey, readConfig().reviewer], [[["other", "Haiku", "anthropic"], ["my-claude-sonnet", "claude-sonnet", "anthropic"]], ["openai", "anthropic"], "sk-of-anthropic", "other"]);
    assert.throws(() => saveModel(haiku), /in the list already/);
    for (const [bad, why] of [[{ model: "" }, /its id/], [{ input: "" }, /prices are needed/], [{ provider: "another", baseURL: "http://evil.io/v1" }, /https/], [{ id: "luna" }, /comes with Studio/]] as const) assert.throws(() => saveModel({ ...haiku, model: "x", ...bad }), why);
    // Two of one provider with their level: the stronger one can go on.
    saveModel({ ...haiku, id: "other", label: "Haiku 5.5", power: "2" });
    const { above } = await import("../studio/engine/ladder.ts");
    assert.equal(above("other"), "my-claude-sonnet");
    // In this machine, without a key.
    saveModel({ provider: "local", baseURL: "http://localhost:11434/v1", model: "qwen", input: 0, output: 0 });
    assert.equal(setModel({ use: "my-qwen" }).ready, "qwen");
    assert.throws(() => dropModel("my-qwen"), /choose another first/);
    setModel({ use: "luna" });
    assert.throws(() => setKey("openai", ""), /needs it/);
    setKey("anthropic", "");
    assert.deepEqual([readConfig().reviewer, modelInfo().has], [undefined, ["openai"]]);
    dropModel("other"); dropModel("my-qwen");
    assert.deepEqual(mine().map(([id]) => id), ["my-claude-sonnet"]);
    assert.ok(!JSON.stringify(modelInfo()).includes("sk-openai"));
  } finally { writeConfig(before); }
});

test("the model is told without its key, and what is wrong changes nothing", async () => {
  const { modelInfo, setModel } = await import("../studio/engine/model.ts"), before = readConfig();
  try {
    writeConfig({ ...before, use: "", keys: {}, framework: undefined });
    assert.throws(() => setModel({ use: "pro", monthly: 10 }), /Paste its key/);
    assert.throws(() => setModel({ use: "pro", monthly: "a lot", apiKey: "sk-12345678" }), /amount/);
    assert.equal(modelInfo().ready, null);
    const told = setModel({ use: "pro", monthly: "10", apiKey: " sk-12345678 " });
    assert.deepEqual([told.ready, told.monthly, told.has, JSON.stringify(told).includes("sk-12345678")], ["DeepSeek V4 Pro", 10, ["deepseek"], false]);
    // Of the same provider: its key is here already.
    assert.equal(setModel({ use: "flash", monthly: 5 }).ready, "DeepSeek Flash");
  } finally { writeConfig(before); }
});
