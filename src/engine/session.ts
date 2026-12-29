/**
 * One piece of work of Studio. It runs in its own process (run.ts),
 * apart from the terminal and from the server, and tells how it goes in a
 * file: the terminal reads it, now or after being closed and opened again.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import type { CheckResult, PlanView } from "../loopar/contract.ts";
import { studioDir, MACHINE, type Change, type FileDiff } from "./files.ts";
import { cleanEnv, self } from "./loopar.ts";

const dirOf = (root: string) => path.join(studioDir(root), "sessions");
const KEEP = 30;

export type Task = "analyze" | "repair" | "change" | "apply" | "new" | "build" | "install" | "update" | "update-now";
export interface Step { label: string; state: "run" | "ok" | "warn" | "fail"; note?: string; at: number; ms?: number }
export interface Finding { title: string; why: string; file: string; line: number; level: "high" | "medium" | "low"; fix: boolean }

export interface Session {
  id: string;
  app: string;
  task: Task;
  /** What was typed or asked for. */
  text: string;
  /** What is shown of it, when it wasn't typed. */
  title: string;
  status: "running" | "done" | "failed" | "stopped";
  pid: number | null;
  startedAt: number;
  endedAt: number | null;
  steps: Step[];
  /** What it says: an answer, or what happened. */
  answer: string;
  error: string;
  findings: Finding[] | null;
  /** Proposed, and not written until it is approved. */
  changes: Change[] | null;
  diffs: FileDiff[] | null;
  summary: string;
  /**
   * What would be made by Loopar, and the site it is made in: a new app or,
   * with `into`, what that app lacks for `ask`, whose code comes after.
   */
  plan: { site: string; plan: unknown; view: PlanView; into?: string; ask?: string } | null;
  /** What was made, or what is coming (the commits of an update). */
  list: string[] | null;
  /** What it needs to start (install: where, its port…). */
  given: Record<string, any> | null;
  checks: CheckResult[] | null;
  applied: boolean;
  /** The server was down and it was started. */
  started: boolean;
  /** Corrections of its own change, counted. */
  attempt: number;
  /** What came before in the same conversation. */
  after: string | null;
  model: string;
  cost: number;
}

const fileOf = (root: string, id: string) => path.join(dirOf(root), `${id}.json`);

export function save(root: string, s: Session) {
  fs.mkdirSync(dirOf(root), { recursive: true, mode: 0o700 });
  const tmp = `${fileOf(root, s.id)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 });
  fs.renameSync(tmp, fileOf(root, s.id));
}

const alive = (pid: number | null) => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch (e: any) { return e.code === "EPERM"; } };

export function read(root: string, id: string): Session | null {
  let s: Session;
  try { s = JSON.parse(fs.readFileSync(fileOf(root, id), "utf8")); } catch { return null; }
  // Its process died without a word (a crash, the machine off).
  if (s.status === "running" && !alive(s.pid) && Date.now() - s.startedAt > 5000) {
    s = { ...s, status: "failed", endedAt: Date.now(), error: s.error || "It stopped unexpectedly. Nothing was left half written: ask for it again." };
    save(root, s);
  }
  return s;
}

/** Newest first. */
export function list(root: string, limit = KEEP): Session[] {
  let names: string[] = [];
  try { names = fs.readdirSync(dirOf(root)).filter((f) => f.endsWith(".json")); } catch { return []; }
  return names.sort().reverse().slice(0, limit).map((n) => read(root, n.slice(0, -5))).filter(Boolean) as Session[];
}

export function create(root: string, data: Pick<Session, "app" | "task" | "text"> & Partial<Session>): Session {
  const id = `${Date.now().toString(36).padStart(9, "0")}-${Math.random().toString(36).slice(2, 6)}`;
  const s: Session = {
    status: "running", pid: null, startedAt: Date.now(), endedAt: null, steps: [], answer: "", error: "", findings: null,
    changes: null, diffs: null, summary: "", plan: null, list: null, given: null, checks: null, applied: false, started: false, attempt: 0, after: null, model: "", title: "", cost: 0,
    ...data, id,
  };
  save(root, s);
  try { for (const old of fs.readdirSync(dirOf(root)).filter((f) => f.endsWith(".json")).sort().reverse().slice(KEEP)) fs.unlinkSync(path.join(dirOf(root), old)); } catch { /* next time */ }
  return s;
}

/** Start its process: it goes on whatever happens to who asked. */
export function launch(root: string, s: Session) {
  const [command, args] = self(["__work", root, s.id]);
  const child = spawn(command, args, { cwd: root === MACHINE ? undefined : root, env: cleanEnv(), detached: true, stdio: "ignore" });
  child.unref();
  s.pid = child.pid ?? null;
  save(root, s);
  return s;
}

/** Stop it, with everything it started. What was already written stays. */
export function stop(root: string, id: string) {
  const s = read(root, id);
  if (s?.status !== "running" || !s.pid) return s;
  try { process.kill(-s.pid, "SIGTERM"); } catch { try { process.kill(s.pid, "SIGTERM"); } catch { /* gone */ } }
  const next: Session = { ...s, status: "stopped", endedAt: Date.now(), steps: s.steps.map((x) => (x.state === "run" ? { ...x, state: "warn", note: "stopped" } : x)) };
  save(root, next);
  return next;
}
