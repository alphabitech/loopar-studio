/**
 * Something that is told as it goes, and asks: `repair`, and the assistant of
 * Loopar Studio. Who does it knows nothing of where it is seen: the screen
 * (screen.ts), or a terminal, that is here.
 */
import readline from "node:readline/promises";
import { Writable } from "node:stream";
import { A } from "../ui/term.ts";
import { linesOf } from "../ui/talk.ts";
import { APART, bring, wanted } from "./bun.ts";
import { home, studioDir } from "./home.ts";
import { env } from "./loopar.ts";

export type Item =
  | { kind: "check"; name: string; ok: boolean | null; text: string; more?: string }
  /** `what`: what happens, in a sentence. `said`: words of the assistant. `mine`: yours. */
  | { kind: "text"; text: string; as: "what" | "said" | "mine" | "error" | "good" | "dim" }
  /** One that runs gives way to the next one that is told. */
  | { kind: "step"; text: string; note?: string; state: "run" | "ok" | "warn" | "fail"; at?: number }
  | { kind: "diff"; file: string; added: number; removed: number; created: boolean; lines: { t: string; s: string }[] };

export interface Option { key: string; label: string }
/** The first option is the one that Enter takes. `write`: it can be answered in words, and which. */
export interface Question { text?: string; options: Option[]; write?: string; secret?: boolean; value?: string }
/** The key of an option ("" is to leave it), or what was written. */
export type Answer = { key: string } | { said: string };

export interface Face {
  tell(item: Item): void;
  ask(q: Question): Promise<Answer>;
  /** There is nobody to ask. */
  alone: boolean;
  /** Where its model is chosen, if it has a place for it. True when there is one. */
  model?(): Promise<boolean>;
  /** What stops the work under way, while it can be. */
  stops(how: (() => void) | null): void;
}

export const YES: Option[] = [{ key: "y", label: "Yes" }, { key: "n", label: "No" }];
export const saysYes = async (face: Face, text: string, options = YES) => { const a = await face.ask({ text, options }); return "key" in a && a.key === "y"; };

/** Something that takes a while, told as a step. */
export async function doing<T>(face: Face, text: string, work: (note: (line: string) => void) => Promise<T>): Promise<T> {
  const at = Date.now();
  face.tell({ kind: "step", text, state: "run", at });
  try { const v = await work((note) => face.tell({ kind: "step", text, note, state: "run", at })); face.tell({ kind: "step", text, state: "ok" }); return v; }
  catch (e) { face.tell({ kind: "step", text, state: "fail" }); throw e; }
}

// ─── in a terminal ───────────────────────────────────────────────────────────

const LONGEST = 60;

export function terminal(): Face {
  const live = !!process.stdout.isTTY, width = () => Math.min(100, (process.stdout.columns || 80) - 1);
  let running = false, stop: (() => void) | null = null;
  const line = (text: string) => { process.stdout.write(`\r\x1b[2K${text}`); running = !!text; };
  process.on("SIGINT", () => (stop ? stop() : process.exit(130)));

  async function read(question: string, secret = false) {
    // It isn't written on the screen: readline does that, so what it writes goes nowhere.
    if (secret) process.stdout.write(question);
    const rl = readline.createInterface({ input: process.stdin, output: secret ? new Writable({ write: (_c, _e, done) => done() }) : process.stdout, terminal: !!process.stdin.isTTY });
    // Ctrl+C or Ctrl+D at a question: that is to leave it all.
    try { return await new Promise<string | null>((done) => { rl.on("SIGINT", () => done(null)); rl.on("close", () => done(null)); void rl.question(secret ? "" : question).then((s) => done(s.trim()), () => done(null)); }); }
    finally { rl.close(); if (secret) console.log(); }
  }

  return {
    alone: !process.stdin.isTTY,
    stops(how) { stop = how; },
    tell(item) {
      if (item.kind === "step" && item.state === "run") { if (live) line(linesOf(item, width())[0]!); return; }
      if (running) line("");
      const lines = linesOf(item, width());
      for (const l of lines.slice(0, LONGEST)) console.log(l);
      if (lines.length > LONGEST) console.log(`${A.gray}… ${lines.length - LONGEST} lines more${A.reset}`);
    },
    async ask(q) {
      if (running) line("");
      const [first] = q.options, yesNo = !q.write && q.options.length === 2 && q.options.every((o) => /^[yn]$/.test(o.key));
      console.log();
      if (!yesNo && !(q.write && q.options.length < 2)) for (const o of q.options) console.log(`  ${A.primary}${o.key}${A.reset}  ${o.label}`);
      const what = q.write ? `${q.text ? `${q.text} ` : ""}${q.write}${q.value ? ` [${q.value}]` : ""}: ` : `${q.text ?? ""} [${yesNo ? "Y/n" : first!.key}] `;
      for (;;) {
        const said = await read(what, q.secret);
        if (said === null) return { key: "" };
        if (!said && q.value) return { said: q.value };
        const option = q.options.find((o) => o.key === said.toLowerCase()) ?? (/^(yes|s|si|sí)$/i.test(said) ? q.options.find((o) => o.key === "y") : undefined);
        if (option) return option;
        if (!said) { if (!q.write || q.options.length === 1) return first!; continue; }
        if (q.write) return { said };
      }
    },
  };
}

// ─── the plugin ──────────────────────────────────────────────────────────────

/** Have Loopar Studio do it: what it tells and asks comes in lines of JSON, and the answers go the same way (../../studio/repair.ts). */
export async function plugin(face: Face, args: string[]): Promise<number> {
  const bun = await bring(wanted(studioDir()) ?? Bun.version);
  const p = Bun.spawn([bun, ...APART, `${studioDir()}/index.js`, ...args], { cwd: home(), env: env(bun), stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  const send = (what: object) => { try { void p.stdin.write(`${JSON.stringify(what)}\n`); void p.stdin.flush(); } catch { /* it ended */ } };
  const err = new Response(p.stderr).text(), text = new TextDecoder();
  face.stops(() => send({ stop: true }));
  let rest = "";
  try {
    for await (const bytes of p.stdout) {
      const lines = (rest + text.decode(bytes, { stream: true })).split("\n");
      rest = lines.pop()!;
      for (const l of lines) {
        const it = JSON.parse(l) as { item?: Item; ask?: Question };
        if (it.item) face.tell(it.item);
        if (it.ask) send(await face.ask(it.ask));
      }
    }
  } finally { face.stops(null); try { void p.stdin.end(); } catch { /* it ended */ } }
  const code = await p.exited, why = (await err).trim();
  if (code > 1 || (code && why)) face.tell({ kind: "text", as: "error", text: why || `Loopar Studio ended with ${code}.` });
  return code;
}
