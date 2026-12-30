/** What all the Loopars of a machine share: its CPU, memory and disk, and the ports where only one of them can be. */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import type { Seen } from "./look.ts";

export interface Machine {
  name: string;
  /** Its system, how many CPUs, since when. */
  what: string;
  uptime: number;
  /** %, since it was last asked; null the first time. */
  cpu: number | null;
  cpus: number;
  load: number;
  mem: { used: number; total: number };
  swap: { used: number; total: number } | null;
}
export interface Part { used: number; total: number }
/** Who has a port: Loopars, by name, and other programs. `hidden`: someone has it, and who isn't told to this user. */
export interface Front { port: number; loopars: string[]; others: string[]; hidden: boolean }
/** `now`: it is happening. Otherwise, it would if they were on together. */
export interface Clash { text: string; now: boolean }

let before: { idle: number; total: number } | null = null, percent: number | null = null;
/** Measured from the last time it was asked. */
export function cpu() {
  let idle = 0, total = 0;
  for (const { times: t } of os.cpus()) { idle += t.idle; total += t.user + t.nice + t.sys + t.idle + t.irq; }
  if (before && total > before.total) percent = Math.max(0, Math.min(100, (1 - (idle - before.idle) / (total - before.total)) * 100));
  before = { idle, total };
  return percent;
}

/** As each system counts what is used: the files it keeps at hand are memory that is free. */
function memory(): Pick<Machine, "mem" | "swap"> {
  const total = os.totalmem(), all = { used: total - os.freemem(), total };
  try {
    if (process.platform === "darwin") {
      const text = Bun.spawnSync(["vm_stat"], { stderr: "ignore", timeout: 1000 }).stdout.toString(), n = (k: string) => Number(new RegExp(`${k}:\\s+(\\d+)`).exec(text)?.[1] ?? 0);
      const used = (n("Anonymous pages") - n("Pages purgeable") + n("Pages wired down") + n("Pages occupied by compressor")) * Number(/page size of (\d+)/.exec(text)?.[1] ?? 16384);
      if (used > 0) all.used = Math.min(used, total);
    } else {
      const text = fs.readFileSync("/proc/meminfo", "utf8"), n = (k: string) => Number(new RegExp(`^${k}:\\s+(\\d+)`, "m").exec(text)?.[1] ?? 0) * 1024;
      if (n("MemTotal")) return { mem: { used: n("MemTotal") - n("MemAvailable"), total: n("MemTotal") }, swap: n("SwapTotal") ? { used: n("SwapTotal") - n("SwapFree"), total: n("SwapTotal") } : null };
    }
  } catch { /* what Node says */ }
  return { mem: all, swap: null };
}

export function machine(): Machine {
  return {
    name: os.hostname().replace(/\.local$/, ""), what: `${process.platform === "darwin" ? "macOS" : os.type()} · ${os.arch()}`, uptime: os.uptime() * 1000,
    cpu: percent, cpus: os.cpus().length, load: os.loadavg()[0]!, ...memory(),
  };
}

/** The disk they are in; the fullest, when they are in several. */
export function disk(folders: string[]): Part | null {
  let most: Part | null = null;
  for (const f of [os.homedir(), ...folders]) {
    try { const s = fs.statfsSync(f), d = { used: (s.blocks - s.bavail) * s.bsize, total: s.blocks * s.bsize }; if (d.total && (!most || d.used / d.total > most.used / most.total)) most = d; }
    catch { /* it is gone */ }
  }
  return most;
}

const names = (all: Seen[]) => all.map((l) => l.name).join(all.length > 2 ? ", " : " and ").replace(/, ([^,]*)$/, " and $1");

/**
 * Those that want the same port. On Linux, the ones that answer the domains
 * can be in the same port at once (that is how one takes over from another
 * without a gap), so nothing fails, and each visit goes to any of them.
 */
export function clashes(all: Seen[]): Clash[] {
  const out: Clash[] = [], here = all.filter((l) => l.state !== "gone" && l.version), on = here.filter((l) => l.state === "on");
  const byFront = new Map<string, number[]>(), byPort = Map.groupBy(here, (l) => l.port);
  for (const port of new Set(on.flatMap((l) => l.fronts))) {
    const who = on.filter((l) => l.fronts.includes(port));
    if (who.length > 1) { const k = names(who); byFront.set(k, [...(byFront.get(k) ?? []), port]); }
  }
  for (const [who, ports] of byFront) {
    const p = `port${ports.length > 1 ? "s" : ""} ${ports.join(" and ")}`;
    out.push({ now: true, text: `${process.platform === "linux" ? `${who} are both in ${p}: each visit goes to any of them.` : `${who} want ${p}, and only the first that started has it.`} Leave it to one: in config/core.json of the others, "edge": { "enabled": false }, and restart them.` });
  }
  for (const [port, who] of byPort) if (who.length > 1) out.push({ now: false, text: `${names(who)} have the same port, ${port}: only one of them can be on. It is changed in config/core.json.` });
  return out;
}

/** Who listens on some ports, as far as this user is told. */
export async function fronts(ports: number[], all: Seen[]): Promise<Front[]> {
  const mine = new Map(all.flatMap((l) => (l.server?.pids ?? []).map((p) => [p, l.name] as const)));
  const found = process.platform === "linux" ? inProc(ports, [...mine.keys()]) : await byLsof(ports);
  return Promise.all(ports.map(async (port) => {
    const who = found.get(port) ?? new Map<number, string>(), loopars = new Set<string>(), others = new Set<string>();
    for (const [pid, name] of who) { const l = mine.get(pid); if (l) loopars.add(l); else if (pid) others.add(`${name} (pid ${pid})`); }
    const known = loopars.size + others.size > 0;
    return { port, loopars: [...loopars], others: [...others], hidden: !known && (process.platform === "linux" ? who.size > 0 : await answers(port)) };
  }));
}

type Who = Map<number, Map<number, string>>;

function inProc(ports: number[], first: number[]): Who {
  const at = new Map<string, number>(), out: Who = new Map();
  for (const f of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let text = "";
    try { text = fs.readFileSync(f, "utf8"); } catch { continue; }
    for (const line of text.split("\n").slice(1)) {
      const c = line.trim().split(/\s+/), port = parseInt(c[1]?.split(":")[1] ?? "", 16);
      if (c[3] === "0A" && ports.includes(port)) at.set(`socket:[${c[9]}]`, port);
    }
  }
  if (!at.size) return out;
  let pids: number[] = [];
  try { pids = fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d)).map(Number); } catch { /* only the ones that are known */ }
  const left = new Set(at.keys());
  for (const pid of new Set([...first, ...pids])) {
    if (!left.size) break;
    let fds: string[] = [];
    try { fds = fs.readdirSync(`/proc/${pid}/fd`); } catch { continue; }
    for (const fd of fds) {
      let link = "";
      try { link = fs.readlinkSync(`/proc/${pid}/fd/${fd}`); } catch { continue; }
      const port = at.get(link);
      if (port === undefined) continue;
      left.delete(link);
      let name = "?";
      try { name = fs.readFileSync(`/proc/${pid}/comm`, "utf8").trim(); } catch { /* it ended */ }
      out.set(port, (out.get(port) ?? new Map()).set(pid, name));
    }
  }
  for (const link of left) { const port = at.get(link)!; out.set(port, (out.get(port) ?? new Map()).set(0, "")); }
  return out;
}

async function byLsof(ports: number[]): Promise<Who> {
  const out: Who = new Map();
  try {
    const p = Bun.spawn(["lsof", "-nP", ...ports.map((x) => `-iTCP:${x}`), "-sTCP:LISTEN", "-Fpcn"], { stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 3000 });
    let pid = 0, name = "";
    for (const line of (await new Response(p.stdout).text()).split("\n")) {
      if (line[0] === "p") pid = Number(line.slice(1)); else if (line[0] === "c") name = line.slice(1);
      else if (line[0] === "n") { const port = Number(/:(\d+)$/.exec(line)?.[1]); if (ports.includes(port)) out.set(port, (out.get(port) ?? new Map()).set(pid, name)); }
    }
  } catch { /* without it, only whether someone answers */ }
  return out;
}

const answers = (port: number) => new Promise<boolean>((done) => {
  const s = net.createConnection({ host: "127.0.0.1", port }), end = (is: boolean) => { s.destroy(); done(is); };
  s.once("connect", () => end(true)); s.once("error", () => end(false)); s.setTimeout(500, () => end(false));
});
