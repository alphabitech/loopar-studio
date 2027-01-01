/**
 * One piece of work of Studio. It runs in its own process (run.ts),
 * apart from the terminal and from the server, and tells how it goes in a
 * file: the terminal reads it, now or after being closed and opened again.
 */
import type { Attached } from "./attached.ts";
import type { Command } from "./command.ts";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import type { CheckResult, PlanView } from "../loopar/contract.ts";
import { studioDir, MACHINE, type Change, type FileDiff } from "./files.ts";
import { drop, prune } from "./kept.ts";
import { cleanEnv, self } from "./loopar.ts";

const dirOf = (root: string) => path.join(studioDir(root), "sessions");
/** What is remembered of each Loopar. */
const KEEP = 300;

export type Task = "analyze" | "explain" | "repair" | "change" | "talk" | "apply" | "new" | "build" | "install" | "update" | "update-now";
/** What a step was, for it to be told once it is done: `think` is nothing to be told. `of`: the files, the words, the page. */
export interface Did { kind: "think" | "read" | "guide" | "search" | "compare" | "see" | "edit" | "check"; of?: string }
export interface Step { label: string; state: "run" | "ok" | "warn" | "fail"; note?: string; at: number; ms?: number; did?: Did }
/** A page it looked at, with its picture (site.ts). */
export interface Looked { at: string; shot: string; wrong: number; phone: boolean; /** As it was, before writing. */ before?: boolean; /** Of the desk: it has records, and it is only for the user. */ desk?: boolean; /** The model saw it too. */ sent?: boolean }
/** What was checked: what Loopar checks, and the page where the change shows. */
export type Check = Omit<CheckResult, "name"> & { name: CheckResult["name"] | "page" };
/** What a proposal gave in a closed copy (tried.ts). `why`: it couldn't be tried. */
export interface Tried { checks: Check[]; files: string[]; ms?: number; why?: string }
/** What who reviews finds. `proof`: its test. */
export interface Objection { title: string; why: string; file: string; line: number; proof?: string }
/** `objections`: of a change, notes for the user; of an answer, what was put right in it. `fixed`: what it proved and corrected itself. `error`: it couldn't. */
export interface Review { by: string; said: string; objections: Objection[]; fixed?: Objection[]; error?: string }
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
  /** What was open in front of who asked, and what of it was selected (`from` 0: nothing). */
  look: { file: string; from: number; to: number; text: string; unsaved: boolean; /** Why the editor didn't save it. */ errors?: string } | null;
  /** The files the user gave with it. */
  attached?: Attached[];
  /** A picture that goes with what is asked: the file of one it took. */
  picture?: string;
  /** The files it read. */
  seen: string[];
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
  /** Of a server that doesn't work: where the cause is (an app, "loopar" or "outside") and what would bring it back without touching its code. */
  remedy: { where: string; action: "none" | "restart" | "previous_release" } | null;
  /** What was made, or what is coming (the commits of an update). */
  list: string[] | null;
  /** What went on by itself after it (flow.ts, onward). */
  next: string | null;
  /** What it needs to start (install: where, its port…). */
  given: Record<string, any> | null;
  checks: Check[] | null;
  /** Of what it proposes, before it is seen. */
  tried?: Tried | null;
  /** The user wants another model to review what is proposed, in this conversation. */
  review?: boolean;
  /** What it said. */
  reviews?: Review[] | null;
  /** The page where what it proposes shows. */
  see: string;
  looked: Looked[];
  applied: boolean;
  /** What it asks the user to run (command.ts). */
  command?: Command | null;
  /** After writing it: what looks wrong in the page and didn't before. */
  doubt?: string;
  /** What it proposed isn't wanted. */
  discarded?: boolean;
  /** The server was down and it was started. */
  started: boolean;
  /** The server still runs what there was before it. */
  stale: boolean;
  /** Corrections of its own change, counted. */
  attempt: number;
  /** What came before in the same conversation. */
  after: string | null;
  model: string;
  /** The model of this conversation, when it isn't the usual one (ladder.ts): one of settings.ts. */
  use?: string;
  /** What came before it isn't right, says the user; or it couldn't end it. */
  wrong?: boolean;
  cost: number;
}

/** The pictures of the pages it looked at. */
export const shotsDir = (root: string) => path.join(studioDir(root), "shots");
/** Of them, how many are kept. */
const SHOTS = 200;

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

/** As it was read, while its file is the same: a conversation is looked for among all of them. */
const kept = new Map<string, { stamp: string; s: Session }>();
function readKept(root: string, id: string) {
  const file = fileOf(root, id);
  let stamp = "";
  try { const st = fs.statSync(file); stamp = `${st.mtimeMs} ${st.size}`; } catch { kept.delete(file); return null; }
  const k = kept.get(file);
  if (k?.stamp === stamp && k.s.status !== "running") return k.s;
  const s = read(root, id);
  if (s) kept.set(file, { stamp, s });
  return s;
}

/** Newest first. They are to be looked at: `read` gives one to change. */
export function list(root: string, limit = KEEP): Session[] {
  let names: string[] = [];
  try { names = fs.readdirSync(dirOf(root)).filter((f) => f.endsWith(".json")); } catch { return []; }
  return names.sort().reverse().slice(0, limit).map((n) => readKept(root, n.slice(0, -5))).filter(Boolean) as Session[];
}

/** What led to it, the first one first: what it was asked after, and what it went on from. */
export function thread(root: string, id: string) {
  const all = list(root), s = all.find((x) => x.id === id) ?? read(root, id);
  return s ? threadIn(all, s) : [];
}
export function threadIn(all: Session[], last: Session) {
  const out: Session[] = [];
  for (let s: Session | null = last; s && !out.includes(s) && out.length < KEEP;) {
    out.unshift(s);
    const at: Session = s, before: string | null | undefined = all.find((x) => x.next === at.id)?.id ?? at.after;
    s = before ? all.find((x) => x.id === before) ?? null : null;
  }
  return out;
}

export function create(root: string, data: Pick<Session, "app" | "task" | "text"> & Partial<Session>): Session {
  const id = `${Date.now().toString(36).padStart(9, "0")}-${Math.random().toString(36).slice(2, 6)}`;
  const s: Session = {
    status: "running", pid: null, startedAt: Date.now(), endedAt: null, steps: [], look: null, seen: [], see: "", looked: [], answer: "", error: "", findings: null,
    changes: null, diffs: null, summary: "", plan: null, remedy: null, list: null, next: null, given: null, checks: null, applied: false, started: false, stale: false, attempt: 0, after: null, model: "", title: "", cost: 0,
    ...data, id,
  };
  save(root, s);
  try { for (const old of fs.readdirSync(dirOf(root)).filter((f) => f.endsWith(".json")).sort().reverse().slice(KEEP)) fs.unlinkSync(path.join(dirOf(root), old)); } catch { /* next time */ }
  prune(root);
  try { for (const old of fs.readdirSync(shotsDir(root)).sort().reverse().slice(SHOTS)) fs.rmSync(path.join(shotsDir(root), old), { force: true }); } catch { /* none yet */ }
  return s;
}

/** The last of each conversation, the newest first. */
export function conversations(root: string) {
  const all = list(root), left = new Set(all.flatMap((s) => [s.after, s.next && s.id]).filter(Boolean));
  return all.filter((s) => !left.has(s.id)).map((s) => threadIn(all, s));
}

/** Take a conversation out of the history. What it wrote stays written, and can still be undone. */
export function forget(root: string, id: string) {
  const all = conversations(root), one = all.find((t) => t.at(-1)!.id === id);
  if (!one) return false;
  if (one.some((s) => s.status === "running")) throw new Error("It is under way: stop it first.");
  const others = new Set(all.filter((t) => t !== one).flat().map((s) => s.id));
  for (const s of one) if (!others.has(s.id)) { fs.rmSync(fileOf(root, s.id), { force: true }); drop(root, s.id); for (const l of s.looked ?? []) fs.rmSync(path.join(shotsDir(root), l.shot), { force: true }); }
  return true;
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
