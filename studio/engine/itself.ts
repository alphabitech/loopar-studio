/**
 * Studio worked on from Studio: its own folder, where it is made from. It has
 * no server, no sites and no apps, and its checks are its own. The one that is
 * used is a copy (~/.loopar/plugins/studio): what is changed here is used once
 * it is built, so a change that breaks it doesn't leave you without it.
 */
import fs from "node:fs";
import path from "node:path";
import { scrubText } from "../lib/redact.ts";
import type { About, CheckResult, Problem } from "../loopar/contract.ts";
import { filesIn } from "./browse.ts";
import { hashOf, STUDIO, studioDir } from "./files.ts";
import { run, runtime } from "./loopar.ts";

const at = (line: string): Problem | null => { const m = /^((?:[\w.@-]+\/)*[\w.@-]+\.tsx?):(\d+):\d+:? (?:-? ?)(?:error:? )?(.+)$/.exec(line.trim()); return m ? { file: m[1]!, line: Number(m[2]), text: m[3]!.slice(0, 400) } : null; };

/** Those that fail, each in its file: `test/x.test.ts:` comes before its own. */
export function failedTests(out: string): Problem[] {
  let file = "";
  return out.split("\n").flatMap((l) => {
    const f = /^(test\/[\w./-]+\.test\.ts):\s*$/.exec(l.trim())?.[1];
    if (f) file = f;
    const name = /^\(fail\) (.+?)(?: \[[\d.]+m?s\])?$/.exec(l.trim())?.[1];
    return name ? [{ file, line: 0, text: name }] : [];
  });
}

/** All that its tests depend on, as it is now. */
const stateOf = (root: string) => hashOf([...filesIn(root, STUDIO), "package.json", "bun.lock", "tsconfig.json"].map((f) => { try { return `${f}\n${fs.readFileSync(path.join(root, f), "utf8")}`; } catch { return f; } }).join("\n"));
const lastFile = (root: string) => path.join(studioDir(root), "tests.json");

export async function checkItself(root: string, what: CheckResult["name"], signal?: AbortSignal): Promise<CheckResult> {
  if (what === "layers") return { name: what, ok: true, note: "", problems: [] };
  const state = what === "tests" ? stateOf(root) : "";
  // They take a while: what was just seen of the same code isn't done again.
  if (state) try { const was = JSON.parse(fs.readFileSync(lastFile(root), "utf8")); if (was.state === state) return was.result; } catch { /* never */ }
  const { code, out } = await run(runtime(root), ["run", what === "tests" ? "test" : "check"], { cwd: root, signal, timeoutMs: 10 * 60_000 });
  const plain = out.replace(/\x1b\[[0-9;]*m/g, ""), problems = !code ? [] : what === "tests" ? failedTests(plain) : plain.split("\n").map(at).filter((p) => p !== null);
  const note = !code ? "" : problems.length ? `${problems.length} ${what === "tests" ? "fail" : `error${problems.length > 1 ? "s" : ""}`}` : "it failed";
  const result: CheckResult = { name: what, ok: !code, note, problems, ...(code ? { output: scrubText(plain.trim().slice(-4000)) } : {}) };
  if (state) { fs.mkdirSync(studioDir(root), { recursive: true, mode: 0o700 }); fs.writeFileSync(lastFile(root), JSON.stringify({ state, result }), { mode: 0o600 }); }
  return result;
}

export function aboutItself(root: string): About {
  let version = "?";
  try { version = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version; } catch { /* being written */ }
  return { contract: 1, version, mode: "development", locked: false, port: 0, edge: null, sites: [] };
}
