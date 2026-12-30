/** Working on Loopar itself, from what is in front: where it is developed, with the checks of all that is changed. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pretend } from "./pretended.ts";

const P = await pretend("framework");
const { ROOT, put, it, uses, run } = P;
const { extend, extensions, remove, commands, asked } = await import("../studio/engine/extensions.ts");
const { writable, undo } = await import("../studio/engine/files.ts");
const { approved, correcting } = await import("../studio/engine/flow.ts");
const { changedFiles } = await import("../studio/engine/git.ts");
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

const HEAD = path.join(ROOT, ".git/HEAD");
test("the framework is changed where it is developed: on a branch, and never in production", async () => {
  assert.equal(writable(ROOT, LIST).rel, LIST);
  const branch = fs.readFileSync(HEAD, "utf8");
  fs.writeFileSync(HEAD, "0123456789012345678901234567890123456789\n");
  assert.throws(() => writable(ROOT, LIST), /at a version/);
  // Its apps have their own repository.
  assert.equal(writable(ROOT, "apps/gym/modules/a.ts").rel, "apps/gym/modules/a.ts");
  it.says = [uses("edit_file", { path: LIST, old_text: "LIMIT = 10", new_text: "LIMIT = 20" }), { content: "It can't be done here." }];
  await run("change", "gym", "Show 20");
  assert.match(it.heard[0].messages[0].content, /The framework isn't changed here\. This Loopar is at a version/);
  assert.match(P.last(1), /at a version/);
  fs.writeFileSync(HEAD, branch);
  put("config/core.json", '{ "nodeEnv": "production" }');
  for (const f of [LIST, "apps/gym/modules/a.ts"]) for (const hand of [true, false]) assert.throws(() => writable(ROOT, f, { hand }), /production/);
  // What takes a server down may be a setting: by hand, that is put right there.
  assert.equal(writable(ROOT, "sites/dev/config.json", { hand: true }).rel, "sites/dev/config.json");
  assert.throws(() => writable(ROOT, "sites/dev/config.json"), /production/);
  fs.rmSync(path.join(ROOT, "config/core.json"));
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

test("all the project is written, but what programs make, what sites keep and where keys are", () => {
  put("sites/dev/.env", "A=1"); put("sites/dev/database/dev.sqlite", "");
  for (const good of [LIST, "bin/x.ts", "test/unit/x.test.ts", "apps/loopar/modules/x.ts", "apps/gym/modules/a.ts", "apps/gym/package.json", "CLAUDE.md", "tsconfig.json", "package.json", "bin/build/x.ts", "sites/dev/config.json"]) assert.equal(writable(ROOT, good).rel, good);
  for (const bad of ["build/x.ts", "node_modules/x.ts", "packages/../../x.ts", "packages/loopar/node_modules/x.ts", ".git/config", ".loopar/x.json", "sites/dev/.env", "sites/dev/database/dev.sqlite", "sites/other/config.json", "apps/loopar/installer.json", "apps/nothing/a.ts"]) assert.throws(() => writable(ROOT, bad), undefined, bad);
  assert.equal(writable(ROOT, "sites/dev/.env", { hand: true }).rel, "sites/dev/.env");
});

test("a change may be of an app and of the framework: each with its checks, and one step back", async () => {
  put("apps/gym/.git/HEAD", "ref: refs/heads/main");
  const edit = uses("edit_file", { path: LIST, old_text: "LIMIT = 10", new_text: "LIMIT = WRONG" });
  it.says = [edit, edit, uses("edit_file", { path: "apps/gym/modules/a.ts", old_text: "a = 1", new_text: "a = 20" }), uses("propose", { explanation: "Any app says how many.", summary: "Lists take a limit" })];
  const f = await run("change", "gym", "Show 20 members");
  assert.deepEqual(f.changes?.map((c) => c.path), [LIST, "apps/gym/modules/a.ts"]);
  const apply = async (from: typeof f) => { const n = approved(from)!; return await run(n.task, n.app, n.text, n.more); };
  const bad = await apply(f);
  assert.deepEqual(bad.checks?.map((c) => [c.name, c.ok]), [["types", false], ["layers", false], ["tests", false]]);
  assert.deepEqual([...new Set(P.askedOf("check").map((a: any) => `${a.app} ${a.what}`))].sort(), ["gym layers", "gym types", "loopar layers", "loopar tests", "loopar types"]);
  const fix = correcting(bad)!;
  it.says = [uses("edit_file", { path: LIST, old_text: "WRONG", new_text: "20" }), uses("propose", { explanation: "It was a slip.", summary: "Lists take a limit" })];
  const done = await apply(await run(fix.task, fix.app, fix.text, fix.more));
  assert.ok(done.applied && done.checks!.every((c) => c.ok), JSON.stringify(done.checks));
  assert.deepEqual((await changedFiles(ROOT, "loopar")).map((x) => x.path), [LIST]);
  await undo(ROOT, "gym"); await undo(ROOT, "gym");
  assert.equal(fs.readFileSync(path.join(ROOT, LIST), "utf8"), "export const LIMIT = 10;\n");
  assert.equal(fs.readFileSync(path.join(ROOT, "apps/gym/modules/a.ts"), "utf8"), "export const a = 1;\n");
});

test("it may have a model of its own", () => {
  const c = { ...readConfig(), framework: "pro", keys: { other: "a-key", deepseek: "b-key" } };
  assert.deepEqual([chosen(c)?.model, chosen(c, "gym")?.model, chosen(c, "loopar")?.model], ["fake", "fake", "deepseek-v4-pro"]);
});

test("from an app, what changed in the framework is seen where it is", async () => {
  const asks = async (args: any) => { it.says = [uses("what_changed", args), { content: "Seen." }]; await run("change", "gym", "What changed in Loopar?"); return JSON.parse(String(it.heard[1].messages.at(-1).content)); };
  put("apps/gym/.git/HEAD", "");
  put(LIST, "export const LIMIT = 77;\n");
  assert.match((await asks({ path: "packages/loopar" })).status, /core\/list\.ts/);
  assert.match((await asks({ path: LIST })).diff, /LIMIT = 77/);
  assert.match((await asks({ path: "packages/nothing.ts" })).error, /There is no packages\/nothing\.ts/);
});
