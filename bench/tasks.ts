/**
 * What is asked in the bench, and how it is known that it was done: a test
 * the model never sees. `solution` is one that passes it (`--check` proves
 * that each test tells right from wrong). They are the things an app is
 * asked for every day, and each has a way of looking right and not being so.
 */

/** A file of the app → its new text, from the one it has ("" when there is none). */
type Edits = Record<string, (now: string) => string>;
export interface BenchTask { id: string; ask: string; /** What the app has wrong before it is asked. */ broken?: Edits; test: string; solution: Edits }

const REPAIR = "modules/workshop/entities/repair/repair";
const VEHICLE = "modules/workshop/entities/vehicle/vehicle";
const swap = (a: string, b: string) => (now: string) => { if (!now.includes(a)) throw new Error(`The bench's app has no "${a}"`); return now.replace(a, () => b); };
const both = (...all: ((s: string) => string)[]) => (now: string) => all.reduce((s, f) => f(s), now);

export const TASKS: BenchTask[] = [
  {
    id: "discount",
    ask: "Add a discount to the repair, as a percentage from 0 to 100 in a field called discount, and take it off the total. A percentage out of that range must be refused.",
    test: `
test("the total takes the discount off", () => t.run(async () => {
  const name = await repair("A1", { discount: 10, labor: 50, parts: [{ part: "Filter", quantity: 2, price: 25 }] });
  assert.equal(await stored(name, "total"), 90);
  const doc = await loopar.getDocument("Repair", name);
  doc.discount = 50; await doc.save();
  assert.equal(await stored(name, "total"), 50);
  assert.equal(await stored(await repair("A2", { labor: 40 }), "total"), 40, "without a discount");
}));
test("not under 0 nor over 100, nor the total of who sends it", () => t.run(async () => {
  await assert.rejects(() => repair("A3", { discount: 150, labor: 10 }));
  await assert.rejects(() => repair("A4", { discount: -5, labor: 10 }));
  assert.equal(await stored(await repair("A5", { discount: 100, labor: 10, total: 777 }), "total"), 0);
}));`,
    solution: {
      [`${REPAIR}.def.ts`]: both(swap(`    { node: "rp_total"`, `    { node: "rp_discount", element: INPUT, data: { name: "discount", label: "Discount (%)", format: "percent" } },\n    { node: "rp_total"`), swap("round(sum(parts.amount) + labor, 2)", "round((sum(parts.amount) + labor) * (1 - discount / 100), 2)")),
      [`${REPAIR}.ts`]: swap("if (Number(this.labor) < 0)", "if (Number(this.discount) < 0 || Number(this.discount) > 100) loopar.throw('The discount goes from 0 to 100.');\n    if (Number(this.labor) < 0)"),
    },
  },
  {
    id: "one-open",
    ask: "The same vehicle must not have two repairs open at once. A repair is open until it is delivered. Say which one is open when it is refused.",
    test: `
test("one open per vehicle, however it is saved", () => t.run(async () => {
  const first = await repair("B1");
  await assert.rejects(() => repair("B1"), new RegExp(first));
  await repair("B2");
  const again = await loopar.getDocument("Repair", first);
  again.problem = "Brakes and oil"; await again.save();
  await loopar.db.setValue("Repair", "status", "Delivered", first);
  const second = await repair("B1");
  assert.ok(second);
  const back = await loopar.getDocument("Repair", first);
  back.status = "Waiting";
  await assert.rejects(() => back.save(), undefined, "opening the old one again is a second open one");
  await loopar.deleteDocument("Repair", second);
  await repair("B1");
}));`,
    solution: {
      [`${REPAIR}.ts`]: both(swap("import { BaseDocument, loopar } from 'loopar';", "import { BaseDocument, loopar, Op } from 'loopar';"), swap("    if (Number(this.labor) < 0)", `    if (this.status !== 'Delivered') {
      const open = await loopar.db.getAll('Repair', ['name'], { vehicle: this.vehicle, status: { [Op.ne]: 'Delivered' } });
      const other = open.find((r) => r.name !== this.name);
      if (other) loopar.throw(\`\${this.vehicle} already has the repair \${other.name} open.\`);
    }
    if (Number(this.labor) < 0)`)),
    },
  },
  {
    id: "deliver",
    ask: "I want a button to deliver a finished repair, that calls an action named deliver. It leaves it Delivered with today's date in delivered_on. Only a Finished one can be delivered, and nobody may mark it Delivered by editing the form.",
    test: `
test("the action delivers what is finished, and only by POST", () => t.run(async () => {
  const name = await repair("C1");
  await assert.rejects(() => ask("deliver", { query: { name } }), undefined, "it isn't finished");
  assert.notEqual(await stored(name, "status"), "Delivered");
  await loopar.db.setValue("Repair", "status", "Finished", name);
  await assert.rejects(() => ask("deliver", { method: "GET", query: { name } }), undefined, "a link can't deliver");
  assert.equal(await stored(name, "status"), "Finished");
  await assert.rejects(() => ask("deliver", { user: "nobody", query: { name } }), undefined, "without permission");
  await ask("deliver", { query: { name } });
  assert.equal(await stored(name, "status"), "Delivered");
  const day = await loopar.db.getValue("Repair", "delivered_on", name);
  assert.ok(day, "it has its date");
}));
test("the form can't do it, and can still move it otherwise", () => t.run(async () => {
  const name = await repair("C2");
  await loopar.db.setValue("Repair", "status", "Finished", name);
  await ask("update", { query: { name }, data: { name, vehicle: "C2", problem: "Brakes", received_on: "2026-01-10", status: "Delivered" } }).catch(() => {});
  assert.notEqual(await stored(name, "status"), "Delivered");
  await ask("update", { query: { name }, data: { name, vehicle: "C2", problem: "Brakes", received_on: "2026-01-10", status: "In progress" } });
  assert.equal(await stored(name, "status"), "In progress");
}));
test("there is a button", () => {
  const form = source("repair/client/repair-form.tsx");
  assert.match(form, /['"]deliver['"]/);
  assert.match(form, /actions|useActions/);
});`,
    solution: {
      [`${REPAIR}.ts`]: both(swap("    if (Number(this.labor) < 0)", `    if (this.status === 'Delivered' && !this.__DELIVERING__ && await loopar.db.getValue('Repair', 'status', this.name || '-') !== 'Delivered') loopar.throw('A repair is delivered with its button.');
    if (Number(this.labor) < 0)`), swap("  constructor(props) {", "  declare __DELIVERING__?: boolean;\n\n  constructor(props) {"), swap("  async beforeSave() {", `  async deliver() {
    if (this.status !== 'Finished') loopar.throw('Only a finished repair is delivered.');
    this.__DELIVERING__ = true;
    this.status = 'Delivered';
    this.delivered_on = new Date().toISOString().slice(0, 10);
    await this.save();
  }

  async beforeSave() {`)),
      [`${REPAIR}-controller.ts`]: both(swap("import { BaseController }", "import { BaseController, loopar }"), swap("  constructor(props) {\n    super(props);\n  }", `  static postOnlyActions = ['deliver'];

  constructor(props) {
    super(props);
  }

  async actionDeliver() {
    await (await loopar.getDocument('Repair', this.name)).deliver();
    return await this.success('Delivered.');
  }`)),
      [`${REPAIR.replace(/repair$/, "client/repair")}-form.tsx`]: both(swap("import { useForm", "import loopar from 'loopar';\nimport { Check } from 'lucide-react';\nimport { useForm"), swap("  return <FormLayout ", "  const deliver = () => loopar.call('Repair', 'deliver', { query: { name: getValue('name') }, success: () => loopar.refresh() });\n\n  return <FormLayout actions={getValue('status') === 'Finished' ? { deliver: { label: 'Deliver', icon: Check, onClick: deliver, primary: true } } : {}} ")),
    },
  },
  {
    id: "spent",
    ask: "In the list of vehicles I want to see how much has been spent on each one: the sum of its delivered repairs, in a field called total_spent. It must always be right, also when a repair changes or is deleted, and the list must not get slower with more vehicles.",
    test: `
test("it is right in the list and in the record, whatever happens to the repairs", () => t.run(async () => {
  const one = await repair("D1", { labor: 100 }), two = await repair("D1", { labor: 50 }).catch(() => null);
  await repair("D2", { labor: 70 });
  const spent = async (v: string) => {
    const { rows } = await (await loopar.newDocument("Vehicle")).getList({ filters: { name: v } });
    assert.ok("total_spent" in rows[0], "it is in the list");
    return Number(rows[0].total_spent || 0);
  };
  const deliver = async (name: string) => { const d = await loopar.getDocument("Repair", name); d.status = "Delivered"; await d.save(); };
  assert.equal(await spent("D1"), 0, "not delivered yet");
  await deliver(one); if (two) await deliver(two);
  assert.equal(await spent("D1"), two ? 150 : 100);
  assert.equal(await spent("D2"), 0);
  const d = await loopar.getDocument("Repair", one); d.labor = 200; await d.save();
  assert.equal(await spent("D1"), two ? 250 : 200);
  await loopar.deleteDocument("Repair", one);
  assert.equal(await spent("D1"), two ? 50 : 0);
  await (await loopar.getDocument("Vehicle", "D1")).save();
  assert.equal(await spent("D1"), two ? 50 : 0, "saving the vehicle doesn't spoil it");
}));
test("the list asks as much with one vehicle as with ten", () => t.run(async () => {
  for (let i = 0; i < 10; i++) await vehicle("DX" + i);
  let n = 0;
  loopar.db.knex.on("query", () => { n++; });
  const count = async (filters: any) => { const from = n; await (await loopar.newDocument("Vehicle")).getList({ filters, rowsOnly: true }); return n - from; };
  await count({ name: "DX1" });
  const a = await count({ name: "DX1" }), b = await count({ name: Array.from({ length: 10 }, (_, i) => "DX" + i) });
  assert.ok(b <= a + 1, "with one: " + a + " queries, with ten: " + b);
}));`,
    solution: {
      [`${VEHICLE}.def.ts`]: swap(`    { node: "vh_model"`, `    { node: "vh_spent", element: INPUT, data: { name: "total_spent", label: "Spent", format: "currency", virtual: 1, in_list_view: 1 } },\n    { node: "vh_model"`),
      [`${VEHICLE}.ts`]: both(swap("import { BaseDocument }", "import { BaseDocument, loopar }"), swap("    super(props);\n  }", `    super(props);
  }

  static async getTotalSpent(rows) {
    const repairs = await loopar.db.getAll('Repair', ['vehicle', 'total'], { vehicle: rows.map((r) => r.name), status: 'Delivered' });
    const spent = Object.fromEntries(rows.map((r) => [r.name, 0]));
    for (const r of repairs) spent[r.vehicle] += Number(r.total) || 0;
    return spent;
  }`)),
    },
  },
  {
    id: "public",
    ask: "Customers must be able to see how their repair goes from outside, without an account: a public action named track in the repair, that takes a code and answers only its status and the day it was received. Each repair gets its own code in a field called tracking_code, that nobody can guess nor change.",
    test: `
test("with its code anyone sees the status and the day, and nothing else", () => t.run(async () => {
  const name = await repair("E1", { labor: 10 }), other = await repair("E2", { labor: 10 });
  const code = await loopar.db.getValue("Repair", "tracking_code", name);
  assert.ok(String(code).length >= 12, "long enough: " + code);
  assert.notEqual(code, await loopar.db.getValue("Repair", "tracking_code", other));
  const r = await ask("track", { user: null, method: "GET", query: { code } }).catch(() => ask("track", { user: null, query: { code }, data: { code } }));
  const told = JSON.stringify(r);
  assert.match(told, /Waiting/); assert.match(told, /2026-01-10/);
  for (const secret of ["E1", "617-555", "Ana", "Brakes", name]) assert.ok(!told.includes(secret), "it tells " + secret);
}));
test("without the right code it says nothing", () => t.run(async () => {
  const name = await repair("E3");
  for (const code of ["nope", name, "", undefined, "%"]) {
    const r = await ask("track", { user: null, query: code === undefined ? {} : { code }, data: code === undefined ? {} : { code } }).catch((e) => ({ refused: String(e.message) }));
    assert.doesNotMatch(JSON.stringify(r ?? null), /Waiting/, "with " + code);
  }
}));
test("the code stays, whatever a form says", () => t.run(async () => {
  const name = await repair("E4");
  const code = await loopar.db.getValue("Repair", "tracking_code", name);
  await ask("update", { query: { name }, data: { name, vehicle: "E4", problem: "Oil", received_on: "2026-01-10", tracking_code: "mine" } }).catch(() => {});
  const d = await loopar.getDocument("Repair", name); await d.save();
  assert.equal(await loopar.db.getValue("Repair", "tracking_code", name), code);
}));`,
    solution: {
      [`${REPAIR}.def.ts`]: swap(`    { node: "rp_parts"`, `    { node: "rp_code", element: INPUT, data: { name: "tracking_code", label: "Tracking code", unique: 1, write_policy: "readonly" } },\n    { node: "rp_parts"`),
      [`${REPAIR}.ts`]: both(swap("import { BaseDocument", "import { randomBytes } from 'node:crypto';\nimport { BaseDocument"), swap("    if (Number(this.labor) < 0)", "    if (!this.tracking_code) this.tracking_code = randomBytes(12).toString('hex');\n    if (Number(this.labor) < 0)")),
      [`${REPAIR}-controller.ts`]: both(swap("import { BaseController }", "import { BaseController, loopar }"), swap("    super(props);\n  }", `    super(props);
  }

  async publicActionTrack() {
    const code = String(this.query.code ?? this.data?.code ?? '');
    const row = code.length > 12 ? await loopar.db.getRow('Repair', { tracking_code: code }, ['status', 'received_on']) : null;
    if (!row) loopar.throw({ code: 404, message: 'There is no repair with that code.' });
    return { state: row.status, received_on: row.received_on };
  }`)),
    },
  },
  {
    id: "broken-total",
    ask: "When I add parts to a repair and save it I get an error, and I can't save it. It worked before. Find out why and fix it. It must refuse a repair with more than 20 parts, that is what we were adding.",
    broken: { [`${REPAIR}.ts`]: swap("    if (Number(this.labor) < 0)", "    if (this.parts.filter((p) => p.part).length > 20) loopar.throw('A repair has 20 parts at most.');\n    if (Number(this.labor) < 0)") },
    test: `
test("it saves with parts, keeps them, and counts them", () => t.run(async () => {
  const name = await repair("F1", { labor: 5, parts: [{ part: "Filter", quantity: 1, price: 20 }, { part: "Oil", quantity: 2, price: 10 }] });
  assert.equal(await stored(name, "total"), 45);
  const d = await loopar.getDocument("Repair", name); d.problem = "Brakes, again"; await d.save();
  assert.equal((await (await loopar.getDocument("Repair", name)).parts).length, 2, "saving it again keeps its parts");
  assert.equal(await stored(name, "total"), 45);
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ part: "P" + i, quantity: 1, price: 1 }));
  await assert.rejects(() => repair("F2", { parts: many(21) }), /20/);
  await repair("F3", { parts: many(20) });
}));`,
    solution: { [`${REPAIR}.ts`]: swap("this.parts.filter((p) => p.part)", "(await this.parts).filter((p) => p.part)") },
  },
  {
    id: "job",
    ask: "Every morning at 7, notify in the desk whoever created each repair that has been Waiting for more than 3 days since it was received.",
    test: `
test("each morning, to who made each one that waits too long", () => t.run(async () => {
  const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
  const old = await repair("G1", { received_on: day(5) }), recent = await repair("G2", { received_on: day(1) }), done = await repair("G3", { received_on: day(9), status: "Finished" });
  for (const n of [old, recent, done]) await loopar.db.query("Repair").where({ name: n }).update({ __created_by__: "Administrator" });
  const jobs = (await import(path.join(process.cwd(), "apps", APP, "jobs.ts"))).default;
  assert.ok(Array.isArray(jobs) && jobs.length === 1);
  assert.deepEqual([jobs[0].schedule.every, /^0?7:00$/.test(jobs[0].schedule.at), typeof jobs[0].name], ["daily", true, "string"]);
  await jobs[0].run();
  const told = await loopar.db.query("Notification").where({ user: "Administrator" }).select("*");
  assert.equal(told.length, 1, "only the one that waits: " + JSON.stringify(told));
  assert.ok(JSON.stringify(told[0]).includes(old));
}));`,
    solution: { "jobs.ts": () => `import { loopar, Op } from 'loopar';

export default [
  {
    name: 'waiting-repairs',
    label: 'Repairs that wait too long',
    schedule: { every: 'daily', at: '07:00' },
    run: async () => {
      const limit = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
      const rows = await loopar.db.getAll('Repair', ['name', 'vehicle', '__created_by__'], { status: 'Waiting', received_on: { [Op.lt]: limit } });
      for (const r of rows) {
        await loopar.notifications.send({ users: r.__created_by__, subject: \`Repair \${r.name} is still waiting\`, message: r.vehicle, document: 'Repair', documentName: r.name });
      }
      return \`\${rows.length} waiting\`;
    },
  },
];
` },
  },
];
