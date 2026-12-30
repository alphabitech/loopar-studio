/** What the model is told of how an app is made, and when. Needs no Loopar: a guide is files. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Guide, topicOf, topicsFor } from "../studio/engine/guide.ts";
import { Draft } from "../studio/engine/files.ts";

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "studio-guide-"));
after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
const put = (file: string, text: string) => { fs.mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true }); fs.writeFileSync(path.join(ROOT, file), text); };
const app = (name: string, requires = "") => put(`apps/${name}/installer.json`, JSON.stringify({ documents: { [`App:${name}`]: { requires } } }));

put("packages/loopar/guide/README.md", "# Not a topic\n> x\n");
for (const [name, when] of [["app", "Where things go."], ["model", "Rules of a record."], ["routes", "Actions."]]) put(`packages/loopar/guide/${name}.md`, `# About ${name}\n> ${when}\n\nHow a ${name} is.\n`);
put("packages/loopar/guide/broken.md", "no title\n");
app("gym", "erp"); app("erp", "base"); app("base"); app("other");
put("apps/base/guide/prices.md", "# Prices\n> What things cost.\n\nAsk the base.\n");
put("apps/other/guide/secret.md", "# Other\n> Not of gym.\n");
put("apps/gym/modules/gym/entities/member/member.def.ts", "export default defineEntity({});\n");
put("apps/gym/modules/gym/entities/member/member.ts", "export const a = 1;\n");

test("a Loopar's topics, and those of the apps this one is built on, near or far", () => {
  assert.deepEqual(topicsFor(ROOT, "gym").map((t) => t.name), ["app", "model", "routes", "base/prices"]);
  assert.deepEqual(topicsFor(fs.mkdtempSync(path.join(ROOT, "old-")), "gym"), [], "one from before there was a guide");
});

test("it has a line of each and the first ones whole; the rest, once, when it asks", () => {
  const g = new Guide(ROOT, "gym", ["app"]);
  assert.match(g.text, /- model: Rules of a record\./);
  assert.match(g.text, /How a app is\./);
  assert.doesNotMatch(g.text, /How a model is\./);
  assert.match(JSON.stringify(g.take(["model", "app", "nope"])), /How a model is/);
  assert.deepEqual(g.take(["model"]), { already_read: ["model"] });
  assert.match(String(g.take(["nope"]).error), /no topic nope.*base\/prices/);
});

test("what it didn't read before writing a kind of file, it reads then, once", () => {
  const g = new Guide(ROOT, "gym", ["app"]);
  const file = "apps/gym/modules/gym/entities/member/member.ts";
  assert.throws(() => g.before(file), /Not written yet[\s\S]*How a model is/);
  g.before(file);
  g.before("apps/gym/jobs.ts"); // this Loopar has no topic of it
});

test("which topic is a file's", () => {
  const is = (f: string) => topicOf(`apps/gym/${f}`);
  const m = "modules/gym/entities/member";
  assert.deepEqual([`${m}/member.ts`, `${m}/member-controller.ts`, `${m}/member.def.ts`, `${m}/member.api.ts`, `${m}/client/member-form.tsx`, `${m}/prices.ts`, "modules/gym/prices.ts", "jobs.ts", "migrations/0001-a.ts", "installer.ts", "test/a.test.ts", "translations/es.json"].map(is),
    ["model", "routes", "definition", "other-apps", "client", "data", "data", "background", "background", "permissions", "tests", ""]);
});

test("it doesn't make half an entity, nor touch what Loopar writes", () => {
  const d = new Draft(ROOT, "gym");
  assert.throws(() => d.write("apps/gym/modules/gym/entities/visit/visit.def.ts", "export default defineEntity({});"), /new entity or page/);
  d.write("apps/gym/modules/gym/entities/member/member.def.ts", "export default defineEntity({ name: 'Member' });");
  assert.throws(() => d.write("apps/gym/installer.json", "{}"), /written by Loopar/);
});
