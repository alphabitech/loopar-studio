/** The whole folder of a Loopar: what is seen of it, what a model is told, and what comes back. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { kindOf, madeAgain, partOf } from "../studio/lib/kinds.ts";
import { namesOf, withoutKeys } from "../studio/lib/redact.ts";
import { pretend } from "./pretended.ts";

const P = await pretend("project");
const { ROOT, put, it, uses, run } = P;
const { listed, inside, open, keep, make, move, takeAway } = await import("../studio/engine/browse.ts");
const { trashed, putBack, empty } = await import("../studio/engine/trash.ts");
const { projectState } = await import("../studio/engine/state.ts");
const { approved } = await import("../studio/engine/flow.ts");
const cwd = process.cwd();
process.chdir(ROOT);
after(() => { process.chdir(cwd); P.close(); });
P.agent(`check: { name: a.what, ok: true, note: "", problems: [] }`);
const CONFIG = "sites/dev/config/db.config.json", A = "apps/gym/modules/a.ts";
put(".gitignore", "/home\n/sites\n/apps/*\n!/apps/loopar\n/node_modules\n/dist\n*.log\n.env\n/.loopar\n/asked.jsonl\n");
put("apps/loopar/installer.json", "{}"); put("apps/gym/installer.json", "{}"); put(A, "export const a = 1;\n"); put("apps/gym/.gitignore", "/node_modules\n/secret-notes.md\n");
put("apps/gym/node_modules/x/package.json", '{ "version": "1.0.0" }'); put("apps/gym/secret-notes.md", "x"); put("node_modules/y/index.js", ""); put("dist/a.js", ""); put("apps/loopar/a.log", "");
put("sites/dev/config.json", '{ "domain": "dev", "jwtSecret": "abc", "status": "active" }'); put(CONFIG, '{\n  "dialect": "mysql",\n  "connection": { "host": "127.0.0.1", "port": 1, "user": "root", "password": "hunter22" },\n  "database": "gym"\n}\n');
put("sites/dev/.env", "TOKEN=hunter23\nEMPTY=\n"); put("sites/dev/database/dev.sqlite", "records"); put("sites/dev/public/photo.txt", "of somebody");
const git = (dir: string, ...a: string[]) => Bun.spawnSync(["git", "-c", "user.name=x", "-c", "user.email=x@x", ...a], { cwd: path.join(ROOT, dir) });
for (const d of ["apps/gym", "."]) { git(d, "init", "-q"); git(d, "add", "-A"); git(d, "commit", "-qm", "it"); }

test("each thing is what it is by where it is", () => {
  const all: Record<string, string> = {
    "package.json": "code", "apps/x/modules/backup/pages/backups/a.ts": "code", "bin/build/a.ts": "code", ".env.example": "code", "apps/x/uploads/a.svg": "code",
    "sites/a/config.json": "config", "sites/a/config/db.config.json": "config", "sites/a/themes/b.css": "config", "config/core.json": "config",
    "sites/a/.env": "secret", ".env.local": "secret", "certs/a.crt": "secret", "apps/x/key.pem": "secret",
    "sites/a/public/x.png": "data", "sites/a/assistant-files/1/x": "data", "sites/a/database/a.sqlite-wal": "data", "uploads/a.png": "data", "backups/a.json": "data",
    "node_modules/a/b.js": "made", "apps/x/node_modules/a.js": "made", "build/a.js": "made", "dist": "made", "a.log": "made", ".loopar/x": "made", ".git/config": "made",
  };
  assert.deepEqual(Object.fromEntries(Object.keys(all).map((p) => [p, kindOf(p)])), all);
  assert.deepEqual(["apps/gym/a.ts", "apps/loopar/a.ts", "package.json", "sites/a/config.json"].map(partOf), ["gym", "loopar", "loopar", ""]);
  assert.deepEqual(["node_modules", "apps/x/node_modules", "dist", "bin/build", "uploads", "apps/x/a.ts"].map(madeAgain), [true, true, true, false, false, false]);
});

test("the keys of a setting aren't seen, and the rest is", () => {
  const seen = withoutKeys('{ "host": "db.x", "user": "root", "password": "a\\"b c", "port": 3306, "commit": "0123456789012345678901234567890123456789", "author": "Al",\n "keys": ["AKIAABCDEFGHIJKLMNOP1234567890abcd"], "url": "mysql://u:hunter22@h/db", "x": "Zm9vYmFyMTIzNDU2Nzg5MGFiY2RlZg==" }');
  for (const no of ["b c", "hunter22", "AKIA", "Zm9v"]) assert.doesNotMatch(seen, new RegExp(no));
  for (const yes of ["db.x", "root", "3306", "0123456789", "Al", "@h/db"]) assert.match(seen, new RegExp(yes));
  assert.equal(namesOf("A=1\n# B=2\nexport C='x'\nD=\n"), "A=[set]\nC=[set]\nD=");
});

test("it is the folder as it is: what git ignores is closed, but its apps and its settings", async () => {
  put(A, "export const a = 2;\n"); put("apps/gym/new.ts", ""); fs.mkdirSync(path.join(ROOT, "apps/gym/empty"));
  const { files, folders, dim, marks } = await listed(ROOT);
  for (const f of [A, "package.json", ".gitignore", CONFIG, "sites/dev/.env", "apps/loopar/installer.json"]) assert.ok(files.includes(f), f);
  assert.deepEqual(folders, ["apps/gym/empty"]);
  assert.deepEqual(["node_modules", "dist", "apps/gym/node_modules", "apps/gym/secret-notes.md", "sites/dev/database", "sites/dev/public", "apps/loopar/a.log", ".loopar"].filter((p) => !dim.some((d) => d.path === p)), []);
  assert.deepEqual(marks, { [A]: "M", "apps/gym/new.ts": "U" });
  assert.deepEqual(inside(ROOT, "apps/gym/node_modules").list, [{ path: "apps/gym/node_modules/x", dir: true }]);
  assert.throws(() => inside(ROOT, "../.."), /isn't of this project/);
  assert.match(open(ROOT, "apps/gym/node_modules/x/package.json").why, /made by a program/);
  put(A, "export const a = 1;\n"); fs.rmSync(path.join(ROOT, "apps/gym/new.ts"));
});

test("a model reads the settings without keys, the names of an .env, and no record", async () => {
  const seen = async (...args: any[]) => { it.says = [...args.map((a) => uses("read_file", a)), { content: "Seen." }]; await run("change", "gym", "Look", { look: { file: CONFIG, from: 3, to: 3, text: "hunter22", unsaved: false, errors: 'Line 3\n "password": "hunter22"' } }); return it.heard.slice(1).map((h: any) => JSON.parse(String(h.messages.at(-1).content))); };
  const [config, env, db, photo, made, root] = await seen({ path: CONFIG }, { path: "sites/dev/.env" }, { path: "sites/dev/database/dev.sqlite" }, { path: "sites/dev/public/photo.txt" }, { path: "node_modules/y/index.js" }, { path: "" });
  assert.match(config.content, /"user": "root", "password": "\[hidden\]"/);
  assert.equal(env.names, "TOKEN=[set]\nEMPTY=");
  for (const no of [db, photo, made]) assert.ok(no.error);
  assert.ok(root.folder.includes("sites/") && root.folder.includes("node_modules/ (made by a program)"));
  assert.doesNotMatch(JSON.stringify(it.heard), /hunter2|of somebody|records"/);
  it.says = [uses("search_code", { text: "hunter2" }), uses("search_code", { text: "hunter2", folder: "sites" }), { content: "No." }];
  await run("change", "gym", "Look for it");
  assert.doesNotMatch(it.heard.slice(1).map((h: any) => String(h.messages.at(-1).content)).join(), /sites\/dev/);
});

test("a setting is changed without its keys being lost, and its draft doesn't tell them", async () => {
  it.says = [uses("edit_file", { path: CONFIG, old_text: '"password": "[hidden]"', new_text: '"password": "x"' }), uses("write_file", { path: CONFIG, content: "{}" }), uses("edit_file", { path: CONFIG, old_text: '"port": 1', new_text: '"port": 3306' }), uses("read_file", { path: CONFIG }), uses("propose", { explanation: "The port.", summary: "The port of the database" })];
  const s = await run("change", "loopar", "The port is 3306");
  assert.match(String(it.heard[1].messages.at(-1).content), /where a key is/);
  assert.match(String(it.heard[2].messages.at(-1).content), /they would be lost/);
  assert.match(String(it.heard[4].messages.at(-1).content), /3306[\s\S]*\[hidden\]|\[hidden\][\s\S]*3306/);
  assert.doesNotMatch(JSON.stringify(it.heard), /hunter2/);
  const n = approved(s)!, done = await run(n.task, n.app, n.text, n.more);
  assert.deepEqual([done.applied, done.checks, done.stale], [true, [], true]);
  assert.match(fs.readFileSync(path.join(ROOT, CONFIG), "utf8"), /"port": 3306, "user": "root", "password": "hunter22"/);
});

test("by hand it is all kept, and what git doesn't keep comes back from the trash", () => {
  const was = open(ROOT, CONFIG);
  assert.throws(() => keep(ROOT, CONFIG, "{ not", was.hash), /doesn't parse/);
  keep(ROOT, CONFIG, "{}\n", was.hash);
  const [g] = trashed(ROOT);
  assert.deepEqual([g!.path, g!.why], [CONFIG, "before"]);
  putBack(ROOT, g!.id);
  assert.equal(open(ROOT, CONFIG).content, was.content);
  make(ROOT, "apps/gym/docs/a.md", false);
  assert.throws(() => make(ROOT, "apps/gym/docs/a.md", false), /there already/);
  assert.throws(() => make(ROOT, "apps/other", true), /\/new/);
  move(ROOT, "apps/gym/docs/a.md", "apps/gym/docs/b.md");
  const gone = takeAway(ROOT, "apps/gym/docs")!;
  assert.ok(!fs.existsSync(path.join(ROOT, "apps/gym/docs")));
  putBack(ROOT, gone.id);
  assert.ok(fs.existsSync(path.join(ROOT, "apps/gym/docs/b.md")));
  assert.equal(takeAway(ROOT, "apps/gym/node_modules"), null, "a program makes it again");
  for (const no of ["apps/gym", "sites/dev", "sites/dev/config", "sites/dev/database", "apps", ".git", "package.json", "../x"]) assert.throws(() => takeAway(ROOT, no), undefined, no);
  empty(ROOT);
  assert.deepEqual(trashed(ROOT), []);
});

test("what is missing is told with the server down", async () => {
  it.up = false;
  put("apps/gym/package.json", '{ "dependencies": { "there": "^1.0.0", "old": "^2.0.0", "gone": "^1.0.0" } }');
  put("apps/gym/node_modules/there/package.json", '{ "version": "1.2.0" }'); put("apps/gym/node_modules/old/package.json", '{ "version": "1.0.0" }');
  const all = await projectState(ROOT), of = (name: string) => all.find((f) => f.name === name)!;
  assert.deepEqual([of("the server").ok, of("libraries of gym").ok, of("libraries of gym").command, of("libraries of gym").in], [false, false, "bun install", "apps/gym"]);
  assert.match(of("libraries of gym").say, /not installed: gone; of another version: old 1\.0\.0/);
  assert.match(of("dev").say, /mysql, port 3306\) doesn't answer|answers/);
  assert.doesNotMatch(JSON.stringify(all), /hunter2/);
  it.up = true;
});
