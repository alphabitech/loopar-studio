/**
 * What Studio shows and what each key does. On the left, the Loopars of
 * this machine, with the apps of the one chosen; on the right, what is done
 * with it:
 *
 *   /analyze  the free checks, then a review of the code
 *   /repair   why it broke, and the change that fixes it
 *   /push     what changed, a commit and its push (no AI)
 *   /new      a new app, as a plan first
 *   words     a question about the app, or a change to it; what it needs and
 *             isn't there (entities) is planned first, then its code
 *   /install, /update, /start, /stop, /restart, /logs…  the Loopars themselves (loopars.ts)
 *
 * The work is done by its own process (engine/), apart from the servers and
 * from this terminal: with a server down it still helps, and it goes on when
 * this closes.
 */
import fs from "node:fs";
import path from "node:path";
import { appInfo, appNames, changedFiles, commit, nextVersion, push as pushApp, remoteOf, secretsIn, setVersion, versionsOf, versionState, whoPushes, type AppInfo, type ChangedFile, type VersionState, type Who } from "./engine/git.ts";
import { chosen, money, PRESETS, readConfig, spentThisMonth, writeConfig, type StudioConfig } from "./engine/settings.ts";
import { appDir, diffOf, lastUndo, MACHINE, undo, type FileDiff } from "./engine/files.ts";
import * as sessions from "./engine/session.ts";
import type { Session, Task } from "./engine/session.ts";
import { state } from "./ui/state.ts";
import { render } from "./ui/screen.ts";
import { notice, errText } from "./ui/notice.ts";
import { openWizard } from "./ui/wizard.ts";
import { quit } from "./ui/term.ts";
import { commandOf, here, hereKey, loadLoopars, loopars, LOOPAR_COMMANDS, moveLog, openLogs } from "./loopars.ts";

const APPS_EVERY_MS = 10_000;
/** Corrections of its own change before it is left to you. */
export const MAX_ATTEMPTS = 3;

export interface PushState {
  root: string;
  app: string;
  loading: boolean;
  files: (ChangedFile & { on: boolean })[];
  cursor: number;
  version: VersionState | null;
  bump: "none" | "patch" | "minor";
  message: string;
  who: Who | null;
  remote: string;
  secrets: string[];
  diff: FileDiff | null;
  whole: boolean;
  ahead: number;
  behind: number;
  /** What it is doing, or "" */
  busy: string;
  done: string[] | null;
  error: string;
}

export interface StudioState {
  /** The Loopar chosen, among loopars(). */
  at: number;
  /** Its apps. */
  apps: AppInfo[];
  /** 0: the Loopar itself; n: apps[n - 1]. */
  sel: number;
  appsScroll: number;
  focus: "work" | "apps";
  view: "home" | "session" | "push" | "history" | "logs";
  session: Session | null;
  /** The Loopar it is of, or MACHINE. */
  where: string;
  /** Findings chosen to be fixed. */
  picked: Set<number>;
  cursor: number;
  /** Lines up from the bottom while it works; down from the top once it is done. */
  scroll: number;
  maxScroll: number;
  push: PushState | null;
  history: Session[];
  /** The line at the bottom takes the keys. */
  typing: boolean;
  /** What is being written: a request, or the message of a commit. */
  field: "ask" | "message";
  input: string;
  asked: string[];
  askedAt: number | null;
  spent: number;
  config: StudioConfig;
  model: string;
  loaded: boolean;
}

const S: StudioState = {
  at: 0, apps: [], sel: 0, appsScroll: 0, focus: "apps", view: "home", session: null, where: "", picked: new Set(), cursor: 0, scroll: 0, maxScroll: 0,
  push: null, history: [], typing: false, field: "ask", input: "", asked: [], askedAt: null, spent: 0, config: readConfig(), model: "", loaded: false,
};
const P = () => S;

export const studioState = () => S;
/** The folder of the Loopar chosen. */
export const root = () => here()?.path || "";
export const selectedApp = (p = P()) => p.apps[p.sel - 1]?.name || null;
/** What is shown is under way. */
export const working = (p = P()) => p.session?.status === "running";
/** Something is under way in this Loopar, shown or not: one at a time. */
const busy = (p = P()) => working(p) || p.history.some((s) => s.status === "running");
const BUSY = "Something is under way here. Wait for it, or stop it (x).";

/** It is done and something waits for you. */
export function waitsForYou(p = P()) {
  const s = p?.session;
  return !!s && s.status === "done" && (!!s.changes?.length || !!s.plan || !!s.given?.to || !!s.findings?.some((f) => f.fix) || (s.applied && !!s.checks?.some((c) => !c.ok)));
}

const show = render;
export const say = (text: string, kind: "info" | "ok" | "error" = "info") => { state.message = text; state.messageKind = kind; render(); };

// ─── what is there ───────────────────────────────────────────────────────────

let appsAt = 0;
let reading = "";

export async function loadApps(force = false) {
  const at = root(), p = P();
  if (reading === at && !force || (!force && Date.now() - appsAt < APPS_EVERY_MS)) return;
  reading = at;
  appsAt = Date.now();
  try {
    const names = at ? appNames(at) : [];
    const next: AppInfo[] = [];
    // A few at a time: each asks git.
    for (let i = 0; i < names.length; i += 6) next.push(...await Promise.all(names.slice(i, i + 6).map((n) => appInfo(at, n))));
    if (root() !== at) return; // another was chosen meanwhile
    const chosenName = selectedApp(p);
    p.apps = next;
    p.sel = chosenName ? next.findIndex((a) => a.name === chosenName) + 1 : p.sel > next.length ? 0 : p.sel;
    p.loaded = true;
    p.history = at ? sessions.list(at) : [];
    readModel();
  } finally { if (reading === at) reading = ""; }
  show();
}

function readModel() {
  const p = P();
  p.config = readConfig();
  p.model = chosen(p.config)?.label || "";
  p.spent = spentThisMonth();
}

/** Apps whose last check failed: the newest session that checked each one. */
export function failing(): Map<string, number> {
  const seen = new Set<string>(), out = new Map<string, number>();
  for (const s of P().history) {
    if (!s.checks || seen.has(s.app)) continue;
    seen.add(s.app);
    const n = s.checks.filter((c) => !c.ok).reduce((sum, c) => sum + Math.max(1, c.problems.length), 0);
    if (n) out.set(s.app, n);
  }
  return out;
}

/** What was proposed while you were elsewhere, and is still the last thing of its app. */
export function proposed(): Session[] {
  const seen = new Set<string>();
  return P().history.filter((s) => { if (seen.has(s.app)) return false; seen.add(s.app); return s.status === "done" && (!!s.changes?.length || !!s.plan); });
}

let poll: ReturnType<typeof setInterval> | null = null;

/** The Loopar at `i`, and what goes on in it. */
export function choose(i: number, sel = 0) {
  const p = P(), all = loopars();
  p.at = Math.max(0, Math.min(all.length - 1, i));
  p.apps = []; p.sel = sel; p.loaded = false; p.push = null; p.session = null; p.view = "home"; p.input = ""; p.typing = false; p.focus = "apps"; p.scroll = 0;
  p.history = root() ? sessions.list(root()) : [];
  // Closed, or left, while it worked: it is where it was.
  const live = p.history.find((s) => s.status === "running");
  if (live) { p.session = live; p.where = root(); p.view = "session"; follow(); }
  readModel();
  render();
  void loadApps(true);
}

/** An install under way, or that ended with this closed. */
export function resume() {
  const live = sessions.list(MACHINE).find((s) => s.status === "running");
  if (live) { const p = P(); p.session = live; p.where = MACHINE; p.view = "session"; follow(); }
}

export function openStudio() {
  setInterval(() => { if (state.mode === "list") void loadApps(); }, APPS_EVERY_MS);
  choose(P().at);
  resume();
  render();
}

/** Read how the work goes until it ends. */
function follow() {
  poll ??= setInterval(() => {
    const p = P();
    // Left for another: it goes on, and says so when you are back.
    if (p.session?.status !== "running") { clearInterval(poll!); poll = null; return render(); }
    const now = sessions.read(p.where, p.session.id);
    if (now) p.session = now;
    if (now?.status !== "running") {
      clearInterval(poll!); poll = null; ended(p.session);
      // What it lacked is made: on with what was asked.
      const { given, app, id, status } = p.session;
      if (status === "done" && given?.goOn) return start("change", app, given.goOn, { after: id, title: `Now its code: ${given.ask}` });
    }
    render();
  }, 300);
}

function ended(s: Session) {
  const p = P();
  p.history = root() ? sessions.list(root()) : [];
  p.scroll = 0;
  p.cursor = 0;
  p.picked = new Set((s.findings || []).map((f, i) => (f.fix && f.level !== "low" ? i : -1)).filter((i) => i >= 0));
  // Its keys answer now, not the line below; what you were writing stays.
  if (waitsForYou(p) && !p.input) p.typing = false;
  state.message = ""; state.messageKind = "info";
  // It changed what there is.
  if (["install", "update-now"].includes(s.task)) {
    void loadLoopars(true);
    // The new one is the one chosen, behind what is told of it.
    const i = loopars().findIndex((l) => l.path === s.given?.dir);
    if (s.task === "install" && s.status === "done" && i >= 0) { p.at = i; p.sel = 0; p.apps = []; }
  }
  void loadApps(true);
}

// ─── starting work ───────────────────────────────────────────────────────────

const needsModel = (task: Task) => ["change", "repair", "new"].includes(task);

export function start(task: Task, app: string, text = "", more: Partial<Session> = {}) {
  const p = P();
  const where = task === "install" ? MACHINE : root();
  if (task === "install" ? working(p) : busy(p)) return say(BUSY, "error");
  if (needsModel(task) && !chosen()) { setUpModel(); return; }
  p.session = sessions.launch(where, sessions.create(where, { app, task, text, ...more }));
  p.where = where;
  p.view = "session";
  p.push = null;
  p.scroll = 0;
  p.focus = "work";
  p.typing = false;
  state.message = ""; state.messageKind = "info";
  const at = p.apps.findIndex((a) => a.name === app);
  if (at >= 0) p.sel = at + 1;
  follow();
  render();
}

export function stopWork() {
  const p = P();
  if (!working(p)) return say("Nothing is running.");
  if (p.session!.task === "update-now") return say("An update isn't left halfway: if something fails, it goes back by itself.");
  p.session = sessions.stop(p.where, p.session!.id);
}

export const COMMANDS: [command: string, what: string, cost: string][] = [
  ["/analyze", "Check an app and review its code", "AI at the end"],
  ["/repair", "Find why it broke and propose the fix", "uses AI"],
  ["/push", "See what changed, commit and push", "free"],
  ["/undo", "Put back Studio's last change", "free"],
  ["/new", "Make a new app: what it is for, in your words", "uses AI"],
  ["/history", "What it did before", ""],
  ["/model", "The model, its key and the monthly limit", ""],
];

/** What was typed: a command (`/repair gym it doesn't open`) or words about the chosen app. */
export function ask(raw = P().input) {
  const p = P();
  const text = raw.trim();
  if (!text) return render();
  p.asked = [...p.asked.filter((t) => t !== text), text].slice(-50);
  p.askedAt = null;
  p.input = "";
  const names = p.apps.map((a) => a.name);
  if (!root() && !/^\/(install|add|model)\b/.test(text)) { p.input = text; return say("There is no Loopar here yet: /install one, or /add <folder>.", "error"); }
  if (!text.startsWith("/")) {
    // Still talking of the app that isn't made yet.
    if (p.view === "session" && (p.session?.task === "new" || p.session?.plan)) return start("new", p.session.plan?.into || "", text, { after: p.session.id, ...(p.session.plan?.into ? { title: text } : {}) });
    const app = (p.view === "session" && p.session?.app) || selectedApp(p);
    if (!app) { p.input = text; return say("Choose an app first: ← and ↑↓, or a click on it.", "error"); }
    return start("change", app, text, { after: p.view === "session" ? p.session?.id : null });
  }
  const [, command, rest] = /^(\/\S*)\s*([\s\S]*)$/.exec(text)!;
  if (command === "/model") return setUpModel();
  if (command === "/history") return openHistory();
  if (command === "/new") return start("new", "", rest, { title: `/new ${rest}`.trim() });
  if (LOOPAR_COMMANDS.some(([c]) => c === command)) return commandOf(command, rest);
  if (!COMMANDS.some(([c]) => c === command)) return say(`There is no ${command}. There are: ${[...COMMANDS, ...LOOPAR_COMMANDS].map(([c]) => c).join(" ")}`, "error");
  // The longest first: an app's name may have spaces, or start like another's.
  const named = [...names].sort((a, b) => b.length - a.length).find((n) => rest.toLowerCase() === n.toLowerCase() || rest.toLowerCase().startsWith(`${n.toLowerCase()} `));
  const app = named || (p.view === "session" && p.session?.app) || selectedApp(p);
  const words = named ? rest.slice(named.length).trim() : rest;
  if (!app) { p.input = text; return say(`Which app? ${command} <app>, or choose it on the left.`, "error"); }
  if (command === "/push") return openPush(app);
  if (command === "/undo") return askUndo(app);
  return start(command.slice(1) as Task, app, words);
}

// ─── deciding on what it did ─────────────────────────────────────────────────

export function approve() {
  const s = P().session;
  if (s?.plan) return start("build", s.app, "", { after: s.id });
  if (s?.task === "update" && s.given?.to) return start("update-now", "", "", { given: s.given });
  if (!s?.changes?.length) return;
  start("apply", s.app, "", { after: s.id });
}

export function fixPicked() {
  const p = P(), s = p.session;
  const list = (s?.findings || []).map((f, i) => ({ f, i })).filter(({ i }) => p.picked.has(i));
  if (!s || !list.length) return say("Choose at least one (space).", "error");
  start("change", s.app, `Fix ${list.length > 1 ? "these" : "this"}, and nothing else:\n${list.map(({ f }) => `- ${f.title} (${f.file}${f.line ? `:${f.line}` : ""}): ${f.why}`).join("\n")}`, { after: s.id, title: `Fix: ${list.map(({ f }) => f.title).join(" · ")}` });
}

/** The checks fail after its change: it corrects it, a few times at most. */
export function correct() {
  const s = P().session;
  if (!s?.applied || !s.checks?.some((c) => !c.ok)) return;
  if (s.attempt + 1 >= MAX_ATTEMPTS) return say(`It tried ${MAX_ATTEMPTS} times. Undo it (u), or tell it what to do in your own words (Enter).`, "error");
  const failed = s.checks.filter((c) => !c.ok);
  start("change", s.app, `After your change these checks fail. Correct it:\n${failed.map((c) => `${c.name}: ${c.note}\n${c.problems.slice(0, 20).map((x) => `  ${x.file}:${x.line} ${x.text}`).join("\n")}${c.output ? `\n${c.output.slice(-1500)}` : ""}`).join("\n")}`, { after: s.id, attempt: s.attempt + 1, title: "Correct what the checks say" });
}

export function confirm(title: string, question: string, yesLabel: string, onYes: () => unknown) {
  state.mode = "confirm";
  state.confirm = { title, question, yesLabel, noLabel: " Cancel ", noColor: "gray", hint: "Y / Enter yes · N / Esc cancel", onYes };
  return render();
}

export function askUndo(app = P().session?.app || selectedApp()) {
  if (!app) return say("Which app? /undo <app>", "error");
  if (busy()) return say(BUSY, "error");
  const u = lastUndo(root(), app);
  if (!u) return say(`Studio has changed nothing to undo in ${app}.`);
  const when = new Date(u.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
  const files = u.changes.map((c) => path.relative(`apps/${app}`, c.path));
  const question = u.build?.part
    ? `Take back what Studio made in ${app} (${when}): ${u.build.part}? It leaves ${u.build.site}, and its folders are kept aside in backups/. If it has records already, nothing is touched.`
    : u.build
    ? `Take back ${app}, that Studio made (${when})? It is uninstalled from ${u.build.site}, and its folder is kept aside in backups/.`
    : `Put back ${files.length} file${files.length > 1 ? "s" : ""} of ${app} as before Studio's change of ${when}? ${files.slice(0, 6).join(", ")}${files.length > 6 ? "…" : ""}`;
  return confirm("Undo", question, " ⟲ Undo ", async () => {
    const at = root();
    say(`${app}: undoing…`);
    try { const back = await undo(at, app); goHome(); notice(u.build?.part ? `${app} is as it was before: ${u.build.part}. What was made is in backups/.` : u.build ? `${app} is out: its folder is in backups/.` : `${app}: ${back.length} file${back.length > 1 ? "s" : ""} back as before.`, "ok", "Undo"); }
    catch (e) { notice(errText(e), "error", "Undo"); }
    void loadApps(true);
    render();
  });
}

export function goHome() {
  const p = P();
  p.view = "home"; p.push = null; p.scroll = 0; p.typing = false; p.field = "ask"; p.input = ""; p.focus = "apps";
  p.session = null;
  p.history = root() ? sessions.list(root()) : [];
  render();
}

export function openHistory() {
  const p = P();
  p.history = root() ? sessions.list(root()) : [];
  p.view = "history"; p.cursor = 0; p.scroll = 0; p.typing = false; p.focus = "work";
  render();
}

function openSession(s: Session | undefined) {
  if (!s) return;
  const p = P();
  p.where = root();
  p.session = s; p.view = "session"; p.typing = false;
  p.sel = p.apps.findIndex((a) => a.name === s.app) + 1;
  if (s.status === "running") follow(); else ended(s);
  render();
}

// ─── the model ───────────────────────────────────────────────────────────────

const amount = (v: string) => (Number(v) > 0 && Number(v) <= 1000) || "An amount in dollars, like 15";
const price = (v: string) => (v !== "" && Number(v) >= 0) || "Dollars per million tokens, like 0.30";

export function setUpModel() {
  const config = readConfig();
  const finish = (next: StudioConfig) => {
    try { writeConfig(next); } catch (e) { notice(`It could not be saved: ${errText(e)}`, "error", "Model"); return render(); }
    void loadApps(true);
    notice(`${chosen(next)?.label} · up to ${money(next.monthly)} a month`, "ok", "Model");
    render();
  };
  const keyStep = (has: (d: any) => boolean) => ({ key: "apiKey", label: "its API key (paste it; empty keeps the one saved)", mask: true, value: "", validate: (v: string, d: any) => (v.length > 7 || (!v && has(d))) || "Paste the key of that provider" });
  const monthly = { key: "monthly", label: "at most, dollars a month", value: String(config.monthly), validate: amount };
  openWizard("Studio's model", [
    { key: "use", label: `model: ${[...Object.keys(PRESETS), "other"].join(" | ")}`, value: config.use || "pro", validate: (v: string) => !!PRESETS[v] || v === "other" || `One of: ${Object.keys(PRESETS).join(", ")}, other` },
    { ...keyStep((d) => d.use === "other" || !!config.keys[PRESETS[d.use]?.key]) },
    monthly,
  ], (d: any) => {
    if (d.use !== "other") {
      const { key } = PRESETS[d.use];
      return finish({ ...config, use: d.use, monthly: Number(d.monthly), keys: d.apiKey ? { ...config.keys, [key]: d.apiKey } : config.keys });
    }
    const o = config.other;
    openWizard("Another model", [
      { key: "label", label: "a name for it", value: o?.label || "", validate: (v: string) => !!v || "A name" },
      { key: "baseURL", label: "address of its API (OpenAI's format)", value: o?.baseURL || "", validate: (v: string) => /^https:\/\/\S+$|^http:\/\/(localhost|127\.0\.0\.1)[:/]\S*$/.test(v) || "https://…" },
      { key: "model", label: "the model's id", value: o?.model || "", validate: (v: string) => !!v || "As its provider calls it" },
      { key: "input", label: "price of what it reads (per million tokens)", value: o ? String(o.price.input) : "", validate: price },
      { key: "output", label: "price of what it writes (per million tokens)", value: o ? String(o.price.output) : "", validate: price },
    ], (x: any) => finish({
      ...config, use: "other", monthly: Number(d.monthly), keys: d.apiKey ? { ...config.keys, other: d.apiKey } : config.keys,
      other: { label: x.label, provider: x.label, key: "other", model: x.model, baseURL: x.baseURL, price: { input: Number(x.input), cached: Number(x.input), output: Number(x.output) } },
    }), { body: "Its prices are for the monthly limit: without them it can't be kept." });
    return undefined;
  }, { body: `${Object.entries(PRESETS).map(([k, m]) => `${k}: ${m.label}`).join(" · ")}. The key is saved in ~/.loopar, on this machine only. The provider receives the code it reads, never your records.` });
}

// ─── push ────────────────────────────────────────────────────────────────────

export function openPush(app: string) {
  const p = P();
  if (busy(p)) return say(BUSY, "error");
  if (here()?.about?.locked) return say("This server is in production: apps are pushed from where they are developed.", "error");
  const info = p.apps.find((a) => a.name === app);
  if (!info?.git) return say(`${app} has no repository yet: connect it in the desk, App Manager › Publish.`, "error");
  p.sel = p.apps.indexOf(info) + 1;
  p.view = "push"; p.scroll = 0; p.typing = false; p.focus = "work"; p.session = null;
  const done = p.history.find((s) => s.app === app && s.task === "apply" && s.applied);
  p.push = { root: root(), app, loading: true, files: [], cursor: 0, version: null, bump: "none", message: done?.summary || "", who: null, remote: "", secrets: [], diff: null, whole: false, ahead: 0, behind: 0, busy: "", done: null, error: "" };
  state.message = "";
  render();
  void readPush(p.push);
}

async function readPush(q: PushState) {
  try {
    const [files, info, remote] = await Promise.all([changedFiles(q.root, q.app), appInfo(q.root, q.app), remoteOf(q.root, q.app)]);
    // New files that look like notes or leftovers aren't chosen for you.
    q.files = files.map((f) => ({ ...f, on: !(f.untracked && !/\.(ts|tsx|js|jsx|css|json|md|svg|png|jpe?g|webp|gif|woff2?)$/i.test(f.path)) && !/(^|\/)(\.DS_Store|\.env.*)$/.test(f.path) }));
    q.ahead = info.ahead; q.behind = info.behind; q.remote = remote;
    q.version = await versionState(q.root, q.app, files);
    // Sites only migrate an entity with a new version.
    if (q.version.entities && q.version.current === q.version.committed) q.bump = "minor";
    if (!files.length) q.message = "";
    q.loading = false;
    show();
    await Promise.all([loadDiff(q), whoPushes(q.root, q.app).then((w) => { q.who = w; }), secretsIn(q.root, q.app, files.map((f) => f.path)).then((s) => { q.secrets = s; })]);
  } catch (e) { q.loading = false; q.error = errText(e); }
  show();
}

async function loadDiff(q: PushState) {
  const f = q.files[q.cursor];
  q.diff = null;
  if (!f) return;
  if (!/\.(ts|tsx|js|jsx|css|json|md|txt|html|ya?ml|sh)$/i.test(f.path)) return;
  const v = await versionsOf(q.root, q.app, f.path);
  if (q.files[q.cursor] !== f) return; // moved on meanwhile
  q.diff = { ...diffOf({ path: f.path, before: v.before, after: v.after }) };
  show();
}

export function movePush(d: number) {
  const q = P().push;
  if (!q?.files.length) return;
  q.cursor = Math.max(0, Math.min(q.files.length - 1, q.cursor + d));
  P().scroll = 0;
  void loadDiff(q);
  render();
}

export function togglePush(i = P().push?.cursor ?? 0) {
  const q = P().push;
  if (!q?.files[i] || q.busy) return;
  q.files[i].on = !q.files[i].on;
  render();
}

export function cycleVersion() {
  const q = P().push;
  if (!q || q.busy || !nextVersion(q.version?.current || "", "patch")) return;
  q.bump = q.bump === "none" ? "patch" : q.bump === "patch" ? "minor" : "none";
  render();
}

export const versionNext = (q: PushState) => (q.bump === "none" ? null : nextVersion(q.version?.current || "", q.bump));

export function editMessage() {
  const p = P();
  if (!p.push || p.push.busy) return;
  p.field = "message"; p.input = p.push.message; p.typing = true; p.focus = "work";
  render();
}

export async function suggest() {
  const q = P().push;
  if (!q || q.busy) return;
  const files = q.files.filter((f) => f.on).map((f) => f.path);
  if (!files.length) return say("Choose at least one file (space).", "error");
  if (!chosen()) return setUpModel();
  if (q.secrets.length) return say("There seem to be keys in what changed: it isn't sent to an AI.", "error");
  q.busy = "asking for a message";
  render();
  try {
    const { suggestMessage } = await import("./engine/tasks.ts");
    const r = await suggestMessage(q.root, q.app, files);
    q.message = r.message;
    say(`suggested for ${money(r.cost)}`, "ok");
  } catch (e) { q.error = errText(e); }
  q.busy = "";
  P().spent = spentThisMonth();
  show();
}

/** Commit what is chosen (and push it, unless `only`); without files to commit, push what waits. */
export function sendPush(only = false) {
  const p = P(), q = p.push;
  if (!q || q.busy || q.loading || q.done) return;
  const files = q.files.filter((f) => f.on);
  if (!files.length && (only || !q.ahead)) return say(q.files.length ? "Choose at least one file (space)." : "There is nothing to commit or push.", "error");
  if (!only && q.behind) return say(`The repository has ${q.behind} commit${q.behind > 1 ? "s" : ""} you don't have: pull first (App Manager). You can commit now (c) and push later.`, "error");
  if (!only && !q.remote) return say("It has no remote repository: connect it in the desk, App Manager › Publish.", "error");
  if (files.length && !q.message.trim()) { editMessage(); return say("What changes? Write the message; Enter keeps it."); }
  const risky = q.secrets.filter((s) => files.some((f) => s.startsWith(`${f.path}:`)));
  const go = () => { void doPush(q, files.map((f) => f.path), only); };
  if (risky.length) return confirm("There seem to be keys", `${risky.join(" · ")}. A key in a repository can be read by whoever gets to it, and stays in its history. Commit it anyway?`, " Commit it anyway ", go);
  return go();
}

async function doPush(q: PushState, files: string[], only: boolean) {
  const done: string[] = [];
  const installer = path.join(appDir(q.root, q.app), "installer.json");
  const next = files.length ? versionNext(q) : null;
  let before: string | null = null;
  q.error = "";
  try {
    q.who ??= await whoPushes(q.root, q.app);
    if (files.length) {
      q.busy = "committing"; render();
      if (next) { before = fs.readFileSync(installer, "utf8"); setVersion(q.root, q.app, next); }
      const list = next && !files.includes("installer.json") ? [...files, "installer.json"] : files;
      const { sha, tag } = await commit(q.root, q.app, { files: list, message: q.message, who: q.who });
      before = null;
      done.push(`Commit ${sha} · ${q.message}`);
      if (tag) done.push(`Version ${tag}`);
    }
    if (!only) {
      q.busy = `pushing${q.who.by === "loopar" ? ` with ${q.who.account}` : ""}`; render();
      await pushApp(q.root, q.app, q.who);
      done.push(`Pushed to ${q.remote.replace(/^https:\/\//, "").replace(/\.git$/, "")}`);
    }
    q.done = done;
  } catch (e) {
    // The version goes back with the commit that didn't happen.
    if (before !== null) fs.writeFileSync(installer, before);
    q.error = errText(e);
    if (done.length) { q.done = done; q.files = []; }
  }
  q.busy = "";
  await loadApps(true);
  render();
}

// ─── keys ────────────────────────────────────────────────────────────────────

/** Up and down the left: the Loopars, and between them the apps of the one chosen. */
export function moveApp(d: number) {
  const p = P();
  if (p.push?.busy) return;
  const to = p.sel + d;
  if (to < 0) { if (p.at > 0) choose(p.at - 1); return; }
  if (to > p.apps.length) { if (p.at < loopars().length - 1) choose(p.at + 1); return; }
  p.sel = to;
  p.focus = "apps"; p.typing = false;
  if (p.view !== "home") goHome();
  // What this app has under way.
  const live = p.history.find((s) => s.status === "running" && s.app === selectedApp(p));
  if (live) openSession(live);
  render();
}

/** A click: on an app, to say what to do with it. */
export function pickApp(i: number) {
  const p = P();
  if (i < 0 || i > p.apps.length || p.push?.busy) return;
  moveApp(i - p.sel);
  if (i && p.view === "home") { p.focus = "work"; p.typing = true; }
  render();
}

export function scrollStudio(d: number) {
  const p = P();
  if (p.view === "logs") return moveLog(d);
  p.scroll = Math.max(0, Math.min(p.maxScroll, d === Infinity ? p.maxScroll : d === -Infinity ? 0 : p.scroll + d));
  render();
}

function typed(ch: string | null, seq: string): boolean {
  const p = P();
  if (ch === "\r") {
    if (p.field === "message") {
      if (p.push) p.push.message = p.input.trim();
      p.field = "ask"; p.input = ""; p.typing = false;
      state.message = "";
      render();
      return true;
    }
    if (!p.input.trim()) { p.typing = false; if (p.view === "home") p.focus = "apps"; render(); return true; }
    ask();
    return true;
  }
  if (ch === "\x7f" || ch === "\b") { p.input = [...p.input].slice(0, -1).join(""); render(); return true; }
  if (seq === "\x1b") {
    if (p.field === "message") { p.field = "ask"; p.input = ""; p.typing = false; }
    else if (p.input) p.input = "";
    else { p.typing = false; if (p.view === "home") p.focus = "apps"; }
    render();
    return true;
  }
  if ((seq === "\x1b[A" || seq === "\x1b[B") && p.field === "ask" && p.asked.length) {
    const up = seq === "\x1b[A";
    let i = p.askedAt === null ? (up ? p.asked.length - 1 : null) : p.askedAt + (up ? -1 : 1);
    if (i !== null && i >= p.asked.length) i = null;
    p.askedAt = i === null ? null : Math.max(0, i);
    p.input = p.askedAt === null ? "" : p.asked[p.askedAt];
    render();
    return true;
  }
  // Any letter of any language: it is written to be read.
  if (ch && ch >= " " && ch !== "\x7f" && !/[\u0080-\u009f]/.test(ch)) { p.input += ch; p.askedAt = null; p.focus = "work"; render(); return true; }
  return false;
}

/** Pasted text: only where something is being written. */
export function pasted(text: string) {
  const p = P();
  if (!p.typing) return false;
  p.input += text;
  render();
  return true;
}

/** A key in this section. Returns false for the ones it doesn't use. */
export function studioKey(ch: string | null, seq: string): boolean {
  const p = P();
  if (ch === "\x03") { quit(); return true; }
  if (seq === "\x1b[5~") { scrollStudio(-10); return true; }
  if (seq === "\x1b[6~") { scrollStudio(10); return true; }
  if (seq === "\x1b[15~") { void loadLoopars(true); void loadApps(true); if (p.push && !p.push.busy) openPush(p.push.app); return true; }
  // The left: with nothing being written.
  if (ch === "\t") { p.focus = p.focus === "apps" ? "work" : "apps"; if (p.view === "home") p.typing = p.focus === "work"; render(); return true; }
  if (seq === "\x1b[D" && !p.input) { p.focus = "apps"; if (p.field === "ask") p.typing = false; render(); return true; }
  if (seq === "\x1b[C" && !p.typing) { p.focus = "work"; if (p.view === "home") p.typing = true; render(); return true; }
  if (p.focus === "apps") {
    if (seq === "\x1b[A") { moveApp(-1); return true; }
    if (seq === "\x1b[B") { moveApp(1); return true; }
    if (p.view === "home") {
      if (ch === "\r") { p.focus = "work"; p.typing = true; render(); return true; }
      if (ch === "/") { p.focus = "work"; p.typing = true; p.input = "/"; render(); return true; }
      const k = ch?.toLowerCase() || "";
      if (k === "m") { setUpModel(); return true; }
      if (k === "h") { openHistory(); return true; }
      if (k === "p" && selectedApp(p)) { openPush(selectedApp(p)!); return true; }
      return hereKey(k);
    }
    if (ch === "\r" || seq === "\x1b") { p.focus = "work"; if (seq === "\x1b") goHome(); render(); return true; }
  }
  if (p.typing) return typed(ch, seq);

  // Something to decide, or to look at: the letters are its keys.
  const key = ch?.toLowerCase();
  const write = (text = "") => { p.typing = true; p.field = "ask"; p.input = text; p.focus = "work"; render(); return true; };
  if (ch === "/") return write("/");
  if (working(p)) {
    if (key === "x") { stopWork(); return true; }
    if (seq === "\x1b") { goHome(); return true; }
    if (seq === "\x1b[A") { scrollStudio(-1); return true; }
    if (seq === "\x1b[B") { scrollStudio(1); return true; }
    return false;
  }
  if (key === "m") { setUpModel(); return true; }
  if (key === "h" && p.view !== "history") { openHistory(); return true; }

  if (p.view === "logs") {
    if (seq === "\x1b" || key === "l") { goHome(); return true; }
    if (seq === "\x1b[A" || seq === "\x1b[B") { moveLog(seq === "\x1b[A" ? -1 : 1); return true; }
    if (seq === "\x1b[F" || key === "f") { moveLog(Infinity); return true; }
    return hereKey(key || "");
  }

  if (p.view === "history") {
    if (seq === "\x1b") { goHome(); return true; }
    if (seq === "\x1b[A" || seq === "\x1b[B") { p.cursor = Math.max(0, Math.min(p.history.length - 1, p.cursor + (seq === "\x1b[A" ? -1 : 1))); render(); return true; }
    if (ch === "\r") { openSession(p.history[p.cursor]); return true; }
    return false;
  }

  if (p.view === "push") {
    const q = p.push;
    if (seq === "\x1b") { if (!q?.busy) goHome(); return true; }
    if (!q || q.busy) return true;
    if (q.done) { if (key === "y" && q.error) { openPush(q.app); return true; } if (ch === "\r") { goHome(); return true; } return false; }
    if (seq === "\x1b[A") { movePush(-1); return true; }
    if (seq === "\x1b[B") { movePush(1); return true; }
    if (ch === " ") { togglePush(); return true; }
    if (ch === "\r") { q.whole = !q.whole; p.scroll = 0; render(); return true; }
    if (key === "y") { sendPush(); return true; }
    if (key === "c") { sendPush(true); return true; }
    if (key === "e") { editMessage(); return true; }
    if (key === "v") { cycleVersion(); return true; }
    if (key === "s") { void suggest(); return true; }
    return false;
  }

  const s = p.session;
  if (seq === "\x1b") { goHome(); return true; }
  if (ch === "\r" || key === "e") return write();
  if (!s) return false;
  if (s.findings?.length && !s.changes) {
    if (seq === "\x1b[A" || seq === "\x1b[B") { p.cursor = Math.max(0, Math.min(s.findings.length - 1, p.cursor + (seq === "\x1b[A" ? -1 : 1))); render(); return true; }
    if (ch === " ") { toggleFinding(); return true; }
    if (key === "f") { fixPicked(); return true; }
  }
  if (seq === "\x1b[A") { scrollStudio(-1); return true; }
  if (seq === "\x1b[B") { scrollStudio(1); return true; }
  if (key === "y" && (s.changes?.length || s.plan || s.given?.to)) { approve(); return true; }
  if (key === "f" && s.applied) { correct(); return true; }
  if (key === "u" && s.applied) { askUndo(s.app); return true; }
  if (key === "p" && s.applied) { openPush(s.app); return true; }
  if (key === "l") { openLogs(); return true; }
  if (key === "o" && s.task === "install") return hereKey("o");
  return false;
}

export function toggleFinding(i = P().cursor) {
  const p = P(), f = p.session?.findings?.[i];
  if (!f) return;
  p.cursor = i;
  if (!f.fix) return say("That one isn't for Studio to fix: it takes a decision of yours, or a change outside this app.");
  if (p.picked.has(i)) p.picked.delete(i); else p.picked.add(i);
  render();
}

export const STUDIO_BUTTONS: Record<string, () => unknown> = {
  "studio-model": setUpModel,
  ...Object.fromEntries(["s", "x", "r", "o", "t", "l", "i", "n", "u", "a", "d"].map((k) => [`here-${k}`, () => hereKey(k)])),
  "studio-history": openHistory,
  "studio-home": goHome,
  "studio-stop": stopWork,
  "studio-approve": approve,
  "studio-write": () => { const p = P(); p.typing = true; p.field = "ask"; p.input = ""; render(); },
  "studio-fix": fixPicked,
  "studio-correct": correct,
  "studio-undo": () => askUndo(),
  "studio-push": () => openPush(P().session!.app),
  "studio-push-again": () => openPush(P().push!.app),
  "push-send": () => sendPush(),
  "push-commit": () => sendPush(true),
  "push-message": editMessage,
  "push-version": cycleVersion,
  "push-suggest": suggest,
};
