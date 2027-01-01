/**
 * What comes after a piece of work: the next one, for whoever shows them (the
 * terminal, the window) to start. Nothing here writes nor asks.
 */
import { toldCommand } from "./command.ts";
import { labelOf, triesOf } from "./ladder.ts";
import { readConfig } from "./settings.ts";
import type { Session, Task } from "./session.ts";

export interface Next { task: Task; app: string; text: string; more: Partial<Session> }

const next = (task: Task, app: string, text = "", more: Partial<Session> = {}): Next => ({ task, app, text, more });
/** With one, as many as it may try and once more for who comes after; with a stronger one, again. */
const more = (s: Session) => s.attempt < triesOf() * (s.use ? 3 : 1);
const failed = (s: Session) => (s.checks || []).filter((c) => !c.ok);

/** It is done and something waits for you. */
export const waits = (s: Session | null) => !!s && s.status === "done" && !s.discarded && (!!s.changes?.length || !!s.plan || s.command?.state === "waiting" || !!s.given?.to || !!s.findings?.some((f) => f.fix) || (s.applied && !!failed(s).length));

/** You say yes to what it proposes. */
export function approved(s: Session | null): Next | null {
  if (s?.discarded) return null;
  if (s?.plan) return next("build", s.app, "", { after: s.id });
  if (s?.task === "update" && s.given?.to) return next("update-now", "", "", { given: s.given });
  return s?.changes?.length ? next("apply", s.app, "", { after: s.id }) : null;
}

/** The command that was run, with what it said: it goes on with that. */
export const ranCommand = (s: Session): Next | null => (s.command?.state === "done" && !s.next
  ? next(s.app ? "change" : "talk", s.app, `The user ran the command you asked for. ${toldCommand(s.command)}\n\nGo on with what was asked: say what it means, and what comes next.`, { after: s.id, title: s.command.stopped ? "It was stopped" : s.command.code ? `It ended with ${s.command.code}` : "With what it said", given: { ran: true } })
  : null);

export function fixing(s: Session, picked: Iterable<number>): Next | null {
  const on = new Set(picked);
  const list = (s.findings || []).filter((f, i) => f.fix && on.has(i));
  return list.length ? next("change", s.app, `Fix ${list.length > 1 ? "these" : "this"}, and nothing else:\n${list.map((f) => `- ${f.title} (${f.file}${f.line ? `:${f.line}` : ""}): ${f.why}`).join("\n")}`, { after: s.id, title: `Fix: ${list.map((f) => f.title).join(" · ")}` }) : null;
}

/** The checks fail after its change, or the page doesn't look well: it corrects it. */
export const correcting = (s: Session | null, anyway = false): Next | null => (s?.applied && failed(s).length && (more(s) || anyway)
  ? next("change", s.app, `After your change these checks fail. Correct it:\n${failed(s).map((c) => `${c.name}: ${c.note}\n${c.problems.slice(0, 20).map((x) => `  ${x.file}:${x.line} ${x.text}`).join("\n")}${c.output ? `\n${c.output.slice(-1500)}` : ""}`).join("\n")}`, { after: s.id, attempt: s.attempt + 1, title: "Correct what the checks say" })
  : s?.applied && s.doubt && (more(s) || anyway) ? next("change", s.app, `After your change, ${s.see || "the page"} doesn't look well: ${s.doubt}\nCorrect it, or say why it is right as it is.`, { after: s.id, attempt: s.attempt + 1, title: "Correct how it looks" })
  : null);

/** What was asked, again, with a stronger model. */
export const stronger = (s: Session, use: string): Next => {
  // Nobody reviews what it makes itself.
  const fix = correcting(s, true), more = { use, given: { climbed: true }, ...(readConfig().reviewer === use ? { review: false } : {}) };
  return fix ? { ...fix, more: { ...fix.more, ...more } } : next(s.task, s.app, s.text, { after: s.id, title: `Try it again with ${labelOf(use)}`, look: s.look, picture: s.picture, ...more });
};

/** What goes on by itself: a stronger model, the code of what was just made, or what was asked for an app with none in front. */
export const onward = (s: Session): Next | null => (s.status === "done" && s.given?.climb ? stronger(s, s.given.climb) : s.status === "done" && s.given?.goOn
  ? next("change", s.given.app || s.app, s.given.goOn, { after: s.given.after || s.id, title: s.given.title || `Now its code: ${s.given.ask}`, given: { ask: s.given.ask } })
  : null);

/** Words written with a session open: about it, or changing the plan that waits. One of no app is of the whole Loopar. */
export const reply = (s: Session, text: string): Next => (s.task === "new" || s.plan
  ? next("new", s.plan?.into || "", text, { after: s.id, ...(s.plan?.into ? { title: text } : {}) })
  : next(s.app ? "change" : "talk", s.app, text, { after: s.id }));
