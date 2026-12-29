/** What is asked needs an entity that isn't there: it is planned, made once approved, and its code comes after. With a pretended Loopar. */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "studio-lacks-")));
process.env.LOOPAR_HOME = path.join(ROOT, "home");
const { writeConfig } = await import("../src/engine/settings.ts");
const { lastUndo, undo } = await import("../src/engine/files.ts");
const sessions = await import("../src/engine/session.ts");
const { work } = await import("../src/engine/run.ts");

const put = (file: string, text: string) => { fs.mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true }); fs.writeFileSync(path.join(ROOT, file), text); };
/** Its answers, by op; it notes what it is asked. */
const agent = (kit: string) => put("packages/loopar/bin/agent.ts", `
import fs from "node:fs";
const op = process.argv[2], a = JSON.parse(await Bun.stdin.text());
fs.appendFileSync("asked.jsonl", JSON.stringify([op, a]) + "\\n");
const view = { summary: "Suppliers for the gym.", next: "Refuse one without a phone", app: "gym", apps: [], modules: [], entities: [{ name: "Supplier", new: true, purpose: "Who sells to it", fields: ["phone"] }], pages: [] };
const r = {
  about: { contract: 1, version: "9", mode: "development", locked: false, port: 1, edge: null, sites: [{ name: "dev", url: "http://dev" }] },
  "build-kit": { ${kit} site: "dev", system: "How it is made", proposes: "propose_plan", tools: [{ type: "function", function: { name: "propose_plan", parameters: { type: "object", properties: {} } } }] },
  "build-check": a.plan?.bad ? { problems: ["Supplier: of another app."], plan: a.plan, view: null } : { problems: [], plan: a.plan, view },
  build: { made: ["entity Supplier"], failed: null, undo: "undo-1", site: "dev" },
  "build-undo": { undone: ["Supplier"] },
  check: { name: a.what, ok: false, note: "1 error", problems: [{ file: "apps/gym/old.ts", line: 1, text: "from before" }] },
}[op];
console.log("\\n" + JSON.stringify({ agent: 1, ok: true, result: r }));
`);
const askedOf = (op: string) => fs.readFileSync(path.join(ROOT, "asked.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter(([o]) => o === op).map(([, a]) => a);

let says: any[] = [], heard: any[] = [];
const model = Bun.serve({ port: 0, async fetch(req) {
  heard.push(await req.json());
  const line = (x: any) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", ...x })}\n\n`;
  return new Response(`${line({ choices: [{ index: 0, delta: { role: "assistant", ...(says.shift() ?? { content: "Done." }) } }] })}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
} });
const uses = (name: string, args: any) => ({ tool_calls: [{ index: 0, id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } }] });
let up = true;
const supervisor = net.createServer((s) => s.on("data", () => s.write(`${JSON.stringify({ id: 1, ok: true, result: { processes: [{ name: "loopar-core", status: up ? "online" : "stopped", pid: 1 }] } })}\n`)).on("error", () => {}));

before(async () => {
  put("package.json", "{}"); put("packages/loopar/package.json", "{}"); put("asked.jsonl", "");
  put("apps/gym/installer.json", JSON.stringify({ documents: {} })); put("apps/gym/modules/a.ts", "export const a = 1;\n");
  agent('app: a.app, ');
  fs.mkdirSync(path.join(ROOT, ".loopar"), { recursive: true });
  await new Promise<void>((done) => supervisor.listen(path.join(ROOT, ".loopar/supervisor.sock"), done));
  writeConfig({ use: "other", monthly: 100, perTask: 10, keys: { other: "a-key" }, other: { label: "Fake", provider: "Fake", key: "other", model: "fake", baseURL: `http://127.0.0.1:${model.port}/v1`, price: { input: 1, cached: 1, output: 1 } } });
});
after(() => { void model.stop(true); supervisor.close(); fs.rmSync(ROOT, { recursive: true, force: true }); });

const run = async (task: any, app: string, text = "", more = {}) => {
  heard = [];
  const s = sessions.create(ROOT, { app, task, text, ...more });
  s.pid = process.pid;
  await work(ROOT, s, new AbortController().signal);
  return sessions.read(ROOT, s.id)!;
};
const ASK = "Keep our suppliers, each with its phone";

test("asking, planning, making and what is left to write", async () => {
  says = [uses("make_entities", { what: "Supplier: phone" }), uses("propose_plan", { bad: true }), uses("propose_plan", { entities: ["Supplier"] })];
  const s = await run("change", "gym", ASK);
  assert.deepEqual([s.status, s.error, s.app, s.changes, s.plan?.into, s.plan?.ask, s.plan?.view.entities[0].name], ["done", "", "gym", null, "gym", ASK, "Supplier"]);
  assert.deepEqual(askedOf("build-kit").at(-1), { app: "gym" });
  assert.equal(askedOf("build-check").at(-1).app, "gym");
  assert.match(heard[1].messages.at(-1).content, /suppliers[\s\S]*Supplier: phone/, "the plan knows what was asked and what it lacks");
  assert.match(heard[2].messages.at(-1).content, /of another app/);

  // Changing the plan before it is made: it is still for that app, and for what was asked.
  says = [uses("propose_plan", { entities: ["Supplier"] })];
  const other = await run("new", "gym", "With an address too", { after: s.id });
  assert.deepEqual([other.plan?.into, other.plan?.ask], ["gym", `${ASK}\nWith an address too`]);
  assert.deepEqual(askedOf("build-kit").at(-1), { app: "gym" });

  const made = await run("build", "gym", "", { after: other.id });
  assert.deepEqual([made.status, made.app, made.applied, made.list], ["done", "gym", true, ["entity Supplier"]]);
  assert.ok(made.checks!.every((c) => c.ok), "what failed before isn't of this");
  assert.match(made.given!.goOn, /suppliers[\s\S]*entity Supplier[\s\S]*Refuse one without a phone/);
  assert.equal(sessions.read(ROOT, other.id)!.plan, null, "it can't be made twice");

  assert.equal(lastUndo(ROOT, "gym")!.build!.part, "Supplier");
  await undo(ROOT, "gym");
  assert.deepEqual(askedOf("build-undo").at(-1), { id: "undo-1", site: "dev" });
});

test("with the server down it says so, and a Loopar that can't yet, too", async () => {
  up = false;
  says = [uses("make_entities", { what: "Supplier" }), { content: "Start the server first." }];
  const s = await run("change", "gym", ASK);
  assert.deepEqual([s.plan, s.answer], [null, "Start the server first."]);
  assert.match(heard[1].messages.at(-1).content, /server is down/);
  up = true;
  agent("");
  says = [uses("make_entities", { what: "Supplier" })];
  assert.match((await run("change", "gym", ASK)).error, /doesn't know yet how to add to an app/);
});
