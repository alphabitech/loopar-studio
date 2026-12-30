/**
 * The terminals of the window: a shell where the app is, with the Bun of its
 * Loopar, or that Loopar's own terminal. They are of this server, not of the
 * page: hidden, or with the page loaded again, they go on, and what they said
 * last is shown again.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ServerWebSocket } from "bun";
import { bunOf } from "../../manager/src/bun.ts";
import { env } from "../../manager/src/loopar.ts";
import { saidOf } from "../engine/command.ts";
import { home } from "../loopar/instances.ts";

/** `run`: one command, that the assistant asked for and you let it run. */
export type Kind = "shell" | "loopar" | "run";
export interface Run { line: string; atRoot: boolean; onEnd: (code: number | null, said: string, stopped: boolean) => void }
export interface Told { id: string; root: string; app: string; kind: Kind; name: string }
interface Term extends Told { /** It starts once who looks at it says its size: a shell draws its first line for it. */ start: (cols: number, rows: number) => void; proc: Bun.Subprocess | null; said: Uint8Array[]; bytes: number; seen: Set<ServerWebSocket<Seat>>; run?: Run; stopped: boolean; /** One of a command stays to be read, until it is closed or another one comes. */ ended?: number }
/** Whose terminal a connection is of. */
export interface Seat { id: string }

const MOST = 12, KEPT = 256 * 1024;
const all = new Map<string, Term>();

/**
 * The Bun of that Loopar is put first once the shell has read what is yours
 * (.zshrc, .bashrc), that may put another. zsh reads our .zshenv, that sends
 * it back to yours for all the rest.
 */
function shell(bun: string) {
  const file = process.env.SHELL || os.userInfo().shell || "/bin/sh", name = path.basename(file), more: Record<string, string> = { LOOPAR_BUN: path.dirname(bun) };
  if (name === "zsh") {
    const dir = path.join(home(), "shell");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, ".zshenv"), `# Of Loopar Studio's terminals: your own files, and then the Bun of the Loopar first.
if [[ -n "$LOOPAR_ZDOTDIR" ]]; then ZDOTDIR="$LOOPAR_ZDOTDIR"; else unset ZDOTDIR; fi
unset LOOPAR_ZDOTDIR
[[ -f "\${ZDOTDIR:-$HOME}/.zshenv" ]] && . "\${ZDOTDIR:-$HOME}/.zshenv"
_loopar_bun() { path=("$LOOPAR_BUN" \${path:#$LOOPAR_BUN}); precmd_functions=(\${precmd_functions:#_loopar_bun}); unfunction _loopar_bun }
typeset -ga precmd_functions; precmd_functions+=(_loopar_bun)
`);
    Object.assign(more, { LOOPAR_ZDOTDIR: process.env.ZDOTDIR ?? "", ZDOTDIR: dir });
  } else if (name === "bash") more.PROMPT_COMMAND = 'PATH="$LOOPAR_BUN:$PATH"; unset PROMPT_COMMAND';
  // On a Mac, as its own Terminal does: what an app is opened with lacks what you have set.
  return { file, name, args: process.platform === "darwin" ? ["-l"] : [], more };
}

export async function openTerminal(root: string, app: string, kind: Kind, run?: Run): Promise<Told> {
  if (run) for (const t of all.values()) if (t.ended !== undefined && t.root === root) all.delete(t.id);
  if (all.size >= MOST) throw new Error(`There are ${MOST} terminals open: close one first.`);
  const loopar = kind === "loopar";
  // One from before it ran on Bun has a shell all the same: maybe it is to bring it up to date.
  const bun = await bunOf(root).catch((e) => { if (loopar) throw e; return process.execPath; }), sh = shell(bun), dir = path.join(root, "apps", app);
  const t: Term = {
    id: crypto.randomUUID(), root, app, kind, name: loopar ? "Loopar" : run ? short(run.line) : `${app || path.basename(root)} · ${sh.name}`, proc: null, said: [], bytes: 0, seen: new Set(), run, stopped: false,
    start(cols, rows) {
      // As it was read, not put together with anything: the shell gets it whole, apart.
      const one = /^(zsh|bash|sh|dash|ksh)$/.test(sh.name) ? [sh.file, ...sh.args] : ["/bin/sh"];
      t.proc = Bun.spawn(loopar ? [bun, "bin/cli/index.js", "start"] : run ? [...one, "-c", 'PATH="$LOOPAR_BUN:$PATH"; export PATH; _it="$LOOPAR_RUN"; unset LOOPAR_RUN LOOPAR_BUN; eval "$_it"'] : [sh.file, ...sh.args], {
        cwd: !loopar && !run?.atRoot && app && fs.existsSync(dir) ? dir : root,
        env: env(bun, { ...(loopar ? {} : run ? { LOOPAR_BUN: path.dirname(bun), LOOPAR_RUN: run.line } : sh.more), TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "LooparStudio", LANG: process.env.LANG || "en_US.UTF-8" }),
        terminal: {
          cols, rows,
          data(_, bytes) {
            const b = new Uint8Array(bytes);
            t.said.push(b); t.bytes += b.length;
            while (t.bytes > KEPT && t.said.length > 1) t.bytes -= t.said.shift()!.length;
            for (const s of t.seen) s.sendBinary(b);
          },
        },
      });
      // What it said last comes before its end.
      void t.proc.exited.then(async (code) => {
        await Bun.sleep(50);
        if (run && !t.stopped) t.ended = code; else all.delete(t.id);
        for (const s of t.seen) { s.send(JSON.stringify({ ended: code })); s.close(); }
        t.proc!.terminal!.close();
        if (!leaving) run?.onEnd(code, saidOf(t.said), t.stopped);
      });
    },
  };
  all.set(t.id, t);
  // It doesn't wait to be looked at.
  if (run) setTimeout(() => { if (!t.proc && all.has(t.id)) t.start(100, 30); }, 1500);
  return told(t);
}

const short = (line: string) => (line.length > 32 ? `${line.slice(0, 31)}…` : line);
const told = ({ id, root, app, kind, name }: Term): Told => ({ id, root, app, kind, name });
export const terminals = (root: string) => [...all.values()].filter((t) => t.root === root).map(told);
export const hasTerminal = (id: string) => all.has(id);
/** What runs in it goes on. */
export const isRunning = (id: string) => all.has(id) && all.get(id)!.ended === undefined;
/** Someone looks at one: the server isn't alone. */
export const watched = () => [...all.values()].some((t) => t.seen.size);

export function closeTerminal(id: string) {
  const t = all.get(id);
  if (!t) return false;
  // What closing a terminal is to what runs in it; and what doesn't listen, by force.
  const { proc } = t;
  if (t.ended !== undefined) return all.delete(id);
  t.stopped = true;
  if (!proc) { if (!leaving) t.run?.onEnd(null, "", true); return all.delete(id); }
  proc.kill("SIGHUP");
  proc.terminal!.close();
  setTimeout(() => { if (proc.exitCode === null) proc.kill("SIGKILL"); }, 2000).unref();
  return true;
}
/** Studio closes: what ends now has nobody to tell. */
let leaving = false;
export const closeTerminals = () => { leaving = true; for (const id of all.keys()) closeTerminal(id); };

/** What is typed comes as bytes, and what isn't, as JSON. */
export const socket = {
  open(s: ServerWebSocket<Seat>) {
    const t = all.get(s.data.id);
    if (!t) return s.close();
    if (t.said.length) s.sendBinary(Buffer.concat(t.said));
    if (t.ended !== undefined) { s.send(JSON.stringify({ ended: t.ended })); return s.close(); }
    t.seen.add(s);
  },
  message(s: ServerWebSocket<Seat>, m: string | Buffer) {
    const t = all.get(s.data.id);
    if (!t) return;
    if (typeof m !== "string") return void t.proc?.terminal!.write(m);
    let size: unknown;
    try { size = JSON.parse(m).size; } catch { return; }
    if (!Array.isArray(size) || !size.every((n) => Number.isInteger(n) && n > 1 && n < 1000)) return;
    const [cols, rows] = size as [number, number];
    if (!t.proc) return t.start(cols, rows);
    // A program that fills the screen draws itself again when its size changes, and only then.
    if (t.kind === "loopar") t.proc.terminal!.resize(cols, rows - 1);
    t.proc.terminal!.resize(cols, rows);
  },
  close(s: ServerWebSocket<Seat>) { all.get(s.data.id)?.seen.delete(s); },
};
