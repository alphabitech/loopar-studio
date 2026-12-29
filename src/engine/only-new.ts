import type { CheckResult } from "../loopar/contract.ts";

/** What fails now and didn't before: what was there already isn't of this change. */
export function onlyNew(now: CheckResult[], before: CheckResult[]): CheckResult[] {
  return now.map((c) => {
    const was = before.find((b) => b.name === c.name);
    if (c.ok || !was || was.ok) return c;
    // By its text: the lines move with the change.
    const old = was.problems.map((p) => `${p.file} ${p.text}`);
    const fresh = c.problems.filter((p) => { const i = old.indexOf(`${p.file} ${p.text}`); if (i < 0) return true; old.splice(i, 1); return false; });
    if (fresh.length || (!c.problems.length && c.output !== was.output)) return { ...c, problems: fresh, note: c.problems.length ? `${fresh.length} new` : c.note };
    return { ...c, ok: true, problems: [], output: undefined, note: `${c.problems.length || "it failed"} from before` };
  });
}
