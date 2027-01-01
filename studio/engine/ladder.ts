/**
 * Which model goes on with a conversation. It starts with the usual one and,
 * when that one doesn't get it right, a stronger one of the same account
 * goes on: no model says how good it is, so their order is written in
 * settings.ts. That it isn't right is told by the checks, or by the user. Who
 * reviews isn't one of them: that it objects says that there is a doubt, not
 * that the one that works can't. While Review is on, nobody goes on by itself.
 */
import { chosen, everyModel, readConfig, TRIES, usual, type StudioConfig } from "./settings.ts";
import type { Session } from "./session.ts";

/** Times one may be wrong about the same thing before another goes on. */
export const triesOf = (config = readConfig()) => Math.min(5, Math.max(1, config.tries || TRIES));
/** How strong it may be to go on without being asked, while nobody chose: the ones above cost too much for that. */
export const BY_ITSELF = 4;

export const labelOf = (id: string, config = readConfig()) => everyModel(config)[id]?.label ?? "";

/** The next one above it, of those its key opens. "": there is none, or nobody knows. */
export function above(id: string, config = readConfig()) {
  const all = everyModel(config), from = all[id];
  if (!from?.power || !config.keys[from.key]) return "";
  return Object.entries(all).filter(([, p]) => p.key === from.key && (p.power ?? 0) > from.power!).sort(([, a], [, b]) => a.power! - b.power!)[0]?.[0] ?? "";
}

/** The same, if it may go on by itself. */
function next(id: string, config: StudioConfig) {
  const all = everyModel(config), to = above(id, config), top = all[config.upTo ?? ""];
  if (!to || config.upTo === "none") return "";
  return all[to]!.power! <= (top?.key === all[to]!.key ? top.power ?? 0 : BY_ITSELF) ? to : "";
}

/** The one that worked in `s`; without a key any more, the usual one. */
export const usedIn = (s: Pick<Session, "app" | "use">, config = readConfig()) => (s.use && chosen(config, s.app, s.use)?.id) || usual(config, s.app);

const wrote = (s: Session) => s.applied && (s.task === "apply" || s.task === "build");
/** What it wrote doesn't pass the checks, or doesn't look well. */
export const isBad = (s: Session) => wrote(s) && (!!s.doubt || !!s.checks?.some((c) => !c.ok));

/** How many times in a row the last model was wrong, in a conversation: the first one first. */
export function misses(turns: Session[], config = readConfig()) {
  const id = turns.length ? usedIn(turns.at(-1)!, config) : "";
  let n = 0, counted = false;
  for (const s of turns.slice(turns.findLastIndex((t) => usedIn(t, config) !== id) + 1)) {
    if (wrote(s)) { counted = isBad(s); if (counted) n++; }
    // The checks said it already, and the user says it too: it is once.
    else if (s.wrong) { if (!counted) n++; counted = false; }
    // Something else was asked for after one that was right.
    else if (s.diffs?.length && !s.attempt && !counted) n = 0;
  }
  return n;
}

/** The stronger one that has to go on now, or "": with Review on, that is for the user to say. */
export function climb(turns: Session[], config = readConfig()) {
  const last = turns.at(-1);
  return last && !last.review && misses(turns, config) >= triesOf(config) ? next(usedIn(last, config), config) : "";
}

/** For what comes after `turns`: the one that was working or, correcting what it did, the one above. "": the usual one. */
export function inherited(turns: Session[], app: string, correcting: boolean, config = readConfig()) {
  return (correcting && climb(turns, config)) || (chosen(config, app, turns.at(-1)?.use) ? turns.at(-1)?.use ?? "" : "");
}

/** It isn't right and nothing goes on by itself: the stronger one you may ask for, or "". */
export function mayAsk(turns: Session[], corrects: boolean, config = readConfig()) {
  const s = turns.at(-1);
  if (!s || s.status === "running" || s.next || s.discarded) return "";
  const stopped = !!s.review && misses(turns, config) >= triesOf(config);
  return stopped || (isBad(s) && !corrects) || (s.wrong && !s.diffs?.length) ? above(usedIn(s, config), config) : "";
}
