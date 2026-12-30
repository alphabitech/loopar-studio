/** One piece of work, in its own process: `… __work <Loopar> <session>` (session.ts starts it). */
import { chosen, readConfig } from "./settings.ts";
import { onward } from "./flow.ts";
import { create, launch, read, type Session, type Task } from "./session.ts";
import { TASKS as ON_APPS, Work } from "./tasks.ts";
import { planLacking, TASKS as MAKING } from "./make.ts";
import { TASKS as INSTALLS } from "./install.ts";

const TASKS: Record<Task, (w: Work) => Promise<void>> = { ...ON_APPS, ...MAKING, ...INSTALLS };
const WITH_AI: Task[] = ["analyze", "explain", "repair", "change", "talk", "new"];

/** `on`: what goes on by itself after it starts here, whoever is looking: nobody, the terminal or the window. */
export async function work(root: string, s: Session, signal: AbortSignal, on = false) {
  const w = new Work(root, s, signal);
  if (WITH_AI.includes(s.task)) s.model = chosen(readConfig(), s.app)?.label || "";
  try {
    await TASKS[s.task](w);
    if (w.lacks) await planLacking(w);
    w.settle();
    s.status = "done";
  } catch (e: any) {
    w.settle(signal.aborted ? "warn" : "fail", signal.aborted ? "stopped" : "");
    s.status = signal.aborted ? "stopped" : "failed";
    s.error = signal.aborted ? "" : String(e?.message || e);
  }
  s.endedAt = Date.now();
  const after = on ? onward(s) : null;
  // Told together with the end: who follows it goes from one to the other.
  const next = after && create(root, { app: after.app, task: after.task, text: after.text, ...after.more });
  if (next) s.next = next.id;
  w.save();
  if (next) launch(root, next);
}

export async function main(root: string, id: string) {
  // What the pieces it uses print has no reader here.
  for (const k of ["log", "info", "warn", "error"] as const) console[k] = () => {};
  const s = read(root, id);
  if (!s) process.exit(2);
  s.pid = process.pid;
  const stop = new AbortController();
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => { stop.abort(new Error("stopped")); setTimeout(() => process.exit(0), 3000).unref(); });
  await work(root, s, stop.signal, true);
  process.exit(0);
}
