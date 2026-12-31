/**
 * A new app, or what one that exists lacks. What an app is made of, and how, is of each Loopar's version:
 * its own desk assistant says it (../loopar/contract.ts, build-*). Here is
 * the conversation, with the model and the limit of Studio.
 */
import { MOST as ATTACHED, toldAttached } from "./attached.ts";
import type { Kit, PlanView } from "../loopar/contract.ts";
import { converse, model, type Tool } from "./chat.ts";
import { hashOf, keepUndo } from "./files.ts";
import { drop, keep, recall, type Kept } from "./kept.ts";
import { about, call, serverStatus } from "./loopar.ts";
import * as sessions from "./session.ts";
import { onlyNew } from "./only-new.ts";
import { since } from "./talk.ts";
import { check, checks, language, type Work } from "./tasks.ts";

/** Everything here is done by the running server. */
async function ready(w: Work) {
  if ((await about(w.root)).locked) throw new Error("This server is in production: apps are made where they are developed, not here.");
  if (await serverStatus(w.root) !== "online") throw new Error("The server is down, and it is the one that makes the app. Start it first (/start), or find what broke it (/repair).");
}

const doing: Record<string, (a: any) => string> = {
  list_modules: () => "Seeing the modules there are",
  find_entities: (a) => `Looking for ${a.query}`,
  search_code: (a) => `Looking for "${String(a.text).slice(0, 40)}"`,
};

/** A plan for `text`. `into`: the app it is for, and what was asked there, whose code comes after. */
async function plan(w: Work, text: string, into: { app: string; ask: string } | null = null) {
  const m = model("", w.s.use), by = `${m.baseURL} ${m.model}`;
  await ready(w);
  w.step("Asking Loopar how its apps are made", "run", "", { kind: "think" });
  const app = into?.app;
  const kit: Kit = await call(w.root, "build-kit", app ? { app } : {}, { signal: w.signal });
  if (app && !kit.app) throw new Error("This Loopar doesn't know yet how to add to an app from here. If you just updated it, restart it (/restart); else update it (/update), or make it in the desk.");
  const before = w.s.after ? sessions.read(w.root, w.s.after) : null;
  // Going on with the same plan, all that was said of it is there.
  const base = hashOf(kit.system), was = before && (before.plan || before.task === "new") ? recall(w.root, w.s, "plan", by, () => base) : null;
  const news = was ? since(was.of, was.since, app || w.s.app) : [];
  const messages: any[] = [
    ...(was ? was.talk.messages : [{ role: "system", content: kit.system }]),
    ...(news.length ? [{ role: "user", content: `[Note of the application, since then:\n${news.join("\n")}]` }] : []),
    ...(before && !was ? [{ role: "user", content: `[Note of the application, what came before: the user asked for "${before.text}". ${before.plan ? `You proposed this plan, not built yet: ${JSON.stringify(before.plan.plan).slice(0, 60_000)}` : `You answered: ${before.answer.slice(0, 4000)}`}]` }] : []),
    { role: "user", content: text || `I want a new app. (The user gave no detail: ask, in ${language()}, what it is for.)` },
    ...toldAttached(w.root, (was || !before ? w.s.attached ?? [] : [...(before.attached ?? []), ...(w.s.attached ?? [])]).slice(-ATTACHED)),
  ];
  const kept: Kept = { app: app ?? "", model: by, base, start: [], topics: [], files: {}, list: [], draft: [], messages };
  w.step("Thinking about it", "run", "", { kind: "think" });
  let refused = "";
  const tools: Tool[] = kit.tools.map((spec: Tool["spec"]) => (spec.function.name === kit.proposes ? {
    spec, ends: true, step: () => "Checking the plan", did: () => ({ kind: "think" }),
    run: async (plan) => {
      const r = await call(w.root, "build-check", { site: kit.site, plan, ...(app ? { app } : {}) }, { signal: w.signal });
      if (r.problems.length || !r.view) throw new Error(refused = r.problems.join("\n") || "The plan is empty.");
      w.s.plan = { site: kit.site, plan: r.plan, view: r.view, ...(into ? { into: into.app, ask: into.ask } : {}) };
      w.s.app = app || r.view.app;
      w.s.answer = r.view.summary;
      w.s.summary = into ? named(r.view) : `Make ${r.view.app}`;
    },
  } : {
    spec, step: (a) => doing[spec.function.name]?.(a) ?? `Reading ${a?.path ?? a?.entity ?? a?.name ?? "what there is"}`,
    run: (args) => call(w.root, "build-tool", { site: kit.site, name: spec.function.name, args }, { signal: w.signal }),
  }));
  const answer = await converse({
    app: app || "new", use: w.s.use, task: w.s.task, signal: w.signal, tools, onStep: w.onStep, onCost: (c) => { w.s.cost += c; w.save(); }, messages,
    onTurn: () => { keep(w.root, w.s.id, "plan", kept); if (was) drop(w.root, was.of.id, ["plan"]); },
  }).catch((e) => { throw refused && !w.signal.aborted ? new Error(`${e.message}\nThe last plan it made couldn't be built: ${refused}`) : e; });
  if (!w.s.plan) w.s.answer = answer;
}

const make = (w: Work) => {
  // Changing the plan of what an app lacks: it is still for it.
  const from = w.s.after ? sessions.read(w.root, w.s.after)?.plan : null;
  return plan(w, w.s.text, from?.into ? { app: from.into, ask: `${from.ask}\n${w.s.text}`.trim() } : null);
};

/** What the work under way needs and isn't there (tasks.ts, make_entities). */
export const planLacking = (w: Work) => plan(w, `The user asked, about the app ${w.s.app}: "${w.s.text}"\n\nWhat that needs and the app doesn't have: ${w.lacks}`, { app: w.s.app, ask: w.s.text });

const named = (v: PlanView) => [...v.modules, ...v.entities.map((e) => (e.new ? e.name : `${e.name} (changed)`)), ...v.pages].join(", ").slice(0, 120);

async function build(w: Work) {
  await ready(w);
  const from = w.s.after ? sessions.read(w.root, w.s.after) : null;
  if (!from?.plan) throw new Error("There is nothing to make.");
  const { site, plan, view, into, ask } = from.plan;
  w.s.app = into || view.app;
  w.s.summary = from.summary;
  // What failed already in an app that exists isn't of this.
  if (into) w.step("Seeing how the checks were", "run", "", { kind: "check" });
  const was = into ? [await check(w, "types"), await check(w, "layers")] : [];
  w.step(`Making ${into ? from.summary : view.app}`, "run", `in ${site}`);
  const r = await call(w.root, "build", { site, plan }, { timeoutMs: 11 * 60_000 });
  if (r.undo) {
    keepUndo(w.root, { id: w.s.id, app: w.s.app, at: Date.now(), changes: [], build: { id: r.undo, site, ...(into ? { part: from.summary } : {}) } });
    w.s.applied = true;
    sessions.save(w.root, { ...from, plan: null, applied: true });
  }
  w.s.list = r.made;
  if (r.failed) throw new Error(`${r.failed.name} could not be made: ${r.failed.error}\n${r.made.length ? "What was made before it is there: undo it (u), or say what to do about it." : "Nothing was made."}`);
  w.settle("ok", `${r.made.length} part${r.made.length === 1 ? "" : "s"}, in ${site}`);
  const all = onlyNew(await checks(w, false), was);
  w.s.checks = all;
  if (into) {
    // Its code is asked for next (work.ts), now that there is something to write it on.
    if (view.next && all.every((c) => c.ok)) w.s.given = { goOn: `This was asked: "${ask}"\n\nWhat it needed is made now: ${r.made.join(", ")}. Write what is left: ${view.next}\nRead first the .def.ts of what was made. If nothing is left to write, say so.`, ask };
    w.s.answer = `${view.next ? "It is made" : "Done: it is made, and it already works in the desk"}${all.every((c) => c.ok) ? "" : ", but the checks don't pass"}.`;
    return;
  }
  const at = (await about(w.root)).sites.find((x) => x.name === site)?.url;
  w.s.answer = `${all.every((c) => c.ok) ? `${view.app} is made and working` : `${view.app} is made, but its checks don't pass`}. It is in the desk of ${site}${at ? `: ${at}/desk` : ""}.${view.next ? `\n\nWhat comes next: ${view.next}` : ""}`;
}

export const TASKS = { new: make, build };
