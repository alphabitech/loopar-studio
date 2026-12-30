/** What a piece of work did, in a line: the files it read, and the rest in short. Nothing, when it only answered. */
import type { Did, Step } from "../engine/session.ts";

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const base = (f: string) => f.split("/").filter(Boolean).at(-1) ?? f;
const each = (steps: Step[]) => [...new Set(steps.map((s) => s.did!.of ?? "").filter(Boolean))];
const names = (all: string[], many: string) => (all.length > 2 ? plural(all.length, many) : all.map(base).join(" and "));

/** By what it did, in the order it is told. What it wrote is seen by itself. */
const SAID: [string, (steps: Step[]) => string][] = [
  ["read", (s) => `read ${names(each(s), "file")}`],
  ["guide", () => "read the guide"],
  ["search", (s) => { const all = each(s); return all.length === 1 ? `looked for "${all[0]}"` : `looked for ${all.length} things`; }],
  ["compare", (s) => { const all = each(s); return all.length === 1 ? `saw what changed in ${base(all[0]!)}` : "saw what changed"; }],
  ["see", (s) => { const all = each(s); return all.length > 2 ? `looked at ${plural(all.length, "page")}` : `looked at ${all.join(" and ")}`; }],
  ["check", () => "ran the checks"],
];

/** Those that are told: from before each said what it was, all but that it thought. */
export const toldOf = (steps: Step[]) => steps.filter((s) => (s.did ? s.did.kind !== "think" : !/^(Thinking about it|Reviewing the code)$/.test(s.label)));

/** In pieces, each with its kind; "" of what isn't known. */
export function partsOf(steps: Step[]): { kind: Did["kind"] | ""; text: string }[] {
  const all = toldOf(steps);
  const known = SAID.flatMap(([kind, say]) => { const of = all.filter((s) => s.did?.kind === kind); return of.length ? [{ kind: kind as Did["kind"], text: say(of) }] : []; });
  const rest = all.filter((s) => !s.did);
  // What wasn't said how to tell goes in the list, and here only when there is nothing else.
  return known.length || !rest[0] ? known : [{ kind: "", text: `${rest[0].label}${rest.length > 1 ? ` and ${rest.length - 1} more` : ""}` }];
}
export const failedOf = (steps: Step[]) => toldOf(steps).filter((s) => s.state === "fail").length;

export function activityOf(steps: Step[]) {
  const text = partsOf(steps).map((p) => p.text).join(", "), failed = failedOf(steps);
  return text && `${text[0]!.toUpperCase()}${text.slice(1)}${failed ? `, ${failed} failed` : ""}`;
}
