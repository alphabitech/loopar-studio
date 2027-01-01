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
import { isStudio, keptBun } from "../loopar/instances.ts";
import { APART } from "../../manager/src/bun.ts";
import { lastWords, portFree } from "../../manager/src/loopar.ts";
import { aboutItself } from "./itself.ts";
import type { About, Ops, Reply, SupervisorStats } from "../loopar/contract.ts";

/** Made for use (bin/pack.ts): all of it is in one file, with its page beside. */
export const PACKED = path.basename(import.meta.path) === "index.js";

/** How to start this same program. */
export const self = (args: string[]): [string, string[]] => [process.execPath, [...APART, PACKED ? import.meta.path : path.join(import.meta.dirname, "../index.ts"), ...args]];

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
  const found = bestBun([process.execPath, Bun.which("bun"), path.join(process.env.BUN_INSTALL || path.join(os.homedir(), ".bun"), "bin/bun"), "/opt/homebrew/bin/bun", "/usr/local/bin/bun"]);
  good = found?.old ? null : found;
  return found;
}

/** The Bun that runs a Loopar: its own or, without one kept for it, that of this machine. */
export function runtime(root: string): string {
  const kept = keptBun(root);
  if (kept) return kept;
  const found = bunHere();
  if (!found) throw new Error("The Bun this Loopar runs on isn't here. Loopar's own command brings it: go into its folder, and  loopar bun --version");
  return found.file;
}

/** What another program gets of this one's environment: not what is only ours, and that same Bun as its `bun`. */
export function cleanEnv(more: Record<string, string> = {}, own = ""): NodeJS.ProcessEnv {
  const env: Record<string, string | undefined> = { ...process.env, ...more };
  for (const k of ["NODE_ENV", "PORT", "BUN_BE_BUN"]) if (!(k in more)) delete env[k];
  const bun = own || bunHere()?.file;
  if (bun) {
    const dir = path.dirname(bun);
    env.PATH = [dir, ...(env.PATH ?? "").split(path.delimiter).filter((p) => p && p !== dir)].join(path.delimiter);
  }
  return env as NodeJS.ProcessEnv;
}

/** A closed place to run it in (apart.ts): what goes around the program, and all the environment it has. */
export interface Within { bun: string; around: (command: string, args: string[]) => [string, string[]]; env: Record<string, string> }

export interface Ran { code: number; out: string }

/** Run a program to its end, with everything it starts stopped if we are. `onLine`: as it speaks. */
export function run(command: string, args: string[], { cwd, input, env = {}, signal, timeoutMs = 5 * 60_000, onLine, errors = true, max = 4_000_000, within }: { cwd: string; input?: string; env?: Record<string, string>; signal?: AbortSignal; timeoutMs?: number; onLine?: (line: string) => void; errors?: boolean; /** Of what it says, the last of it. */ max?: number; within?: Within }): Promise<Ran> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const [program, all] = within ? within.around(command, args) : [command, args];
    const child = spawn(program, all, { cwd, env: within ? { ...within.env, ...env } : cleanEnv({ NO_COLOR: "1", FORCE_COLOR: "0", ...env }, path.basename(command) === "bun" ? command : ""), stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"], detached: true });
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
const OLD = "This Loopar is older than Studio. Bring it up to date first (loopar update): then it can be worked on from here.";

/** Ask one of its ops. */
export async function call<K extends keyof Ops>(root: string, op: K, args: Ops[K][0], { signal, timeoutMs = 60_000, within }: { signal?: AbortSignal; timeoutMs?: number; within?: Within } = {}): Promise<Ops[K][1]> {
  if (!knowsUs(root)) throw Object.assign(new Error(OLD), { code: "OLD" });
  const { out } = await run(within?.bun ?? runtime(root), [AGENT, op, "-"], { cwd: root, within, input: JSON.stringify(args), signal, timeoutMs, max: 64_000_000 });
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

/** What its files say that it is: at once, and with its code broken. */
export function aboutFiles(root: string): About {
  const json = (f: string) => { try { return JSON.parse(fs.readFileSync(path.join(root, f), "utf8")); } catch { return {}; } };
  const core = json("config/core.json");
  const production = core.nodeEnv === "production";
  let names: string[] = [];
  try { names = fs.readdirSync(path.join(root, "sites"), { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(root, "sites", d.name, "config.json"))).map((d) => d.name); } catch { /* none */ }
  return {
    contract: 0, version: json("package.json").version || "?", mode: production ? "production" : "development", locked: core.sourceLock ?? production, port: Number(core.port) || 3000, edge: null,
    sites: names.map((name) => { const c = json(`sites/${name}/config.json`); const domain = c.domain || `${name}.localhost`; return { name, domain, url: `${/(^|\.)localhost$/.test(domain) ? "http" : "https"}://${domain}`, on: c.status === "active", controlPlane: c.controlPlane === true }; }),
  };
}

/** What it is. One too old to be asked: what its files say. */
export async function about(root: string): Promise<About> {
  if (isStudio(root)) return aboutItself(root);
  try { return await call(root, "about", {}, { timeoutMs: 15_000 }); }
  catch (e: any) {
    if (e.code !== "OLD" && e.code !== "BROKEN") throw e;
    // Its own code doesn't load: it may be the framework's, and that is when it has to be worked on.
    let framework = false;
    try { framework = e.code === "BROKEN" && /\bframework\?:/.test(fs.readFileSync(path.join(root, "packages/loopar/bin/agent/contract.ts"), "utf8")); } catch { /* an older one */ }
    return { ...aboutFiles(root), ...(framework ? { framework } : {}) };
  }
}

/** Where the pages of an app are: in the sites that have it. */
export interface Home { site: string; /** The domain that shows its website, when the site has several. */ domain: string; /** Its website is the one that is seen there. */ sure: boolean }
export interface Homes { website: boolean; homes: Home[] }

/** The sites where an app is installed, first those that show its website; null when it isn't known. */
export function homesOf(root: string, app: string): Homes | null {
  const json = (f: string) => { try { return JSON.parse(fs.readFileSync(path.join(root, f), "utf8")); } catch { return null; } };
  const website = (a: string) => { const all = json(`apps/${a}/installer.json`)?.documents ?? {}; return Object.keys(all).some((k) => k.startsWith("App:") && Number(all[k]?.has_website) === 1); };
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  let known = false;
  const homes: Home[] = [], its = website(app);
  for (const f of fs.globSync("sites/*/config/installed-apps.json", { cwd: root })) {
    const all = json(f), site = f.split(path.sep)[1]!;
    if (!all) continue;
    known = true;
    if (!Object.keys(all).some((a) => same(a, app))) continue;
    const domain = Object.entries(json(`sites/${site}/config.json`)?.sites ?? {}).find(([, a]) => same(String(a), app))?.[0] ?? "";
    homes.push({ site, domain, sure: !!domain || (its && !Object.keys(all).some((a) => !same(a, app) && website(a))) });
  }
  return known ? { website: its, homes: homes.sort((a, b) => Number(b.sure) - Number(a.sure)) } : null;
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

export { lastWords, portFree };

/** Start, stop or restart its server: with its own command when it is too old to be asked. */
export async function power(root: string, what: "start" | "stop" | "restart", signal?: AbortSignal) {
  if (knowsUs(root)) {
    try { return void await call(root, what, {}, { signal, timeoutMs: 4 * 60_000 }); }
    catch (e: any) { if (what === "stop" || signal?.aborted) throw e; throw new Error(`The server doesn't start.\n${lastWords(root) || e.message}`); }
  }
  const { code, out } = await run(runtime(root), ["bin/cli/index.js", what === "stop" ? "stop" : "serve"], { cwd: root, signal, timeoutMs: 4 * 60_000 });
  if (code) throw new Error(out.trim().split("\n").slice(-4).join("\n") || `It couldn't ${what}.`);
}
