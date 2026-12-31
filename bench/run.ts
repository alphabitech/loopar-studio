#!/usr/bin/env bun
/**
 * How well a model does with an app of Loopar, and what it costs: the same
 * few real tasks (tasks.ts), each on a small app made for it and taken away,
 * with the guide of its Loopar and without it.
 *
 *   bun run bench                    every task, with the guide and without
 *   bun run bench --only=deliver     some (separated by commas)
 *   bun run bench --with             only with the guide (--without: only without)
 *   bun run bench --times=3          each one several times: a model isn't always equal
 *   bun run bench --check            free: that each test tells right from wrong
 *
 * It uses the model, the key and the limits of Studio (/model), and the
 * Loopar of LOOPAR_DIR, or the folder `loopar` beside this one. One try each: what is counted is
 * what it proposes at first, written as it is.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { isLoopar } from "../studio/loopar/instances.ts";
import { chosen, ready, money, readConfig, spentThisMonth } from "../studio/engine/settings.ts";
import { create, read, type Session } from "../studio/engine/session.ts";
import { work } from "../studio/engine/run.ts";
import { readSource } from "../studio/lib/source-reader.ts";
import { TASKS, type BenchTask } from "./tasks.ts";

const ROOT = path.resolve(process.env.LOOPAR_DIR || path.join(import.meta.dirname, "../../loopar"));
const APP = `loopar-test-bench-${process.pid}`;
const DIR = path.join(ROOT, "apps", APP);
const HERE = path.join(import.meta.dirname, "app");
const arg = (name: string) => process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`))?.split("=")[1] ?? (process.argv.includes(`--${name}`) ? "yes" : "");

/** The app as it is before it is asked for anything, with a commit, like any other. */
function makeApp(task: BenchTask) {
  fs.rmSync(DIR, { recursive: true, force: true });
  const entities = path.join(DIR, "modules/workshop/entities");
  fs.cpSync(HERE, entities, { recursive: true });
  const documents = {
    "Entity:Module": { __app__: "loopar" }, "Entity:App": { __app__: "loopar" },
    [`App:${APP}`]: { name: APP, description: "A car workshop", version: "0.0.1", autor: "bench", has_website: 0 },
    "Module:workshop": { name: "workshop", description: "Workshop", app_name: APP, icon: "Wrench", in_sidebar: 1 },
    ...Object.fromEntries([["Repair Part", "repair-part"], ["Vehicle", "vehicle"], ["Repair", "repair"]].map(([n, f]) => [`Entity:${n}`, { __root__: `/apps/${APP}/modules/workshop/entities/${f}` }])),
  };
  fs.writeFileSync(path.join(DIR, "installer.json"), `${JSON.stringify({ App: { name: APP, version: "0.0.1", requires: [] }, documents, postInstaller: {} }, null, 2)}\n`);
  fs.writeFileSync(path.join(DIR, "installer.ts"), "import { CoreInstaller } from 'loopar';\n\nexport default class Installer extends CoreInstaller {}\n");
  edit(task.broken ?? {});
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=bench", "-c", "user.email=bench@localhost", ...a], { cwd: DIR, stdio: "ignore" });
  git("init", "-q"); git("add", "-A"); git("commit", "-qm", "The workshop");
}

function edit(edits: BenchTask["solution"]) {
  for (const [file, change] of Object.entries(edits)) {
    const at = path.join(DIR, file);
    fs.writeFileSync(at, change(fs.existsSync(at) ? fs.readFileSync(at, "utf8") : ""));
  }
}

/** What each test has at hand. */
const TEST = (body: string) => `import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loopar, requestContext } from "loopar";
import { bootTestTenant } from "loopar/testing";
const APP = ${JSON.stringify(APP)};
const at = path.join(process.cwd(), "apps", APP, "modules/workshop/entities");
const source = (f: string) => fs.readFileSync(path.join(at, f), "utf8");
let t: any;
before(async () => { t = await bootTestTenant({ apps: [APP] }); });
after(async () => { await t?.teardown(); });
const vehicle = async (name: string) => { if (!await loopar.db.count("Vehicle", { name })) await (await loopar.newDocument("Vehicle", { name, owner_name: "Ana Paz", phone: "617-555-0100", model: "Corolla" })).save(); };
const repair = async (plate: string, more = {}) => {
  await vehicle(plate);
  const d = await loopar.newDocument("Repair", { vehicle: plate, problem: "Brakes", received_on: "2026-01-10", ...more });
  await d.save();
  return d.name;
};
const stored = async (name: string, field: string) => { const v = await loopar.db.getValue("Repair", field, name); return field === "status" ? v : Number(v); };
async function ask(action: string, { user = "Administrator", method = "POST", query = {}, data = {} }: Record<string, any> = {}) {
  const { default: Controller } = await import(path.join(at, "repair/repair-controller.ts"));
  const req: any = { method, headers: {}, query, body: data, __ROUTE_MODE__: "rpc", __WORKSPACE_NAME__: user ? "desk" : "web" };
  const was = { award: loopar.auth.award, user: loopar.auth.user };
  loopar.auth.award = async () => (user ? { name: user, user_type: "System User" } : null) as any;
  loopar.auth.user = () => user;
  try {
    return await requestContext.run({ tenant: { name: t.name }, req, res: {} } as any, async () => {
      const c = new Controller({ req, res: {}, method, document: "Repair", query, data, body: data, ...query });
      c.validateCsrf = async () => true;
      c.action = action;
      const r = await c.sendAction(action);
      if (r?.title === "Action not found" || Number(r?.status) >= 400) throw new Error(r.message || r.title || "refused");
      return r;
    });
  } finally { Object.assign(loopar.auth, was); }
}
${body}
`;

/** Is it done? The hidden test, then its types and its layer, as they are in its Loopar. */
function judge(task: BenchTask): string {
  const file = path.join(DIR, "test", "bench.test.ts");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, TEST(task.test));
  const r = spawnSync(process.execPath, ["test", "--timeout=120000", `./${path.relative(ROOT, file)}`], { cwd: ROOT, encoding: "utf8", env: { ...process.env, NODE_ENV: "", LOOPAR_PROGRESS: "off" } });
  fs.rmSync(file);
  if (!r.status) return "";
  const out = `${r.stdout}\n${r.stderr}`;
  return [...out.matchAll(/^(?:AssertionError|error|TypeError|SyntaxError|ReferenceError)[^\n]*/gm)].map((m) => m[0]).slice(0, 2).join(" · ").replace(/: Expected values to be strictly equal:$/, "").slice(0, 300) || out.trim().slice(-220);
}

interface Result { id: string; guide: boolean; ok: boolean; why: string; cost: number; seconds: number; steps: number }

async function one(task: BenchTask, guide: boolean): Promise<Result> {
  if (guide) delete process.env.STUDIO_NO_GUIDE; else process.env.STUDIO_NO_GUIDE = "1";
  makeApp(task);
  const from = Date.now();
  const run = async (data: any): Promise<Session> => {
    const s = create(ROOT, { app: APP, text: "", use: arg("model"), ...data });
    s.pid = process.pid;
    await work(ROOT, s, new AbortController().signal);
    return read(ROOT, s.id)!;
  };
  const s = await run({ task: "change", text: task.ask });
  const told = { id: task.id, guide, cost: s.cost, seconds: Math.round((Date.now() - from) / 1000), steps: s.steps.length };
  if (s.status !== "done" || !s.changes) return { ...told, ok: false, why: s.error || `It proposed nothing: ${s.answer.replace(/\s+/g, " ").slice(0, 160)}` };
  const done = await run({ task: "apply", after: s.id });
  const bad = done.checks?.filter((c) => !c.ok) ?? [];
  if (done.status !== "done" || bad.length) return { ...told, ok: false, why: done.error || bad.map((c) => `${c.name}: ${c.problems[0]?.text || c.note}`).join(" · ") };
  const why = judge(task);
  return { ...told, ok: !why, why };
}

/** With all its decimals: a cheap model spends less than a cent. */
const cents = (n: number) => `$${n.toFixed(4)}`;
const sum = (list: Result[], f: (r: Result) => number) => list.reduce((n, r) => n + f(r), 0);
const average = (list: Result[], f: (r: Result) => number) => sum(list, f) / (list.length || 1);

async function main() {
  if (!isLoopar(ROOT)) throw new Error(`There is no Loopar in ${ROOT}: say where with LOOPAR_DIR.`);
  const only = arg("only").split(",").filter(Boolean);
  const tasks = TASKS.filter((t) => !only.length || only.includes(t.id));
  if (!tasks.length) throw new Error(`There are these: ${TASKS.map((t) => t.id).join(", ")}`);
  process.chdir(ROOT);
  // Before spending: what it reads with has to see the app.
  makeApp(tasks[0]);
  if (!(readSource(`apps/${APP}/modules/workshop/entities/repair/repair.ts`) as any).content) throw new Error("The app of the bench can't be read: nothing was asked.");

  if (arg("check")) {
    let wrong = 0;
    for (const task of tasks) {
      makeApp(task);
      const before = judge(task);
      edit(task.solution);
      const after = judge(task);
      const ok = !!before && !after;
      if (!ok) wrong++;
      console.log(`${ok ? "✓" : "✗"} ${task.id.padEnd(14)}${ok ? "" : before ? `the solution doesn't pass: ${after}` : "it passes without doing anything"}`);
    }
    process.exitCode = wrong ? 1 : 0;
    return;
  }

  const wanted = arg("model"), model = chosen(readConfig(), "", wanted);
  if (wanted && model?.id !== wanted) throw new Error(`There is no key for ${wanted}. There is for: ${ready().map((m) => m.id).join(", ")}`);
  if (!model) throw new Error("Choose Studio's model first: open loopar, /model.");
  const config = readConfig(), times = Math.min(10, Math.max(1, Number(arg("times")) || 1));
  const ways = arg("with") ? [true] : arg("without") ? [false] : [false, true];
  const turns = tasks.length * times * ways.length;
  console.log(`${model.label} · ${tasks.length} task${tasks.length > 1 ? "s" : ""} × ${ways.length * times} = ${turns} runs, up to ${money(config.perTask)} each, on your account (${money(spentThisMonth())} of ${money(config.monthly)} this month)\n`);
  const all: Result[] = [];
  for (const task of tasks) for (let n = 0; n < times; n++) for (const guide of ways) {
    process.stdout.write(`  ${task.id.padEnd(14)}${guide ? "with guide   " : "without      "}`);
    const r = await one(task, guide);
    all.push(r);
    if (!r.cost && /^\d{3} |key|credit|limit of this month/.test(r.why)) { all.pop(); console.log(`\n\n  ${r.why}`); throw new Error("\n  The model couldn't be used: nothing was measured."); }
    console.log(`${r.ok ? "✓" : "✗"}  ${cents(r.cost)}  ${String(r.seconds).padStart(4)}s  ${String(r.steps).padStart(3)} steps${r.ok ? "" : `  ${r.why}`}`);
  }
  console.log("");
  for (const guide of ways) {
    const list = all.filter((r) => r.guide === guide), good = list.filter((r) => r.ok).length;
    console.log(`  ${guide ? "With the guide:   " : "Without the guide:"} ${good} of ${list.length} right · ${cents(average(list, (r) => r.cost))} and ${Math.round(average(list, (r) => r.seconds))}s each${good ? ` · ${cents(sum(list, (r) => r.cost) / good)} per right one` : ""}`);
  }
  const file = path.join(ROOT, ".loopar/studio", `bench-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, "-")}.json`);
  fs.writeFileSync(file, `${JSON.stringify({ model: model.model, at: new Date().toISOString(), results: all }, null, 2)}\n`);
  console.log(`\n  Kept in ${file}`);
}

const clean = () => fs.rmSync(DIR, { recursive: true, force: true });
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => { clean(); process.exit(130); });
try { await main(); } catch (e: any) { console.error(e.message); process.exitCode = 1; } finally { clean(); }
process.exit();
