/** One Loopar, from outside: what its files and its supervisor say, and running its commands with its Bun. */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { readJson } from "./home.ts";

const CLI = "bin/cli/index.js";
const CORE = "loopar-core";

export function about(root: string) {
  const core = readJson(path.join(root, "config/core.json")), edge = core.edge?.enabled !== false;
  return {
    version: String(readJson(path.join(root, "package.json")).version ?? "?"),
    production: core.nodeEnv === "production",
    port: Number(core.port) || 3000,
    /** It answers the domains, on port 80. */
    edge,
    /** The ports where it does: with https, that is on by itself in production, two. */
    fronts: edge ? [Number(core.edge?.httpPort) || 80, ...(core.edge?.https ?? core.nodeEnv === "production" ? [Number(core.edge?.httpsPort) || 443] : [])] : [],
  };
}

/** Something for its supervisor; null when nothing of it runs. */
function supervisor(root: string, request: Record<string, unknown>, timeoutMs = 3000): Promise<any> {
  return new Promise((resolve) => {
    const socket = net.createConnection(path.join(root, ".loopar/supervisor.sock"));
    let buf = "";
    const end = (v: unknown) => { clearTimeout(timer); socket.destroy(); resolve(v); };
    const timer = setTimeout(() => end(null), timeoutMs);
    socket.setEncoding("utf8");
    socket.once("error", () => end(null));
    socket.once("close", () => end(null));
    socket.once("connect", () => socket.write(`${JSON.stringify({ id: 1, ...request })}\n`));
    socket.on("data", (d: string) => {
      buf += d;
      const at = buf.indexOf("\n");
      if (at < 0) return;
      try { end(JSON.parse(buf.slice(0, at)).result ?? {}); } catch { end(null); }
    });
  });
}

export interface Server {
  status: string;
  pid: number | null;
  startedAt?: number | null;
  /** Exits nobody asked for, and the last one. */
  crashes?: number;
  lastCrash?: { at: number; code: number | null; signal: string | null } | null;
  exitSignal?: string | null;
  exitedAt?: number | null;
  /** Memory of it and all below it. */
  rss?: number;
  /** Their CPU: 100 is a whole one. */
  cpu?: number | null;
  /** It and all below it. */
  pids?: number[];
}

/** Its server; null when nothing of it runs. */
export async function server(root: string): Promise<Server | null> {
  const it = await supervisor(root, { cmd: "stats" });
  if (!it) return null;
  const core = it.processes?.find((p: any) => p.name === CORE);
  return core ? { ...core, pids: [core.pid, ...(core.tree ?? []).map((n: any) => n.pid)].filter(Boolean) } : { status: "stopped", pid: null };
}

/**
 * Its supervisor ended without saying goodbye: it leaves its number written
 * down only when the machine went off, or something ended it by force. That
 * number may be of another program by now. With nothing running in it, the
 * server had been stopped before: that isn't being cut off.
 */
export function cutOff(root: string) {
  let pid = "";
  try { pid = fs.readFileSync(path.join(root, ".loopar/supervisor.pid"), "utf8").trim(); } catch { return false; }
  const children = readJson(path.join(root, ".loopar/children.json"));
  if (!/^\d+$/.test(pid) || (Array.isArray(children) && !children.some((c) => /core\.js$/.test(c?.script)))) return false;
  const key = `${root} ${pid}`;
  if (!gone.has(key) && !/supervisor/.test(Bun.spawnSync(["ps", "-p", pid, "-o", "command="], { stderr: "ignore" }).stdout.toString())) gone.add(key);
  return gone.has(key);
}
const gone = new Set<string>();

/** What systemd or launchd has to start it with the machine: its file. */
export function bootService(root: string) {
  for (const dir of ["/etc/systemd/system", path.join(os.homedir(), "Library/LaunchAgents")]) {
    let names: string[] = [];
    try { names = fs.readdirSync(dir).filter((f) => /loopar.*\.(service|plist)$/.test(f)); } catch { continue; }
    for (const f of names) {
      let s = "";
      try { s = fs.readFileSync(path.join(dir, f), "utf8"); } catch { continue; }
      if (s.includes(`WorkingDirectory=${root}\n`) || s.includes(`<key>WorkingDirectory</key><string>${root}</string>`)) return path.join(dir, f);
    }
  }
  return null;
}

/** Where to go in: its site that looks after the others or, without one, the first. */
export function siteUrl(root: string) {
  const all = fs.globSync("sites/*/config.json", { cwd: root }).sort().map((f) => ({ name: path.basename(path.dirname(f)), ...readJson(path.join(root, f)) }));
  const on = all.filter((s) => s.status === "active"), sites = on.length ? on : all;
  const s = sites.find((x) => x.controlPlane) ?? sites[0];
  if (!s) return null;
  const domain = s.domain || `${s.name}.localhost`;
  return /(^|\.)localhost$/.test(domain) ? `http://${domain}:${about(root).port}` : `https://${domain}`;
}

/** Start, stop or restart it. In production, what serves goes on until the new one is ready. */
export async function power(root: string, bun: string, what: "start" | "stop" | "restart", note?: (line: string) => void) {
  const cold = what === "restart" && ((await server(root))?.status !== "online" || about(root).production);
  try { await runCli(root, bun, [what === "start" || cold ? "serve" : what], note); }
  catch (e: any) { throw what === "stop" ? e : new Error(lastWords(root) || e.message, { cause: e }); }
}

/** Its supervisor forgets how the server was started, its Bun with it: the next start says it all again. */
export const forgetServer = (root: string) => supervisor(root, { cmd: "delete", name: CORE }, 30_000);

/** What its programs get of this one's environment: that Bun as their `bun`, and nothing of ours. */
export function env(bun: string, more: Record<string, string> = {}) {
  const all: Record<string, string | undefined> = { ...process.env, ...more };
  for (const k of ["NODE_ENV", "PORT", "BUN_BE_BUN"]) if (!(k in more)) delete all[k];
  const dir = path.dirname(bun);
  all.PATH = [dir, ...(all.PATH ?? "").split(path.delimiter).filter((p) => p && p !== dir)].join(path.delimiter);
  return all;
}

/** Leave the terminal to it. Its exit code. */
export async function hand(command: string, args: string[], { cwd, bun = command }: { cwd: string; bun?: string }) {
  // Ctrl+C is for it: it ends, and then so do we.
  const ignore = () => {};
  process.on("SIGINT", ignore);
  try { return await Bun.spawn([command, ...args], { cwd, env: env(bun, {}), stdio: ["inherit", "inherit", "inherit"] }).exited; }
  finally { process.off("SIGINT", ignore); }
}
export const cli = (root: string, bun: string, args: string[]) => hand(bun, [CLI, ...args], { cwd: root });

/** Run it to its end, quietly. It throws with the last it said when it fails. */
export async function run(command: string, args: string[], { cwd, bun = "", more = {}, onLine }: { cwd: string; bun?: string; more?: Record<string, string>; onLine?: (line: string) => void }) {
  const child = Bun.spawn([command, ...args], { cwd, env: bun ? env(bun, { NO_COLOR: "1", FORCE_COLOR: "0", ...more }) : { ...process.env, ...more }, stdio: ["ignore", "pipe", "pipe"] });
  const plain = (s: string) => s.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "").trim();
  const read = async (stream: ReadableStream<Uint8Array>) => {
    let all = "", rest = "";
    const text = new TextDecoder();
    for await (const bytes of stream) {
      const s = text.decode(bytes, { stream: true });
      all = (all + s).slice(-1_000_000);
      const lines = (rest + s).split(/[\r\n]+/);
      rest = lines.pop()!;
      for (const l of lines) if (plain(l)) onLine?.(plain(l));
    }
    return all;
  };
  const [out, err, code] = await Promise.all([read(child.stdout), read(child.stderr), child.exited]);
  if (code) throw new Error(plain(`${out}\n${err}`).split(/[\r\n]+/).filter((l) => l.trim()).slice(-8).join("\n") || `${path.basename(command)} ${args[0]} failed (${code})`);
  return out;
}
export const runCli = (root: string, bun: string, args: string[], onLine?: (line: string) => void) => run(bun, [CLI, ...args], { cwd: root, bun, onLine });

/** Until its port answers anything. */
export async function answers(root: string, ms = 90_000) {
  const { port } = about(root);
  for (const end = Date.now() + ms; Date.now() < end;) {
    try { await fetch(`http://127.0.0.1:${port}/`, { redirect: "manual", signal: AbortSignal.timeout(4000), proxy: "" } as RequestInit); return true; } catch { /* not yet */ }
    if ((await server(root))?.status === "errored") return false;
    await Bun.sleep(1000);
  }
  return false;
}

/** It answers, and it is still the same one a moment later: what falls after starting also answers, once. */
export async function stays(root: string, ms?: number) {
  if (!await answers(root, ms)) return false;
  const pid = (await server(root))?.pid;
  await Bun.sleep(3000);
  const now = await server(root);
  return !!pid && now?.status === "online" && now.pid === pid;
}

// ─── its log ─────────────────────────────────────────────────────────────────

const logFile = (root: string, kind: "out" | "error") => path.join(root, ".loopar/logs", `${CORE}-${kind}.log`);

/** The end of a file, in lines. */
export function tail(file: string, bytes: number): string[] {
  try {
    const fd = fs.openSync(file, "r");
    try {
      const { size } = fs.fstatSync(fd), from = Math.max(0, size - bytes), buf = Buffer.alloc(size - from);
      fs.readSync(fd, buf, 0, buf.length, from);
      // The first is likely a half.
      return buf.toString("utf8").split("\n").slice(from ? 1 : 0).filter(Boolean);
    } finally { fs.closeSync(fd); }
  } catch { return []; }
}

export interface Line { at: string; err: boolean; text: string }
const STAMP = /^(\d{4}-\d\d-\d\d [\d:.]+): /;

/** Both files, in the order things happened: a line without its time goes with the one before. */
export function log(root: string, bytes = 64 * 1024): Line[] {
  const read = (kind: "out" | "error") => { let at = ""; return tail(logFile(root, kind), bytes).map((raw): Line => { const m = STAMP.exec(raw); if (m) at = m[1]!; return { at, err: kind === "error", text: m ? raw.slice(m[0].length) : raw }; }); };
  return [...read("out"), ...read("error")].map((l, i) => ({ l, i })).sort((a, b) => (a.l.at < b.l.at ? -1 : a.l.at > b.l.at ? 1 : a.i - b.i)).map(({ l }) => l);
}

/** All it said in its last starts: one that falls tells why before it is started again. */
export function lastRun(root: string, runs = 2) {
  const all = log(root, 256 * 1024), starts = all.flatMap((l, i) => (/^\[supervisor\] started/.test(l.text) ? [i] : []));
  return all.slice(starts.at(-runs) ?? starts[0] ?? 0).map((l) => ({ ...l, text: l.text.replace(/\x1b\[[0-9;]*m/g, "") }));
}

/** Why it fell: the last errors it told, each once, since it is tried several times. */
export function lastWords(root: string) {
  const said = lastRun(root).filter((l) => l.err && !l.text.includes("[supervisor]")).map((l) => l.text.trim()).filter(Boolean);
  const why = said.slice(-60).filter((l) => /^(\[[^\]]+\] )?(\w*Error\b|error:|❌|✗|Cannot |Port )/i.test(l));
  return [...new Set((why.length ? why : said).slice(-6))].slice(0, 4).join("\n");
}

/** Nothing of this machine listens there. */
export function portFree(port: number) {
  for (const hostname of ["127.0.0.1", "0.0.0.0"]) {
    try { Bun.listen({ hostname, port, socket: { data() { /* nobody comes */ } } }).stop(true); } catch { return false; }
  }
  return true;
}
