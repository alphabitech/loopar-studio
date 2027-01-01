/**
 * What a proposal gives when it is tried in a closed copy (apart.ts), before
 * the user sees it: its types, its layers, and the tests that name what
 * changes, with those it brings. Only what fails because of it counts.
 */
import fs from "node:fs";
import path from "node:path";
import { kindOf } from "../lib/kinds.ts";
import { scrubText } from "../lib/redact.ts";
import { apart, noApart, type Apart } from "./apart.ts";
import { FRAMEWORK, partsOf, STUDIO, whole, type Change } from "./files.ts";
import { failedTests } from "./itself.ts";
import { call, run } from "./loopar.ts";
import { onlyNew } from "./only-new.ts";
import type { Check, Tried } from "./session.ts";
import type { CheckResult } from "../loopar/contract.ts";

/** Test files each time: the ones that say most of what changes. */
const MOST = 8;
const PATIENCE = 4 * 60_000;

/** The tests that name what changes, the ones that are part of it first. `read`: as each file is in the copy. */
export function testsOf(files: string[], changes: Change[], read: (file: string) => string) {
  const names = changes.filter((c) => !/(^|\/)test\//.test(c.path)).flatMap((c) => {
    const base = path.basename(c.path).replace(/(\.def)?\.\w+$/, ""), entity = /entities\/[^/]+\/[^/]+$/.test(c.path) ? /\bname:\s*["'`]([^"'`]+)/.exec(read(`${path.posix.dirname(c.path)}/${base}.def.ts`))?.[1] : "";
    return [...(base === "index" ? [] : [new RegExp(`[/"'\`]${base.replace(/[^\w-]/g, "\\$&")}(\\.def)?(\\.\\w+)?["'\`]`)]), ...(entity ? [new RegExp(`["'\`]${entity.replace(/[^\w ]/g, "\\$&")}["'\`]`)] : [])];
  });
  const score = (f: string) => { if (changes.some((c) => c.path === f)) return 1000; const text = read(f); return names.filter((n) => n.test(text)).length; };
  return files.map((f) => ({ f, n: score(f) })).filter((x) => x.n).sort((a, b) => b.n - a.n || a.f.localeCompare(b.f)).slice(0, MOST).map((x) => x.f);
}

/** What those that fail said: in each of their files, every error with the code it comes from; without what a server writes as it starts. */
export function whyOf(out: string, names: string[]) {
  const files: string[][] = [[]];
  for (const l of out.replace(/\x1b\[[0-9;]*m/g, "").split("\n")) if (/^(── .+ ──|\S+\.test\.tsx?:)$/.test(l.trim())) files.push([l]); else files.at(-1)!.push(l);
  const said = files.filter((lines) => names.some((n) => lines.some((l) => l.includes(`(fail) ${n}`)))).map((lines) => {
    const keep = new Set<number>([0]);
    for (const [i, l] of lines.entries()) {
      if (names.some((n) => l.includes(`(fail) ${n}`))) keep.add(i);
      if (!/^\s*(\w*Error|error)\b[^\n]*:/.test(l)) continue;
      for (let k = i - 1; k > i - 9 && /^\s*(\d+ \||\^)/.test(lines[k] ?? ""); k--) keep.add(k);
      for (let k = i; k < i + 25 && lines[k] !== undefined && !/^\s*\((pass|fail|skip|todo)\) |^\d+ \|/.test(lines[k]!); k++) if (lines[k]!.trim()) keep.add(k);
    }
    return lines.filter((_, i) => keep.has(i)).join("\n");
  });
  return (said.join("\n\n") || out.slice(-3000)).slice(0, 6000);
}

export class Trial {
  private copy: Apart | null = null;
  private before: Check[] = [];
  private put: Change[] = [];
  private root: string;
  private app: string;
  private signal: AbortSignal;
  constructor(root: string, app: string, signal: AbortSignal) { this.root = root; this.app = app; this.signal = signal; }

  done() { this.copy?.done(); this.copy = null; }

  private async check(what: "types" | "layers", part: string): Promise<CheckResult> {
    const { dir, within } = this.copy!;
    if (part !== STUDIO) return (await call(dir, "check", { app: part, what }, { within, signal: this.signal, timeoutMs: PATIENCE }))!;
    if (what === "layers") return { name: what, ok: true, note: "", problems: [] };
    const { code, out } = await run(within.bun, ["run", "check"], { cwd: dir, within, signal: this.signal, timeoutMs: PATIENCE });
    return { name: what, ok: !code, note: code ? "it doesn't pass" : "", problems: [], ...(code ? { output: out.trim().slice(-3000) } : {}) };
  }

  private async checks(parts: string[]): Promise<Check[]> {
    const all: Check[] = [];
    for (const what of ["types", "layers"] as const) {
      const each: CheckResult[] = [];
      for (const p of parts) each.push(await this.check(what, p));
      const bad = each.filter((c) => !c.ok), problems = each.flatMap((c) => c.problems), output = bad.map((c) => c.output).filter(Boolean).join("\n");
      all.push({ name: what, ok: !bad.length, note: bad.map((c) => c.note).join("; "), problems, ...(output ? { output } : {}) });
    }
    return all;
  }

  /** Those that fail, by their name, and all it said. */
  private async tests(files: string[], again = false): Promise<{ failed: string[]; said: string }> {
    const { dir, within } = this.copy!, own = fs.existsSync(path.join(dir, "bin/test.ts")) && this.app !== STUDIO;
    const { code, out } = await run(within.bun, own ? ["bin/test.ts", ...files] : ["test", "--timeout", "120000", ...files.map((f) => `./${f}`)], { cwd: dir, within, signal: this.signal, timeoutMs: PATIENCE });
    if (!code) return { failed: [], said: "" };
    const names = failedTests(out).map((p) => p.text);
    // A file that didn't start says nothing of the change: in a new copy, the first ones make at once what they share.
    if (!names.length && !again) return this.tests(files, true);
    return { failed: names.length ? [...new Set(names)] : ["they could not run"], said: scrubText(out.replaceAll(`${dir}/`, "")) };
  }

  /** A copy of the project as it is, to try something that is said of it. Without one, nothing is tried. */
  async asItIs() { if (!this.copy && !noApart(this.root)) try { this.copy = await apart(this.root, [], this.signal); } catch { this.signal.throwIfAborted(); } }

  /** There is a copy, with what is proposed in it. */
  get open() { return !!this.copy; }

  /** What is proposed changed: the copy too. */
  now(changes: Change[]) { this.write(changes.filter((c) => kindOf(c.path) === "code")); }

  /** One more file of tests, only for this. */
  async case(test: string) {
    const dir = whole(this.app) ? "test" : `apps/${this.app}/test`, file = `${dir}/zz-review.test.ts`;
    this.copy!.put(file, test);
    try {
      const { failed, said } = await this.tests([file]);
      return { ok: !failed.length, said: failed.length ? whyOf(said, failed).replaceAll("zz-review.test.ts", "your case") : "" };
    } catch (e: any) { this.signal.throwIfAborted(); return { ok: false, said: String(e?.message || e).slice(0, 400) }; }
    finally { this.copy?.put(file, null); }
  }

  private write(changes: Change[]) {
    for (const c of this.put) this.copy!.put(c.path, c.before);
    this.put = changes;
    for (const c of changes) this.copy!.put(c.path, c.after);
  }

  /** `say`: what it is doing. */
  async of(all: Change[], say: (label: string) => void): Promise<Tried | null> {
    const changes = all.filter((c) => kindOf(c.path) === "code"), parts = partsOf(this.root, changes.map((c) => c.path));
    if (!changes.length || !parts.length) return null;
    const no = noApart(this.root);
    if (no) return { checks: [], files: [], why: no };
    const from = Date.now();
    try {
      if (!this.copy) {
        say("Making a closed copy, to try it");
        this.copy = await apart(this.root, [], this.signal);
      }
      if (!this.before.length) { this.write([]); this.before = await this.checks(parts); }
      this.write(changes);
      say("Its types and layers, in the copy");
      const checks = onlyNew(await this.checks(parts), this.before);
      const { dir } = this.copy, read = (f: string) => { try { return fs.readFileSync(path.join(dir, f), "utf8"); } catch { return ""; } };
      const there = parts.flatMap((p) => fs.globSync(p === FRAMEWORK || p === STUDIO ? "test/**/*.test.{ts,tsx}" : `apps/${p}/test/**/*.test.{ts,tsx}`, { cwd: dir }));
      // With its types wrong, they would tell the same again.
      const files = checks.every((c) => c.ok) ? testsOf(there, changes, read) : [];
      if (files.length) {
        say(`${files.length} test file${files.length > 1 ? "s" : ""}, in the copy`);
        let { failed, said } = await this.tests(files);
        if (failed.length) {
          // They may fail without it too: in a closed copy, or already from before.
          this.write([]);
          const was = files.filter((f) => read(f)), old = was.length ? (await this.tests(was)).failed : [];
          this.write(changes);
          failed = failed.filter((f) => !old.includes(f));
        }
        checks.push({ name: "tests", ok: !failed.length, note: failed.length ? `${failed.length} fail` : "", problems: failed.map((text) => ({ file: "", line: 0, text })), ...(failed.length ? { output: whyOf(said, failed) } : {}) });
      }
      return { checks, files, ms: Date.now() - from };
    } catch (e: any) {
      this.signal.throwIfAborted();
      this.done();
      return { checks: [], files: [], why: String(e?.message || e).split("\n")[0]!.slice(0, 300) };
    }
  }
}

/** What it is told, to correct it. */
export const wrongIn = (t: Tried) => t.checks.filter((c) => !c.ok).map((c) => `${{ types: "Types", layers: "Layers", tests: "Tests", page: "The page" }[c.name]}: ${c.note}\n${c.problems.slice(0, 20).map((p) => `  ${p.file ? `${p.file}:${p.line} ` : ""}${p.text}`).join("\n")}${c.output ? `\n${c.output.slice(0, 5000)}` : ""}`).join("\n");
