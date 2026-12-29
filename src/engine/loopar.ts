/**
 * One Loopar of this machine, from outside. Each has its own version: none of
 * its code is loaded here, it is asked through its contract
 * (../loopar/contract.ts), its supervisor's socket and its files.
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import type { About, Ops, Reply, SupervisorStats } from "../loopar/contract.ts";
import { readTail } from "../lib/read-tail.ts";

/** Made one program (`bun run build`): its own files are inside it, and Bun is somewhere else. */
export const COMPILED = import.meta.path.startsWith("/$bunfs/") || /[\\/]~BUN[\\/]/.test(import.meta.path);

/** How to start this same program. */
export const self = (args: string[]): [string, string[]] => (COMPILED ? [process.execPath, args] : [process.execPath, [path.join(import.meta.dirname, "../index.ts"), ...args]]);

/** What a Loopar of today asks for (`engines.bun`). */
export const BUN = "1.5.0";
export interface BunHere { file: string; version: string; old: boolean }

/** The first of them that is new enough; if none is, the first there is. */
export function bestBun(files: (string | null | undefined)[]): BunHere | null {
  let first: BunHere | null = null;
  for (const file of files) {
    if (!file || !fs.existsSync(file)) continue;
    const version = Bun.spawnSync([file, "--version"], { stderr: "ignore" }).stdout.toString().trim();
    if (!/^\d+\.\d+/.test(version)) continue;
    const it = { file, version, old: Bun.semver.order(version, BUN) < 0 };
    if (!it.old) return it;
    first ??= it;
  }
  return first;
}

let good: BunHere | null = null;
export function bunHere(): BunHere | null {
  if (good && fs.existsSync(good.file)) return good;
  const found = bestBun([COMPILED ? null : process.execPath, Bun.which("bun"), path.join(process.env.BUN_INSTALL || path.join(os.homedir(), ".bun"), "bin/bun"), "/opt/homebrew/bin/bun", "/usr/local/bin/bun"]);
  good = found?.old ? null : found;
  return found;
}

/** The Bun that runs the Loopars. */
export function runtime(): string {
  const found = bunHere();
  if (!found) throw new Error("Bun isn't installed, and Loopar runs on it. Install it with:  curl -fsSL https://bun.sh/install | bash");
  return found.file;
}

/** What another program gets of this one's environment: not what is only ours, and that same Bun as its `bun`. */
export function cleanEnv(more: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: Record<string, string | undefined> = { ...process.env, ...more };
  for (const k of ["NODE_ENV", "PORT", "BUN_BE_BUN"]) if (!(k in more)) delete env[k];
  const bun = bunHere();
  if (bun) {
    const dir = path.dirname(bun.file);
    env.PATH = [dir, ...(env.PATH ?? "").split(path.delimiter).filter((p) => p && p !== dir)].join(path.delimiter);
  }
  return env as NodeJS.ProcessEnv;
}

export interface Ran { code: number; out: string }

/** Run a program to its end, with everything it starts stopped if we are. `onLine`: as it speaks. */
export function run(command: string, args: string[], { cwd, input, env = {}, signal, timeoutMs = 5 * 60_000, onLine, errors = true, max = 4_000_000 }: { cwd: string; input?: string; env?: Record<string, string>; signal?: AbortSignal; timeoutMs?: number; onLine?: (line: string) => void; errors?: boolean; /** Of what it says, the last of it. */ max?: number }): Promise<Ran> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const child = spawn(command, args, { cwd, env: cleanEnv({ NO_COLOR: "1", FORCE_COLOR: "0", ...env }), stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"], detached: true });
    let out = "", late = false, line = "";
    const add = (b: Buffer) => {
      out = (out + b).slice(-max);
      if (!onLine) return;
      const parts = (line + b).split(/[\r\n]+/);
      line = parts.pop()!;
      for (const l of parts) if (l.trim()) onLine(l.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "").trim());
    };
    child.stdout!.on("data", add);
    if (errors) child.stderr!.on("data", add); else child.stderr!.resume();
    const stop = () => { try { process.kill(-child.pid!, "SIGTERM"); } catch { /* gone */ } };
    const timer = setTimeout(() => { late = true; stop(); }, timeoutMs);
    signal?.addEventListener("abort", stop, { once: true });
    child.stdin?.on("error", () => { /* it ended before reading */ });
    if (input !== undefined) child.stdin!.end(input);
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      if (signal?.aborted) return reject(signal.reason);
      if (late) return reject(new Error(`It took more than ${Math.round(timeoutMs / 60_000)} minutes and was stopped: ${path.basename(command)} ${args[0]}`));
      resolve({ code: code ?? 1, out });
    });
  });
}

const AGENT = "packages/loopar/bin/agent.ts";
export const knowsUs = (root: string) => fs.existsSync(path.join(root, AGENT));
const OLD = "This Loopar is older than Studio. Update it first (/update): then it can be worked on from here.";

/** Ask one of its ops. */
export async function call<K extends keyof Ops>(root: string, op: K, args: Ops[K][0], { signal, timeoutMs = 60_000 }: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<Ops[K][1]> {
  if (!knowsUs(root)) throw Object.assign(new Error(OLD), { code: "OLD" });
  const { out } = await run(runtime(), [AGENT, op, "-"], { cwd: root, input: JSON.stringify(args), signal, timeoutMs, max: 64_000_000 });
  const line = out.split("\n").findLast((l) => l.startsWith('{"agent":'));
  if (!line) throw Object.assign(new Error(`This Loopar's own code doesn't load:\n${out.trim().slice(-800) || "it ended without a word"}`), { code: "BROKEN" });
  const reply = JSON.parse(line) as Reply<Ops[K][1]>;
  if (reply.ok === true) return reply.result;
  if (reply.code === "UNKNOWN_OP") throw Object.assign(new Error(OLD), { code: "OLD" });
  throw Object.assign(new Error(reply.error), { code: reply.code });
}

/** One question to its supervisor; null when it isn't running. */
export function supervisor<T>(root: string, cmd: string, timeoutMs = 3000): Promise<T | null> {
  return new Promise((resolve) => {
    const socket = net.createConnection(path.join(root, ".loopar/supervisor.sock"));
    let buf = "";
    const end = (v: T | null) => { clearTimeout(timer); socket.destroy(); resolve(v); };
    const timer = setTimeout(() => end(null), timeoutMs);
    socket.setEncoding("utf8");
    socket.once("error", () => end(null));
    socket.once("close", () => end(null));
    socket.once("connect", () => socket.write(`${JSON.stringify({ id: 1, cmd })}\n`));
    socket.on("data", (d: string) => {
      buf += d;
      const at = buf.indexOf("\n");
      if (at < 0) return;
      try { const m = JSON.parse(buf.slice(0, at)); end(m.ok ? m.result : null); } catch { end(null); }
    });
  });
}

export const CORE = "loopar-core";
export type Proc = SupervisorStats["processes"][number];

/** Its processes, or null when nothing of it runs. */
export const stats = (root: string) => supervisor<SupervisorStats>(root, "stats");

/** The state of its server: online, launching, stopped… */
export const serverStatus = async (root: string) => (await stats(root))?.processes.find((p) => p.name === CORE)?.status ?? "stopped";

/** Which run of its server is the one that serves. */
export const serverRun = async (root: string) => (await stats(root))?.processes.find((p) => p.name === CORE)?.pid ?? null;

export const logFiles = (root: string, name = CORE) => ({ out: path.join(root, ".loopar/logs", `${name}-out.log`), err: path.join(root, ".loopar/logs", `${name}-error.log`) });

/** What it is. One too old to be asked: what its files say. */
export async function about(root: string): Promise<About> {
  try { return await call(root, "about", {}, { timeoutMs: 15_000 }); }
  catch (e: any) {
    if (e.code !== "OLD" && e.code !== "BROKEN") throw e;
    const json = (f: string) => { try { return JSON.parse(fs.readFileSync(path.join(root, f), "utf8")); } catch { return {}; } };
    const core = json("config/core.json");
    const production = core.nodeEnv === "production";
    let names: string[] = [];
    try { names = fs.readdirSync(path.join(root, "sites"), { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(root, "sites", d.name, "config.json"))).map((d) => d.name); } catch { /* none */ }
    // Its own code doesn't load: it may be the framework's, and that is when it has to be worked on.
    let framework = false;
    try { framework = e.code === "BROKEN" && /\bframework\?:/.test(fs.readFileSync(path.join(root, "packages/loopar/bin/agent/contract.ts"), "utf8")); } catch { /* an older one */ }
    return {
      ...(framework ? { framework } : {}), contract: 0, version: json("package.json").version || "?", mode: production ? "production" : "development", locked: core.sourceLock ?? production, port: Number(core.port) || 3000, edge: null,
      sites: names.map((name) => { const c = json(`sites/${name}/config.json`); const domain = c.domain || `${name}.localhost`; return { name, domain, url: `${/(^|\.)localhost$/.test(domain) ? "http" : "https"}://${domain}`, on: c.status === "active", controlPlane: c.controlPlane === true }; }),
    };
  }
}

/** Until its port answers anything. */
export async function answers(root: string, signal?: AbortSignal, ms = 90_000) {
  const { port } = await about(root);
  for (const end = Date.now() + ms; Date.now() < end;) {
    signal?.throwIfAborted();
    try { await fetch(`http://127.0.0.1:${port}/`, { redirect: "manual", signal: AbortSignal.timeout(4000) }); return true; } catch { /* not yet */ }
    if ((await serverStatus(root)) === "errored") return false;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

/** The last thing its server said before falling, for who has to know why. */
export function lastWords(root: string) {
  const said = (readTail(logFiles(root).err, 32 * 1024) || []).filter((l) => !l.includes("[supervisor]")).map((l) => l.replace(/^\d{4}-\d\d-\d\d [\d:.]+: /, "").replace(/\x1b\[[0-9;]*m/g, "").trim()).filter(Boolean);
  // It is tried several times: only once what it repeats.
  const why = said.slice(-40).filter((l) => /^(\[[^\]]+\] )?(\w*Error\b|error:|❌|✗|Cannot |Port )/i.test(l));
  return [...new Set((why.length ? why : said).slice(-6))].slice(0, 4).join("\n");
}

/** Nothing of this machine listens there. */
export function portFree(port: number) {
  for (const hostname of ["127.0.0.1", "0.0.0.0"]) {
    try { Bun.listen({ hostname, port, socket: { data() { /* nobody comes */ } } }).stop(true); } catch { return false; }
  }
  return true;
}

/** Start, stop or restart its server: with its own command when it is too old to be asked. */
export async function power(root: string, what: "start" | "stop" | "restart", signal?: AbortSignal) {
  if (knowsUs(root)) {
    try { return void await call(root, what, {}, { signal, timeoutMs: 4 * 60_000 }); }
    catch (e: any) { if (what === "stop" || signal?.aborted) throw e; throw new Error(`The server doesn't start.\n${lastWords(root) || e.message}`); }
  }
  const { code, out } = await run(runtime(), ["bin/cli/index.js", what === "stop" ? "stop" : "serve"], { cwd: root, signal, timeoutMs: 4 * 60_000 });
  if (code) throw new Error(out.trim().split("\n").slice(-4).join("\n") || `It couldn't ${what}.`);
}
