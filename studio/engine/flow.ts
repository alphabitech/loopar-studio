/**
 * What comes after a piece of work: the next one, for whoever shows them (the
 * terminal, the window) to start. Nothing here writes nor asks.
 */
import { FRAMEWORK } from "./files.ts";
import type { Session, Task } from "./session.ts";

/** Corrections of its own change before it is left to you. */
export const MAX_ATTEMPTS = 3;

export interface Next { task: Task; app: string; text: string; more: Partial<Session> }

const next = (task: Task, app: string, text = "", more: Partial<Session> = {}): Next => ({ task, app, text, more });
const failed = (s: Session) => (s.checks || []).filter((c) => !c.ok);

/** It is done and something waits for you. */
export const waits = (s: Session | null) => !!s && s.status === "done" && (!!s.changes?.length || !!s.plan || !!s.limit || !!s.given?.to || !!s.findings?.some((f) => f.fix) || (s.applied && !!failed(s).length));

/** You say yes to what it proposes. */
export function approved(s: Session | null): Next | null {
  if (s?.plan) return next("build", s.app, "", { after: s.id });
  if (s?.limit) return lift(s);
  if (s?.task === "update" && s.given?.to) return next("update-now", "", "", { given: s.given });
  return s?.changes?.length ? next("apply", s.app, "", { after: s.id }) : null;
}

/** The app stops at something of the framework: that first, and then back to it. */
const lift = (s: Session) => {
  const { what, wanted } = s.limit!;
  const ask = s.given?.ask || s.text;
  return next("change", FRAMEWORK, `While working on the app ${s.app}, this was asked: "${ask}"

It can't be done well because of the framework: ${what}
What the framework should do: ${wanted}

See first that it is so: if the framework already has a way, say which, and change nothing. If it hasn't, make the smallest change that gives it to any app, without naming ${s.app} or anything of it, with its test. The app itself is changed afterwards, not by you.`, { title: `In Loopar, so that ${s.app} can go on: ${what}`, back: { app: s.app, id: s.id, ask } });
};

export function fixing(s: Session, picked: Iterable<number>): Next | null {
  const on = new Set(picked);
  const list = (s.findings || []).filter((f, i) => f.fix && on.has(i));
  return list.length ? next("change", s.app, `Fix ${list.length > 1 ? "these" : "this"}, and nothing else:\n${list.map((f) => `- ${f.title} (${f.file}${f.line ? `:${f.line}` : ""}): ${f.why}`).join("\n")}`, { after: s.id, title: `Fix: ${list.map((f) => f.title).join(" · ")}` }) : null;
}

/** The checks fail after its change: it corrects it. */
export const correcting = (s: Session | null): Next | null => (s?.applied && failed(s).length && s.attempt + 1 < MAX_ATTEMPTS
  ? next("change", s.app, `After your change these checks fail. Correct it:\n${failed(s).map((c) => `${c.name}: ${c.note}\n${c.problems.slice(0, 20).map((x) => `  ${x.file}:${x.line} ${x.text}`).join("\n")}${c.output ? `\n${c.output.slice(-1500)}` : ""}`).join("\n")}`, { after: s.id, attempt: s.attempt + 1, title: "Correct what the checks say" })
  : null);

/** What goes on by itself: the code of what was just made, or the app that waited for the framework. */
export const onward = (s: Session): Next | null => (s.status === "done" && s.given?.goOn
  ? next("change", s.given.app || s.app, s.given.goOn, { after: s.given.after || s.id, title: s.given.title || `Now its code: ${s.given.ask}`, given: { ask: s.given.ask } })
  : null);

/** Words written with a session open: about it, or changing the plan that waits. */
export const reply = (s: Session, text: string): Next => (s.task === "new" || s.plan
  ? next("new", s.plan?.into || "", text, { after: s.id, ...(s.plan?.into ? { title: text } : {}) })
  : next("change", s.app, text, { after: s.id }));
