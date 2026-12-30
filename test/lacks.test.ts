/** What is asked needs an entity that isn't there: it is planned, made once approved, and its code comes after. With a pretended Loopar. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { pretend } from "./pretended.ts";

const P = await pretend("lacks");
const { ROOT, put, it, uses, run, askedOf, sessions } = P;
const { lastUndo, undo } = await import("../studio/engine/files.ts");
after(P.close);

const view = { summary: "Suppliers for the gym.", next: "Refuse one without a phone", app: "gym", apps: [], modules: [], entities: [{ name: "Supplier", new: true, purpose: "Who sells to it", fields: ["phone"] }], pages: [] };
const agent = (kit: string) => P.agent(`
  "build-kit": { ${kit} site: "dev", system: "How it is made", proposes: "propose_plan", tools: [{ type: "function", function: { name: "propose_plan", parameters: { type: "object", properties: {} } } }] },
  "build-check": a.plan?.bad ? { problems: ["Supplier: of another app."], plan: a.plan, view: null } : { problems: [], plan: a.plan, view: ${JSON.stringify(view)} },
  build: { made: ["entity Supplier"], failed: null, undo: "undo-1", site: "dev" },
  "build-undo": { undone: ["Supplier"] },
  check: { name: a.what, ok: false, note: "1 error", problems: [{ file: "apps/gym/old.ts", line: 1, text: "from before" }] },
`);
put("apps/gym/installer.json", JSON.stringify({ documents: {} })); put("apps/gym/modules/a.ts", "export const a = 1;\n");
agent("app: a.app, ");
const ASK = "Keep our suppliers, each with its phone";

test("asking, planning, making and what is left to write", async () => {
  it.says = [uses("make_entities", { what: "Supplier: phone" }), uses("propose_plan", { bad: true }), uses("propose_plan", { entities: ["Supplier"] })];
  const s = await run("change", "gym", ASK);
  assert.deepEqual([s.status, s.error, s.app, s.changes, s.plan?.into, s.plan?.ask, s.plan?.view.entities[0].name], ["done", "", "gym", null, "gym", ASK, "Supplier"]);
  assert.deepEqual(askedOf("build-kit").at(-1), { app: "gym" });
  assert.equal(askedOf("build-check").at(-1).app, "gym");
  assert.match(it.heard[1].messages.at(-1).content, /suppliers[\s\S]*Supplier: phone/, "the plan knows what was asked and what it lacks");
  assert.match(it.heard[2].messages.at(-1).content, /of another app/);

  // Changing the plan before it is made: it is still for that app, and for what was asked.
  it.says = [uses("propose_plan", { entities: ["Supplier"] })];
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
  it.up = false;
  it.says = [uses("make_entities", { what: "Supplier" }), { content: "Start the server first." }];
  const s = await run("change", "gym", ASK);
  assert.deepEqual([s.plan, s.answer], [null, "Start the server first."]);
  assert.match(it.heard[1].messages.at(-1).content, /server is down/);
  it.up = true;
  agent("");
  it.says = [uses("make_entities", { what: "Supplier" })];
  assert.match((await run("change", "gym", ASK)).error, /doesn't know yet how to add to an app/);
});
