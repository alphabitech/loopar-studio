/**
 * The Loopars of this machine: which there are, how each one is, and what is
 * done with them as a whole (start, stop, install another, bring one up to
 * date). What is done with their apps is in work.ts.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import type { About, SupervisorStats } from "./loopar/contract.ts";
import { forgetInstance, isLoopar, noteInstance, readInstances } from "./loopar/instances.ts";
import { readTail } from "./lib/read-tail.ts";
import { state } from "./ui/state.ts";
import { render } from "./ui/screen.ts";
import { notice, errText } from "./ui/notice.ts";
import { openWizard } from "./ui/wizard.ts";
import { openUrl } from "./ui/open-url.ts";
import { enterScreen, exitScreen } from "./ui/term.ts";
import { repoInfo } from "./engine/git.ts";
import { about, BUN, bunHere, cleanEnv, CORE, logFiles, portFree, power, runtime, stats, type Proc } from "./engine/loopar.ts";
import { studioState, choose, confirm, root, say, start } from "./work.ts";

export interface Here {
  path: string;
  /** Its folder's name, with the one above when two are called the same. */
  name: string;
  about: About | null;
  stats: SupervisorStats | null;
  /** Of the framework's own repository. */
  repo: { changed: number; behind: number; branch: string | null } | null;
  /** Why it can't be asked. */
  error: string;
  gone: boolean;
  /** "starting", "stopping"… */
  busy: string;
  /** Its server has been asked about. */
  seen: boolean;
}

const ABOUT_EVERY = 20_000;
const STATS_EVERY = 2500;

let all: Here[] = [];
export const loopars = () => all;
export const here = (): Here | null => all[studioState().at] ?? null;
export const core = (l: Here | null): Proc | null => l?.stats?.processes.find((p) => p.name === CORE) ?? null;
export const isUp = (l: Here | null) => core(l)?.status === "online";

/** The list, as it is on disk; what was known of each stays. */
export function readList() {
  const chosen = here()?.path;
  const paths = readInstances().map((i) => i.path);
  const named = (p: string) => (paths.filter((x) => path.basename(x) === path.basename(p)).length > 1 ? path.join(path.basename(path.dirname(p)), path.basename(p)) : path.basename(p));
  all = paths.map((p) => ({ ...(all.find((l) => l.path === p) ?? { about: null, stats: null, repo: null, error: "", busy: "", seen: false }), path: p, name: named(p), gone: !isLoopar(p) }));
  const at = all.findIndex((l) => l.path === chosen);
  if (at >= 0) studioState().at = at;
  else if (studioState().at >= all.length) studioState().at = Math.max(0, all.length - 1);
}

let asking = false;
export async function loadLoopars(force = false) {
  if (asking && !force) return;
  asking = true;
  readList();
  try {
    await Promise.all(all.filter((l) => !l.gone).map(async (l) => {
      try { l.about = await about(l.path); l.error = l.about.contract ? "" : "older than Studio: /update it"; }
      catch (e) { l.error = errText(e); }
      const r = await repoInfo(l.path, { tracked: true }).catch(() => null);
      l.repo = r?.git ? r : null;
    }));
  } finally { asking = false; }
  render();
}

async function loadStats() {
  await Promise.all(all.filter((l) => !l.gone).map(async (l) => { l.stats = await stats(l.path); l.seen = true; }));
  render();
}

export function watchLoopars() {
  setInterval(() => { if (state.mode === "list") void loadLoopars(); }, ABOUT_EVERY);
  setInterval(() => void loadStats(), STATS_EVERY);
  void loadLoopars();
  void loadStats();
}

/** Two servers can't have the same port, nor two the front door of the machine. */
export function clashes(l: Here): string[] {
  const out: string[] = [];
  if (!l.about) return out;
  for (const o of all) {
    if (o === l || !o.about || !isUp(o)) continue;
    if (o.about.port === l.about.port) out.push(`${o.name} is using port ${l.about.port}: this one needs another ("port" in config/core.json).`);
    else if (l.about.edge && o.about.edge?.http === l.about.edge.http) out.push(`${o.name} has the machine's port ${l.about.edge.http}: this one answers only on ${l.about.port}.`);
  }
  return out;
}

// ─── what is done with one ───────────────────────────────────────────────────

const DOING = { start: "starting", stop: "stopping", restart: "restarting" };

async function turn(l: Here, what: keyof typeof DOING) {
  if (l.busy) return say(`${l.name} is ${l.busy}.`);
  l.busy = DOING[what];
  say(`${l.name}: ${l.busy}…`);
  try {
    await power(l.path, what);
    say(`${l.name}: ${what === "stop" ? "stopped" : "running"}`, "ok");
  } catch (e) { notice(errText(e), "error", l.name); }
  l.busy = "";
  await loadStats();
}

/** Its own terminal: tenants, backups, tests… This one waits behind. */
function terminal(l: Here) {
  let failed = "";
  exitScreen();
  process.stdin.setRawMode(false);
  try {
    const { error, status } = spawnSync(runtime(), ["run", "start"], { cwd: l.path, stdio: "inherit", env: cleanEnv() });
    if (error || status) failed = error?.message || `it ended with ${status}`;
  } catch (e) { failed = errText(e); }
  process.stdin.setRawMode(true);
  enterScreen();
  if (failed) notice(failed, "error", `The terminal of ${l.name}`);
  void loadLoopars();
  void loadStats();
  render();
}

async function open(l: Here, site = "") {
  const sites = l.about?.sites ?? [];
  const s = site ? sites.find((x) => x.name === site) : sites.find((x) => x.on && x.controlPlane) ?? sites.find((x) => x.on);
  if (!s) return say(site ? `${l.name} has no site ${site}. It has: ${sites.map((x) => x.name).join(", ") || "none"}` : `${l.name} has no site that is on.`, "error");
  if (await openUrl(s.url)) say(`opening ${s.url}`, "ok"); else { notice(`No browser can be opened from here. The address is ${s.url}`, "warn", s.name); render(); }
}

const folder = (v: string) => path.resolve(v.replace(/^~(?=\/|$)/, os.homedir()));

function add(given = "") {
  const done = (v: string) => {
    const dir = folder(v);
    if (!isLoopar(dir)) return say(`There is no Loopar in ${dir}.`, "error");
    noteInstance(dir);
    readList();
    choose(all.findIndex((l) => l.path === fs.realpathSync(dir)));
    void loadLoopars(true);
    say(`${path.basename(dir)} is in the list`, "ok");
  };
  if (given) return done(given);
  return openWizard("Add a Loopar", [{ key: "dir", label: "its folder", value: "~/", validate: (v: string) => isLoopar(folder(v)) || "There is no Loopar there" }], (d: any) => done(d.dir), { submitLabel: " ✓ Add ", body: "One that is on this machine already. Each one adds itself when its server starts." });
}

function forget(l: Here) {
  return confirm("Take off the list", `${l.name} (${l.path}) leaves this list. Nothing of it is deleted or stopped; it comes back when its server starts.`, " Take it off ", () => { forgetInstance(l.path); readList(); choose(Math.max(0, studioState().at - 1)); say(`${l.name} is off the list`, "ok"); });
}

function freePort() {
  const used = new Set(all.map((l) => l.about?.port));
  let port = 3000;
  while (used.has(port) || !portFree(port)) port++;
  return port;
}

export async function askInstall(given = "") {
  // Its port, and who has the machine's 80, depend on what the others have: just opened, that isn't known yet.
  if (all.some((l) => !l.gone && !l.about && !l.error)) {
    say("Seeing which ports the others have…");
    await loadLoopars(true);
    if (state.mode !== "list") return;
    say("");
  }
  let n = 1;
  const named = () => path.join(os.homedir(), n === 1 ? "loopar" : `loopar-${n}`);
  while (fs.existsSync(named())) n++;
  const door = all.some((l) => l.about?.edge);
  const bun = bunHere();
  const first = !bun ? " Bun, which Loopar runs on, isn't here: it is installed first, with its own installer." : bun.old ? ` Bun ${bun.version} is here and Loopar needs ${BUN}: it is brought up to date first, with its own installer.` : "";
  openWizard("Install a Loopar", [
    { key: "dir", label: "in which folder", value: given || named().replace(os.homedir(), "~"), validate: (v: string) => { const d = folder(v); return (!fs.existsSync(d) || !fs.readdirSync(d).length) || "That folder has something inside"; } },
    { key: "port", label: "its port", value: String(freePort()), validate: (v: string) => { const p = Number(v); const who = all.find((l) => l.about?.port === p); if (!Number.isInteger(p) || p < 1024 || p > 65535) return "From 1024 to 65535"; return who ? `${who.name} has that one` : portFree(p) || "Another program is using that one"; } },
  ], (d: any) => start("install", "", "", { title: `/install ${d.dir}`, given: { dir: folder(d.dir), port: Number(d.port), edge: !door } }),
  { submitLabel: " ⬇ Install ", body: `It is brought with git, with what it uses, and started. It takes a few minutes.${first}${door ? " Another Loopar has the machine's port 80, so this one answers on its own port." : ""}` });
}

export const LOOPAR_COMMANDS: [command: string, what: string, cost: string][] = [
  ["/start", "Start its server", ""], ["/stop", "Stop its server", ""], ["/restart", "Restart its server", ""],
  ["/open", "Open a site in the browser", ""], ["/logs", "What its server says", ""], ["/terminal", "Its own terminal: tenants, backups, tests", ""],
  ["/update", "Bring this Loopar up to date", "free"], ["/install", "Install another Loopar", "free"],
  ["/add", "Add one that is on this machine already", ""], ["/forget", "Take it off this list", ""],
];

export function commandOf(command: string, rest: string): unknown {
  if (command === "/install") return askInstall(rest);
  if (command === "/add") return add(rest);
  const l = here();
  if (!l) return say("There is no Loopar here yet.", "error");
  if (command === "/forget") return forget(l);
  if (l.gone) return say(`${l.path} isn't there any more: /forget it, or /add where it is now.`, "error");
  switch (command) {
    case "/start": return isUp(l) ? say(`${l.name} is running already.`) : turn(l, "start");
    case "/stop": return !core(l) || core(l)!.status === "stopped" ? say(`${l.name} is stopped already.`) : confirm("Stop", `Stop ${l.name}? Its sites won't answer until it is started again.`, " ■ Stop ", () => turn(l, "stop"));
    case "/restart": return l.about?.mode === "production" ? confirm("Restart", `Restart ${l.name}, that is in production?`, " ↻ Restart ", () => turn(l, "restart")) : turn(l, "restart");
    case "/open": return open(l, rest);
    case "/logs": return openLogs();
    case "/terminal": return terminal(l);
    case "/update": return start("update", "", "", { title: "/update" });
  }
}

const KEYS: Record<string, string> = { s: "/start", x: "/stop", r: "/restart", o: "/open", t: "/terminal", l: "/logs", i: "/install", u: "/update", a: "/add", d: "/forget" };

/** A letter with the left side chosen. */
export function hereKey(k: string): boolean {
  if (k === "n") { const p = studioState(); if (!root()) return false; p.view = "home"; p.focus = "work"; p.typing = true; p.input = "/new "; render(); return true; }
  if (!KEYS[k]) return false;
  commandOf(KEYS[k], "");
  return true;
}

// ─── its log ─────────────────────────────────────────────────────────────────

export interface LogLine { text: string; err: boolean; at: string }
let lines: LogLine[] = [];
let tail: ReturnType<typeof setInterval> | null = null;
/** Lines up from the end; 0 follows it. */
let up = 0;
export const logState = () => ({ lines, up });

const STAMP = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.\d{3}/;

/** Both files, in the order things happened: a line without its time goes with the one before. */
export function mergeLogs(out: string[], err: string[]): LogLine[] {
  const read = (list: string[], isErr: boolean) => { let at = ""; return list.map((raw) => { const m = STAMP.exec(raw); if (m) at = m[0]; return { at, err: isErr, text: m ? raw.slice(m[0].length + 2) : raw }; }); };
  return [...read(out, false), ...read(err, true)].map((l, i) => ({ l, i })).sort((a, b) => (a.l.at < b.l.at ? -1 : a.l.at > b.l.at ? 1 : a.i - b.i)).map(({ l }) => l);
}

function readLog() {
  const l = here();
  if (!l || studioState().view !== "logs") { if (tail) clearInterval(tail); tail = null; return; }
  const f = logFiles(l.path);
  const next = mergeLogs(readTail(f.out, 256 * 1024) || [], readTail(f.err, 128 * 1024) || []).slice(-3000);
  // Looking further up: it stays where it is.
  if (up && next.length > lines.length) up += next.length - lines.length;
  lines = next;
  render();
}

export function openLogs() {
  const p = studioState();
  if (!here()) return;
  p.view = "logs"; p.focus = "work"; p.typing = false;
  lines = []; up = 0;
  tail ??= setInterval(readLog, 1000);
  readLog();
}

export function moveLog(d: number) {
  up = d === Infinity ? 0 : Math.max(0, Math.min(Math.max(0, lines.length - 5), up - d));
  render();
}

