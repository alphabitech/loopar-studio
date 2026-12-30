/** Working on Loopar itself, with its extension: an app stops at something of the framework, that is changed first, and the app goes on. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pretend } from "./pretended.ts";

const P = await pretend("framework");
const { ROOT, put, it, uses, run } = P;
const { extend, extensions, remove, commands, asked } = await import("../studio/engine/extensions.ts");
const { writable, undo } = await import("../studio/engine/files.ts");
const { approved, onward, correcting } = await import("../studio/engine/flow.ts");
const { appInfo, changedFiles } = await import("../studio/engine/git.ts");
const { chosen, readConfig } = await import("../studio/engine/settings.ts");
after(P.close);

const LIST = "packages/loopar/core/list.ts";
// What is written with a WRONG in it doesn't pass.
P.agent(`about: { ...about, framework: true }, restart: true, start: true, check: (() => {
  const bad = fs.readFileSync("${LIST}", "utf8").includes("WRONG");
  return { name: a.what, ok: !bad, note: bad ? "1 error" : "", problems: bad ? [{ file: "${LIST}", line: 1, text: "WRONG isn't a thing" }] : [] };
})()`);
put("CLAUDE.md", "The framework knows no app.\n");
put(LIST, "export const LIMIT = 10;\n");
put("packages/loopar/package.json", "{}\n");
put("apps/loopar/installer.json", '{ "App": { "version": "8.0.0" } }');
put("apps/gym/installer.json", '{ "documents": {} }'); put("apps/gym/modules/a.ts", "export const a = 1;\n");
put("sites/dev/config.json", "{}"); put("bin/a.ts", ""); put("test/a.ts", "");
const sh = (...a: string[]) => Bun.spawnSync(["git", "-c", "user.name=x", "-c", "user.email=x@x", ...a], { cwd: ROOT });
put(".gitignore", "/home\n/sites\n/apps/*\n!/apps/loopar\n/asked.jsonl\n/.loopar\n");
sh("init", "-q"); sh("add", "-A"); sh("commit", "-qm", "it");

const EXT = path.join(ROOT, "home/ext");
put("home/ext/extension.json", '{ "name": "inside", "description": "Loopar itself", "framework": true }');
put("home/ext/guide/framework.md", "# The framework\n> Always.\n\nWhere things are.\n");
put("home/ext/guide/lists.md", "# Lists\n> Anything of lists.\n> files: packages/loopar/core/list*.ts\n\nTHE WAY OF LISTS\n");
put("home/ext/commands/tidy.md", "# /tidy\n> Tidy a part\n\nTidy $ARGS and nothing else.\n");

test("without its extension the framework is out of reach", async () => {
  assert.throws(() => writable(ROOT, "loopar", LIST), /extension/);
  assert.match((await run("change", "loopar", "Do it")).error, /needs its extension/);
  it.says = [{ content: "It can't be done." }];
  await run("change", "gym", "Show 20");
  assert.ok(!it.heard[0].tools.some((t: any) => t.function.name === "framework_limit"));
});

test("an extension is texts: added from a folder, read, and taken away without touching the folder", () => {
  assert.throws(() => extend(ROOT), /no extension\.json/);
  assert.throws(() => extend("not a thing"), /neither a folder/);
  extend(EXT); extend(EXT);
  assert.deepEqual(extensions().map((e) => [e.name, e.framework, e.linked]), [["inside", true, true]]);
  assert.equal(commands()[0]!.framework, true);
  assert.equal(asked(commands()[0]!, "the lists"), "Tidy the lists and nothing else.");
  remove("inside");
  assert.deepEqual([extensions(), fs.existsSync(path.join(EXT, "extension.json"))], [[], true]);
  extend(EXT);
});

test("of the framework only its code is written: no site, no setting, no app, nothing it depends on", () => {
  for (const good of [LIST, "bin/x.ts", "test/unit/x.test.ts", "apps/loopar/modules/x.ts", "packages/loopar/guide/x.md"]) assert.equal(writable(ROOT, "loopar", good).rel, good);
  for (const bad of ["sites/dev/config.json", "config/core.json", "apps/gym/modules/a.ts", "CLAUDE.md", "package.json", "packages/loopar/package.json", "packages/../sites/dev/config.json", "apps/loopar/installer.json", "packages/loopar/node_modules/x.ts", ".git/config"]) assert.throws(() => writable(ROOT, "loopar", bad), undefined, bad);
});

test("an app stops at the framework, it is changed first, and the app goes on with what was asked", async () => {
  it.says = [uses("framework_limit", { what: "" }), uses("framework_limit", { what: "Lists stop at 10 (packages/loopar/core/list.ts)", wanted: "Let any app say how many" })];
  const s = await run("change", "gym", "Show 20 members");
  assert.deepEqual([s.status, s.changes, s.limit?.wanted], ["done", null, "Let any app say how many"]);

  const first = approved(s)!;
  assert.deepEqual([first.task, first.app, first.more.back], ["change", "loopar", { app: "gym", id: s.id, ask: "Show 20 members" }]);
  const edit = uses("edit_file", { path: LIST, old_text: "LIMIT = 10", new_text: "LIMIT = WRONG" });
  it.says = [edit, edit, uses("propose", { explanation: "Any app says how many.", summary: "Lists take a limit" })];
  const f = await run(first.task, first.app, first.text, first.more);
  assert.match(it.heard[0].messages[0].content, /Loopar ITSELF[\s\S]*The framework knows no app[\s\S]*packages\/loopar\/core\/ \(1\)/);
  assert.match(it.heard[0].messages.at(-1).content, /Show 20 members[\s\S]*Lists stop at 10/);
  assert.match(P.last(1), /THE WAY OF LISTS/, "it reads how that part is made before writing it");
  assert.deepEqual([f.changes?.map((c) => c.path), f.back?.app], [[LIST], "gym"]);

  // Its checks fail: it is corrected, and the app still waits.
  const apply = async (from: typeof f) => { const n = approved(from)!; return await run(n.task, n.app, n.text, n.more); };
  const bad = await apply(f);
  assert.deepEqual([bad.checks?.map((c) => c.ok), onward(bad)], [[false, false, false], null]);
  const fix = correcting(bad)!;
  it.says = [uses("read_guide", { topics: ["lists"] }), uses("edit_file", { path: LIST, old_text: "WRONG", new_text: "20" }), uses("propose", { explanation: "It was a slip.", summary: "Lists take a limit" })];
  const done = await apply(await run(fix.task, fix.app, fix.text, fix.more));
  assert.deepEqual([done.applied, done.error, done.checks?.map((c) => [c.name, c.ok])], [true, "", [["types", true], ["layers", true], ["tests", true]]]);
  assert.ok(done.steps.some((x) => /Restarting the server/.test(x.label)));

  const back = onward(done)!;
  assert.deepEqual([back.task, back.app, back.more.after], ["change", "gym", s.id]);
  assert.match(back.text, /Show 20 members[\s\S]*Lists take a limit[\s\S]*packages\/loopar\/core\/list\.ts/);
  it.says = [{ content: "It shows 20 now." }];
  const end = await run(back.task, back.app, back.text, back.more);
  assert.deepEqual([end.answer, end.back, onward(end)], ["It shows 20 now.", null, null]);

  assert.deepEqual((await changedFiles(ROOT, "loopar")).map((x) => x.path), [LIST]);
  assert.equal((await appInfo(ROOT, "loopar")).version, "8.0.0");
  await undo(ROOT, "loopar"); await undo(ROOT, "loopar");
  assert.equal(fs.readFileSync(path.join(ROOT, LIST), "utf8"), "export const LIMIT = 10;\n");
});

test("it may have a model of its own", () => {
  const c = { ...readConfig(), framework: "pro", keys: { other: "a-key", deepseek: "b-key" } };
  assert.deepEqual([chosen(c)?.model, chosen(c, "gym")?.model, chosen(c, "loopar")?.model], ["fake", "fake", "deepseek-v4-pro"]);
});

test("from an app, what changed in the framework is seen where it is", async () => {
  extend(EXT);
  const asks = async (args: any) => { it.says = [uses("what_changed", args), { content: "Seen." }]; await run("change", "gym", "What changed in Loopar?"); return JSON.parse(String(it.heard[1].messages.at(-1).content)); };
  put("apps/gym/.git/HEAD", "");
  put(LIST, "export const LIMIT = 77;\n");
  assert.match((await asks({ path: "packages/loopar" })).status, /core\/list\.ts/);
  assert.match((await asks({ path: LIST })).diff, /LIMIT = 77/);
  assert.match((await asks({ path: "packages/nothing.ts" })).error, /There is no packages\/nothing\.ts in the framework/);
});
