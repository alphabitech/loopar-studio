/**
 * The assistant for when a Loopar doesn't work. `loopar repair` calls it with
 * what it found by itself: it tells why, proposes, and waits for a yes. Where
 * it is seen is of the manager (its screen, or a terminal): what is told and
 * asked goes in lines of JSON, and the answers come the same way
 * (../manager/src/face.ts). To make and change apps there is the window.
 */
import fs from "node:fs";
import type { Answer, Face, Item, Question } from "../manager/src/face.ts";
import { doing } from "../manager/src/face.ts";
import { previousRelease } from "../manager/src/diagnose.ts";
import { stays } from "../manager/src/loopar.ts";
import { fmtDur } from "../manager/ui/draw.ts";
import { lastUndo, undo } from "./engine/files.ts";
import { approved, correcting, reply, type Next } from "./engine/flow.ts";
import { appNames } from "./engine/git.ts";
import { about, power, serverStatus } from "./engine/loopar.ts";
import * as sessions from "./engine/session.ts";
import type { Session } from "./engine/session.ts";
import { saveModel, setModel as settle } from "./engine/model.ts";
import { chosen, everyModel, money, readConfig, slotOf } from "./engine/settings.ts";
import { activityOf } from "./lib/activity.ts";

// ─── who sees it ─────────────────────────────────────────────────────────────

let answered: ((a: Answer) => void) | null = null, stop: (() => void) | null = null;

/** From here on it is told and asked in lines. Whoever sees it gone, so is this; the work under way goes on. */
export function listen(): Face {
  process.on("SIGINT", () => {});
  let rest = "";
  process.stdin.on("data", (bytes) => {
    const lines = (rest + bytes).split("\n");
    rest = lines.pop()!;
    for (const l of lines) {
      const it = JSON.parse(l);
      if (it.stop) stop?.();
      else { const to = answered; answered = null; to?.(it); }
    }
  });
  process.stdin.on("end", () => process.exit(1));
  const send = (what: { item?: Item; ask?: Question }) => { process.stdout.write(`${JSON.stringify(what)}\n`); };
  return { alone: false, tell: (item) => send({ item }), ask: (ask) => { send({ ask }); return new Promise((done) => { answered = done; }); }, stops: (how) => { stop = how; } };
}
const say = (face: Face, text: string, as: "what" | "said" | "mine" | "error" | "good" | "dim" = "said") => face.tell({ kind: "text", text, as });

// ─── its model ───────────────────────────────────────────────────────────────

class Left extends Error {}

/** False when it was left without one. */
export async function setModel(face: Face): Promise<boolean> {
  const config = readConfig();
  const write = async (what: string, value: string, good: (v: string) => string, { secret = false, leave = "Leave it" } = {}) => {
    for (;;) {
      const a = await face.ask({ text: `${what}.`, write: secret ? "Paste it here" : "Write it here", value, secret, options: [{ key: "", label: leave }] });
      if (!("said" in a)) throw new Left();
      const wrong = good(a.said.trim());
      if (!wrong) return a.said.trim();
      say(face, wrong, "error");
    }
  };
  const some = (v: string) => (v ? "" : "It can't be empty."), amount = async (what: string, now: number) => Number(await write(what, String(now), (v) => (v !== "" && Number(v) >= 0 && Number(v) <= 1000 ? "" : "A number, up to 1000.")));
  say(face, "The assistant works with a model of yours, that you pay to its provider. It receives the code it reads and the errors of the log, never your records. The prices are for each million tokens it reads and writes.");
  try {
    const all = [...Object.entries(everyModel(config)).map(([id, m]) => ({ id, label: `${m.label}  ${m.provider}, ${money(m.price.input)} and ${money(m.price.output)}` })).sort((a, b) => Number(b.id === config.use) - Number(a.id === config.use)), { id: "", label: "Another  any that speaks as OpenAI does" }];
    const a = await face.ask({ text: "Which model?", options: all.map((m, i) => ({ key: String(i + 1), label: m.label })) });
    const picked = "key" in a ? all[Number(a.key) - 1] : undefined;
    if (!picked) throw new Left();
    let slot = everyModel(config)[picked.id]?.key ?? "", more: Record<string, unknown> | null = null;
    if (!picked.id) {
      const label = await write("A name for it", "Mine", some), baseURL = await write("The address of its API", "", (v) => (/^https:\/\/\S+$|^http:\/\/(localhost|127\.0\.0\.1)[:/]\S*$/.test(v) ? "" : "An address: https://…/v1"));
      const model = await write("The model's id, as its provider writes it", "", some), input = await amount("Dollars per million tokens it reads", 1), output = await amount("Dollars per million tokens it writes", 4);
      more = { label, provider: "another", model, baseURL, input, output };
      slot = slotOf(baseURL);
    }
    const there = slot === "local" || !!config.keys[slot], key = slot === "local" ? "" : await write("Its API key (it isn't shown)", "", (v) => (v.length > 7 ? "" : "Paste the whole key."), { secret: true, ...(there ? { leave: "Keep the one there is" } : {}) }).catch((e) => { if (e instanceof Left && there) return ""; throw e; });
    const monthly = await amount("At most, dollars a month", config.monthly), was = new Set(Object.keys(everyModel(config)));
    const use = more ? saveModel({ ...more, key }).models.find((m) => !was.has(m.id))!.id : picked.id;
    settle({ use, monthly, ...(key ? { apiKey: key } : {}) });
    const next = readConfig();
    say(face, `${chosen(next)!.label}, up to ${money(next.monthly)} a month. The key is only on this machine.`, "good");
    return true;
  } catch (e) { if (!(e instanceof Left)) throw e; say(face, "The model stays as it was.", "dim"); return false; }
}

// ─── the work, as it goes ────────────────────────────────────────────────────

/** It works in its own process: closing the terminal, or losing the connection, doesn't stop it. */
async function follow(face: Face, root: string, { task, app, text, more }: Next): Promise<Session> {
  const { id } = sessions.launch(root, sessions.create(root, { app, task, text, ...more })), one = task === "apply";
  face.stops(() => sessions.stop(root, id));
  let shown = 0, told = "";
  try {
    for (;;) {
      const s = sessions.read(root, id)!, now = s.steps.at(-1);
      // What is written and tried is told one by one; what is read, together once it ends.
      if (one) for (; shown < s.steps.length && s.steps[shown]!.state !== "run"; shown++) { const it = s.steps[shown]!; face.tell({ kind: "step", text: it.label, note: it.note, state: it.state }); }
      if (s.status !== "running") {
        const secs = fmtDur(Date.now() - s.startedAt), did = activityOf(s.steps.filter((x) => x.label !== "Seeing how the server is"));
        if (!one) face.tell({ kind: "step", text: did || "Thought about it", note: `${secs}, ${money(s.cost)}`, state: s.status === "done" ? "ok" : "fail" });
        return s;
      }
      if (now?.state === "run" && told !== `${s.steps.length}`) { told = `${s.steps.length}`; face.tell({ kind: "step", text: NOW[now.label] ?? now.label, state: "run", at: one ? now.at : s.startedAt }); }
      await Bun.sleep(150);
    }
  } finally { face.stops(null); }
}

/** What it is called as it is done; once done, it is told in a word. */
const NOW: Record<string, string> = { Types: "Checking the types", Layers: "Checking the layers", Tests: "Running the tests" };

const up = (root: string) => stays(root, 20_000);

/** 0 when it works again. */
export async function repair(face: Face, root: string, report: string, app = ""): Promise<number> {
  const given = { report: fs.readFileSync(report, "utf8") };
  if (!chosen(readConfig(), app) && !await setModel(face)) return 1;
  let next: Next = { task: app && appNames(root).includes(app) ? "repair" : "explain", app, text: "", more: { given, title: "Why it doesn't work" } }, spent = 0;
  for (;;) {
    const s = await follow(face, root, next), broken = (s.applied && s.checks?.filter((c) => !c.ok)) || [];
    spent += s.cost;
    if (s.status !== "done") say(face, s.status === "stopped" ? "Stopped. Nothing of it was written." : s.error, "error");
    else if (s.answer) say(face, s.answer.replace(/ Restart the server \(\/restart\) so it uses it\.$/, ""));
    for (const d of (!s.applied && s.diffs) || []) face.tell({ kind: "diff", file: d.path, added: d.added, removed: d.removed, created: d.created, lines: d.lines });
    if (broken.length) say(face, broken.flatMap((c) => c.problems.slice(0, 8).map((p) => `${p.file}${p.line ? `:${p.line}` : ""} ${p.text}`)).join("\n") || "The checks fail.", "error");
    // One that keeps falling may be up for a moment, with the code of before.
    if (s.applied && s.stale && !broken.length) await doing(face, "Restarting the server, so that it uses it", () => power(root, "restart")).catch((e) => say(face, e.message, "error"));
    if (s.applied && !broken.length && await up(root)) { say(face, `It cost ${money(spent)}. When you have tried it, commit it: it is only written.`, "dim"); return 0; }

    // What a yes does now, and what else there is.
    let yes = "", does: null | (() => Next | null | Promise<Next | null>) = null;
    const { where, action } = s.remedy ?? { where: "", action: "none" }, back = action === "previous_release" ? await previousRelease(root) : null;
    if (s.status === "done" && s.changes?.length) { yes = "Write it, and start the server"; does = () => approved(s); }
    else if (correcting(s)) { yes = "Correct what the checks say"; does = () => correcting(s); }
    else if (back) { yes = back.label; does = async () => { await back.run(() => {}); return null; }; }
    else if (action === "restart" || (s.applied && !broken.length)) { yes = "Start it again"; does = async () => { await power(root, (await serverStatus(root)) === "online" ? "restart" : "start"); return null; }; }
    else if (where && appNames(root).includes(where) && !(await about(root)).locked) { yes = `Propose the change in ${where}`; does = () => ({ task: "repair", app: where, text: "", more: { given: { report: `${given.report}\n\nWhat was found then:\n${s.answer}` }, title: `Put it right in ${where}` } }); }
    let undoable = s.applied && s.app ? lastUndo(root, s.app) : null;
    for (;;) {
      const leave = { key: "q", label: "Leave it here" };
      const a = await face.ask({ options: [...(does ? [{ key: "y", label: yes }] : []), ...(undoable ? [{ key: "u", label: "Undo what it wrote" }] : []), leave], write: "Ask it something, or say how to do it another way" });
      if ("said" in a) { say(face, a.said, "mine"); next = s.app ? reply(s, a.said) : { task: "explain", app: "", text: a.said, more: { after: s.id, given } }; break; }
      if (a.key === "u" && undoable) { undo(root, s.app); undoable = null; say(face, "It is as it was.", "good"); continue; }
      if (a.key !== "y" || !does) return (await up(root)) ? 0 : 1;
      const at = Date.now();
      try {
        face.tell({ kind: "step", text: yes, state: "run", at });
        const on = await does();
        if (on) { next = on; break; }
        const good = await up(root);
        face.tell({ kind: "step", text: yes, note: good ? "it answers" : "it doesn't answer yet", state: good ? "ok" : "fail" });
        if (good) return 0;
      } catch (e: any) { face.tell({ kind: "step", text: yes, state: "fail" }); say(face, e.message, "error"); }
    }
  }
}
