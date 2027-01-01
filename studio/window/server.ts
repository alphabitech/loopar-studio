/**
 * The window: a page of this machine. This
 * server only shows and starts it; who does it is engine/. It answers to the
 * page it opened and to nobody else: only on 127.0.0.1, with a cookie that a
 * key of one use gives, and never to a page of another origin.
 */
import fs from "node:fs";
import path from "node:path";
import { attach, attachedBy, fileOf } from "../engine/attached.ts";
import { inside, keep, listed, make, move, open, searchIn, takeAway } from "../engine/browse.ts";
import { asked, commands, extensions } from "../engine/extensions.ts";
import { coreShut, diffOf, FRAMEWORK, lastUndo, MACHINE, STUDIO, undo, whole } from "../engine/files.ts";
import { approved, correcting, fixing, ranCommand, reply, stronger, waits, type Next } from "../engine/flow.ts";
import { appInfo, appNames, nextVersion, repoInfo, reposOf, secretsIn, versionsOf, whoPushes, type AppInfo } from "../engine/git.ts";
import { about, aboutFiles, call, CORE, logFiles, power, stats } from "../engine/loopar.ts";
import { badFolder, badPort, clashing, folder, freePort, nameIn, newFolder, short } from "../engine/machine.ts";
import { prepare, refusal, send, type Send } from "../engine/push.ts";
import * as sessions from "../engine/session.ts";
import type { Session, Task } from "../engine/session.ts";
import { tryModel } from "../engine/chat.ts";
import { dropModel, modelInfo, saveModel, setKey, setModel } from "../engine/model.ts";
import { reviewerLabel } from "../engine/review.ts";
import { release, releasing, suggestNotes } from "../engine/release.ts";
import { inherited, labelOf, mayAsk, usedIn } from "../engine/ladder.ts";
import { chosen, readConfig, ready, spentThisMonth, usual } from "../engine/settings.ts";
import { knew } from "../engine/talk.ts";
import { projectState } from "../engine/state.ts";
import { check, serverErrors, suggestMessage } from "../engine/tasks.ts";
import { empty, putBack, trashed } from "../engine/trash.ts";
import { readTail } from "../lib/read-tail.ts";
import { forgetInstance, home, isLoopar, isStudio, noteInstance, noteStudio, readInstances, studioSource } from "../loopar/instances.ts";
import type { About, SupervisorStats } from "../loopar/contract.ts";
import { asset } from "./assets.ts";
import { build, keepPorts, lastPorts, onPort, windowFile } from "./where.ts";
import { closeTerminal, closeTerminals, hasTerminal, isRunning, openTerminal, socket, terminals, watched, type Seat } from "./terminals.ts";
import { startPreview } from "./preview.ts";
import pkg from "../../package.json" with { type: "json" };

/** Minutes without a page open, awake ones, and it ends; the work under way doesn't. */
const IDLE = 120;

class No extends Error { declare status: number; declare code?: string; constructor(message: string, status = 400, code?: string) { super(message); this.status = status; if (code) this.code = code; } }

// ─── the Loopars ─────────────────────────────────────────────────────────────

interface Known { about: About | null; error: string; aboutAt: number; stats: SupervisorStats | null; statsAt: number; repo: Omit<AppInfo, "name" | "version"> | null; busy: string; asking: Promise<void> | null }
const known = new Map<string, Known>();
/** The Loopars and, where Studio is worked on, its own folder. */
const paths = () => { const own = studioSource(); return [...readInstances().map((i) => i.path), ...(own ? [own] : [])]; };
const here = (p: string) => isLoopar(p) || isStudio(p);

async function look(root: string, fresh = false) {
  const k = known.get(root) ?? { about: null, error: "", aboutAt: 0, stats: null, statsAt: 0, repo: null, busy: "", asking: null };
  known.set(root, k);
  const now = Date.now(), jobs: Promise<void>[] = [];
  if (fresh || now - k.statsAt > 2000) { k.statsAt = now; jobs.push(stats(root).then((s) => { k.stats = s; })); }
  if (fresh || now - k.aboutAt > 45_000) {
    k.aboutAt = now;
    k.asking = Promise.all([about(root), repoInfo(root, { tracked: true })]).then(([a, r]) => { k.about = a; k.repo = r.git ? r : null; k.error = a.contract ? "" : "Older than Studio: bring it up to date."; }, (e) => { k.error = String(e?.message || e); }).finally(() => { k.asking = null; });
  }
  // What is known already is told at once and, the first time, what its files say: asking each one takes a second.
  if (!k.about && !isStudio(root)) k.about = aboutFiles(root);
  if (k.asking && (fresh || !k.about)) jobs.push(k.asking);
  await Promise.all(jobs);
  return k;
}

const core = (k: Known) => k.stats?.processes.find((p) => p.name === CORE) ?? null;

async function everyOne() {
  const all = paths();
  const seen = await Promise.all(all.map(async (p) => ({ p, gone: !here(p), k: here(p) ? await look(p).catch(() => known.get(p)!) : null })));
  const ones = seen.map(({ p, k }) => ({ name: nameIn(all, p), about: k?.about ?? null, up: !!k && core(k)?.status === "online" }));
  return seen.map(({ p, gone, k }, i) => ({
    path: p, name: ones[i]!.name, folder: short(p), gone, error: k?.error || "", busy: k?.busy || "",
    version: k?.about?.version ?? "", mode: k?.about?.mode ?? null, locked: !!k?.about?.locked, port: k?.about?.port ?? null, sites: k?.about?.sites ?? [],
    server: k && core(k) ? { status: core(k)!.status, since: core(k)!.startedAt, crashes: core(k)!.crashes, cpu: core(k)!.cpu, rss: core(k)!.rss } : null,
    behind: k?.repo?.behind ?? 0, coreShut: gone || isStudio(p) ? "" : coreShut(p),
    clashes: k ? clashing(ones[i]!, ones.filter((_, j) => j !== i)) : [], studio: isStudio(p),
  }));
}

/** A Loopar of the list, and nothing else of this machine. */
function rootOf(given: unknown) {
  const root = paths().find((p) => p === given);
  if (!root || !here(root)) throw new No("That Loopar isn't on the list.", 404);
  return root;
}
function appOf(root: string, given: unknown) {
  if (isStudio(root) && given === STUDIO) return STUDIO;
  if (given === FRAMEWORK && !isStudio(root)) return FRAMEWORK;
  const app = appNames(root).find((n) => n === given);
  if (!app) throw new No("There is no such app.", 404);
  return app;
}

/** A picture the user attached: of the others, only their name is shown. */
function attachedPicture(root: string | null, id: string | null) {
  const known = paths().find((p) => p === root);
  try {
    const [f] = attachedBy(known!, [id]);
    if (known && f?.kind === "image") return new Response(Bun.file(fileOf(known, f.id)), { headers: { "content-type": f.type, "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" } });
  } catch { /* it isn't there */ }
  return new Response("Not found", { status: 404 });
}

/** A picture of a page it looked at (engine/site.ts). */
function shot(root: string | null, name: string | null) {
  const known = paths().find((p) => p === root);
  if (!known || !/^[\w-]+\.jpg$/.test(name ?? "")) return new Response("Not found", { status: 404 });
  const file = path.join(sessions.shotsDir(known), name!);
  return fs.existsSync(file) ? new Response(Bun.file(file), { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" } }) : new Response("Not found", { status: 404 });
}

// ─── the work ────────────────────────────────────────────────────────────────

/** Studio was closed while it ran: how it ended isn't known, and it may be run again. */
const lost = (s: Session) => s.command?.state === "running" && !isRunning(s.command.term ?? "");
/** As the page gets it: what is written is only of the ones that wait, the rest is in the diffs. */
const told = (s: Session) => ({ ...s, command: s.command && { ...s.command, said: undefined, ...(lost(s) ? { state: "waiting" as const } : {}) }, changes: undefined, given: undefined, look: s.look && { ...s.look, text: "" }, waits: waits(s) || (lost(s) && !s.discarded), corrects: !!correcting(s), to: s.task === "update" ? s.given?.to ?? null : null, dir: s.given?.dir ?? null });
/** Its conversations, the last first: each by what was asked first, as it is now, with the apps it went through and the files it knew. */
const briefs = (root: string) => sessions.conversations(root).map((thread) => {
  const s = thread.at(-1)!, first = thread[0]!;
  return { id: s.id, app: s.app, apps: [...new Set(thread.map((t) => t.app))], files: knew(thread), task: s.task, title: first.title || first.text.split("\n")[0]!.slice(0, 160) || (s === first ? "" : s.summary), status: s.status, at: s.startedAt, summary: s.summary, waits: waits(s), applied: s.applied, failed: (s.checks || []).filter((c) => !c.ok).length };
});

/** What is open in the editor, if it is a file that may be read. */
function looking(root: string, given: any): Session["look"] {
  if (!given?.file) return null;
  const file = String(given.file), line = (n: unknown) => Math.max(0, Math.floor(Number(n)) || 0);
  try { return { file: open(root, file).path, from: line(given.from), to: line(given.to), text: String(given.text ?? "").slice(0, 20_000), unsaved: !!given.unsaved, ...(given.errors ? { errors: String(given.errors).slice(0, 8000) } : {}) }; } catch { return null; }
}

/** The last one, with who would go on: the model of the conversation, the one that would correct it, and the stronger one there is. */
function now(thread: Session[]) {
  const s = thread.at(-1)!, corrects = !!correcting(s), config = readConfig(), use = usedIn(s, config), to = corrects && !s.review ? inherited(thread, s.app, true, config) : "", higher = mayAsk(thread, corrects, config);
  // What it reads, that is most of it, beside what it costs now.
  const price = (id: string) => ready(config).find((m) => m.id === id)?.price.input ?? 0, times = higher && price(use) ? Math.round(price(higher) / price(use)) : 0;
  return { ...told(s), times, using: use, by: to && to !== use ? labelOf(to, config) : "", higher: higher && labelOf(higher, config), alone: !!higher && !!s.review && config.reviewer === higher };
}

/** The model the user chose for this conversation. */
function useOf(given: unknown, app: string) {
  if (!given) return {};
  const config = readConfig(), id = String(given);
  if (!ready(config).some((m) => m.id === id)) throw new No("There is no key for that model: give it in Settings.", 409, "MODEL");
  return { use: id === usual(config, app) ? "" : id };
}

function start(root: string, { task, app, text, more }: Next) {
  if (sessions.list(root).some((s) => s.status === "running")) throw new No("Something is under way here. Wait for it, or stop it.", 409);
  if (["change", "talk", "repair", "new"].includes(task) && !chosen(readConfig(), app)) throw new No("Choose a model first.", 409, "MODEL");
  return told(sessions.launch(root, sessions.create(root, { app, task, text, ...more })));
}

const TYPED: Task[] = ["analyze", "repair"];

/** A command, only if it is one of those there are: `/desk doesn't open` is words. */
function commandOf(text: string) {
  const [, name, rest = ""] = /^(\/[a-z][a-z0-9-]*)(?:\s+([\s\S]*))?$/.exec(text) ?? [];
  if (!name) return null;
  if (["/new", "/update", ...TYPED.map((t) => `/${t}`)].includes(name) || commands().some((c) => c.name === name)) return { name, rest };
  if (!rest) throw new No(`There is no ${name}. If it isn't a command, say it with more words.`);
  return null;
}

/** Words, or a command: about an app, about the whole Loopar when none is chosen, or in answer to a session. */
function ask(root: string, { app: given, text: raw, session, look: open, picture, attached, use, review }: { use?: unknown; /** Another model reviews what is proposed; without it, as it was in the conversation. */ review?: unknown; app?: string; text: string; session?: string; look?: unknown; picture?: unknown; attached?: unknown }) {
  const files = attachedBy(root, attached), text = String(raw || "").trim() || (files.length ? "See what I attached." : "");
  /** They go with it, whatever it is. */
  const go = (n: Next) => start(root, { ...n, more: { ...n.more, ...useOf(use, n.app), ...(typeof review === "boolean" ? { review } : {}), ...(files.length ? { attached: files } : {}) } });
  if (!text) throw new No("Say what to do.");
  if (isStudio(root)) {
    // There is only one thing here.
    given = STUDIO;
    const c = commandOf(text);
    if (c && c.name !== "/analyze") throw new No(`${c.name} is for a Loopar. Here, say it with your words.`);
  }
  const s = session ? sessions.read(root, session) : null, look = looking(root, open), c = commandOf(text);
  if (!c) {
    if (picture) {
      // One it took in this conversation. Of the desk, never: it has records.
      const l = s && sessions.thread(root, s.id).flatMap((t) => t.looked ?? []).find((x) => x.shot === picture);
      if (!l || l.desk || /^\/desk(\/|$)/.test(l.at)) throw new No("That picture isn't sent.");
      const next = reply(s, text);
      return go({ ...next, more: { ...next.more, picture: l.shot } });
    }
    if (s) { const next = reply(s, text); return go({ ...next, more: { ...next.more, look } }); }
    // Where apps aren't changed, they are talked about.
    if (!given || known.get(root)?.about?.locked) return go({ task: "talk", app: "", text: given ? `About the app ${appOf(root, given)}: ${text}` : text, more: { title: text, look } });
    return go({ task: "change", app: appOf(root, given), text, more: { look } });
  }
  const more = { title: text };
  if (c.name === "/new" && known.get(root)?.about?.locked) throw new No("This server is in production: apps are made where they are developed.");
  if (c.name === "/new") return go({ task: "new", app: "", text: c.rest, more });
  if (c.name === "/update") return go({ task: "update", app: "", text: "", more });
  const own = commands().find((x) => x.name === c.name);
  // Of Loopar itself: it is done there, wherever it is asked.
  if (own?.framework) return go({ task: "change", app: FRAMEWORK, text: asked(own, c.rest), more: { ...more, ...(s?.app === FRAMEWORK ? { after: s.id } : {}) } });
  if (!given && !s?.app) throw new No(`${c.name} is for an app: choose one on the left.`);
  const app = appOf(root, given || s?.app), task = c.name.slice(1) as Task;
  if (TYPED.includes(task)) return go({ task, app, text: c.rest, more: { look } });
  return go({ task: "change", app, text: asked(own!, c.rest), more: { ...more, look } });
}

/** What is wrong is told as it is. */
const settle = <T,>(change: () => T): T => { try { return change(); } catch (e: any) { throw new No(e.message); } };
const higher = (root: string, s: Session) => { const to = mayAsk(sessions.thread(root, s.id), !!correcting(s)); return to ? stronger(s, to) : null; };

function onward(root: string, { session, what, picked = [], use, review }: { use?: unknown; review?: unknown; session: string; what: "approve" | "fix" | "correct" | "ran" | "stronger"; picked?: number[] }) {
  const s = sessions.read(root, session);
  if (!s) throw new No("That work isn't there any more.", 404);
  const next = what === "fix" ? fixing(s, picked) : what === "correct" ? correcting(s) : what === "ran" ? ranCommand(s) : what === "stronger" ? higher(root, s) : approved(s);
  if (!next) throw new No(what === "fix" ? "Choose at least one." : "There is nothing to do with it any more.");
  const on = start(root, { ...next, more: { ...next.more, ...(what === "stronger" ? {} : useOf(use, next.app)), ...(typeof review === "boolean" ? { review } : {}) } });
  if (what === "ran") sessions.save(root, { ...s, next: on.id });
  return on;
}

/** You let it run what it asked for, as you read it. It is seen in a terminal and, once it ends, the conversation goes on with what it said. */
async function run(root: string, id: string) {
  const s = sessions.read(root, id);
  if (!s?.command || s.discarded || !(s.command.state === "waiting" || lost(s))) throw new No("There is nothing of it waiting any more.");
  if ((await look(root)).about?.locked) throw new No("This server is in production: what it asks for isn't run here.");
  const save = (more: Partial<NonNullable<Session["command"]>>) => { const now = sessions.read(root, id); if (now?.command) sessions.save(root, { ...now, command: { ...now.command, ...more } }); };
  const app = s.app && !whole(s.app) ? appOf(root, s.app) : "";
  try {
    const t = await openTerminal(root, app, "run", { line: s.command.line, atRoot: s.command.root, onEnd(code, said, stopped) {
      save({ state: "done", code, said, stopped });
      // Unless you went on without it: then it is told with what you say next.
      if (!sessions.list(root).some((x) => x.after === id)) try { onward(root, { session: id, what: "ran" }); } catch { /* something else is under way: it waits for you */ }
    } });
    save({ state: "running", term: t.id });
    return t;
  } catch (e: any) { throw new No(e.message); }
}

// ─── each thing the page asks ────────────────────────────────────────────────

const preview = startPreview(() => `http://127.0.0.1:${port}`);
let port = 0;

type Q = Record<string, any>;
const changing = async (root: string) => { if ((await look(root)).about?.locked) throw new No("This server is in production: apps are changed where they are developed."); };

const GET: Record<string, (q: Q) => unknown> = {
  async state() {
    const config = readConfig(), model = chosen(config);
    return {
      version: pkg.version, loopars: await everyOne(), preview: preview.port,
      model: model && { label: model.label, framework: config.framework ? chosen(config, FRAMEWORK)?.label ?? "" : "" }, models: ready(config), reviewer: reviewerLabel(config), usual: { app: usual(config), framework: usual(config, FRAMEWORK) }, spent: spentThisMonth(), monthly: config.monthly,
      commands: [["/analyze", "Check it and review its code"], ["/repair", "Find why it broke and propose the fix"], ...commands().map((c) => [c.name, c.what, c.framework]), ["/new", "Make a new app: what it is for, in your words"], ["/update", "Bring this Loopar up to date"], ["/start", "Start its server"], ["/restart", "Restart its server"], ["/stop", "Stop its server"]],
      extensions: extensions().map((e) => e.name),
      machine: sessions.list(MACHINE, 1).map(told)[0] ?? null,
    };
  },
  async apps({ root: r }) {
    const root = rootOf(r), own = reposOf(root), names = isStudio(root) ? [STUDIO] : [FRAMEWORK, ...new Set([...appNames(root), ...own.filter((n) => n !== FRAMEWORK)])];
    const apps: AppInfo[] = [];
    // A few at a time: each asks git.
    for (let i = 0; i < names.length; i += 6) apps.push(...await Promise.all(names.slice(i, i + 6).map((n) => appInfo(root, n))));
    return { apps, sessions: briefs(root) };
  },
  thread({ root: r, id }) {
    const root = r === MACHINE ? MACHINE : rootOf(r);
    const all = sessions.thread(root, String(id));
    return all.map((s, i) => (i === all.length - 1 ? now(all) : told(s)));
  },
  /** The files a session would write, whole, to be seen side by side. */
  changes({ root, id }) { return (sessions.read(rootOf(root), String(id))?.changes ?? []).map(({ path: p, before, after }) => ({ path: p, before, after })); },
  /** The folder of it, as it is. */
  files({ root: r }) { return listed(rootOf(r)); },
  /** What one of those that are closed has. */
  folder({ root: r, path: p }) { return inside(rootOf(r), String(p)); },
  search({ root: r, under, text }) { return searchIn(rootOf(r), String(under ?? ""), String(text ?? "").slice(0, 200)); },
  file({ root: r, path: p }) { return open(rootOf(r), String(p)); },
  trash({ root: r }) { return trashed(rootOf(r)); },
  /** What it lacks to work, without an AI. */
  standing({ root: r }) { return projectState(rootOf(r), AbortSignal.timeout(2 * 60_000)); },
  log({ root: r }) {
    const root = rootOf(r), { out, err } = logFiles(root);
    const read = (file: string, bad: boolean) => (readTail(file, 128 * 1024) || []).map((l) => ({ text: l.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, ""), bad }));
    let at = "";
    // What has no stamp goes with the line before.
    const stamped = (lines: { text: string; bad: boolean }[]) => { at = ""; return lines.map((l) => { const m = /^(\d{4}-\d\d-\d\d [\d:.]+): ?/.exec(l.text); at = m?.[1] ?? at; return { at, text: m ? l.text.slice(m[0].length) : l.text, bad: l.bad }; }); };
    return { lines: [...stamped(read(out, false)), ...stamped(read(err, true))].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).slice(-600), errors: serverErrors(root).length };
  },
  undo({ root: r, app: a }) {
    const root = rootOf(r), app = appOf(root, a), u = lastUndo(root, app);
    return u && { at: u.at, files: u.changes.map((c) => c.path), build: u.build ? { site: u.build.site, part: u.build.part ?? "" } : null };
  },
  async push({ root: r, app: a }) {
    const root = rootOf(r), app = appOf(root, a);
    await changing(root);
    const ready = await prepare(root, app);
    const [who, secrets] = await Promise.all([whoPushes(root, app), secretsIn(root, app, ready.files.map((f) => f.path))]);
    const now = ready.version.current || "";
    const done = sessions.list(root).find((s) => s.app === app && s.task === "apply" && s.applied);
    return { ...ready, who, secrets, versions: { patch: nextVersion(now, "patch"), minor: nextVersion(now, "minor") }, message: ready.files.length ? done?.summary ?? "" : "" };
  },
  /** Null where nothing publishes it. */
  async release({ root: r, app: a }) { const root = rootOf(r); return (await look(root)).about?.locked ? null : await releasing(root, appOf(root, a)); },
  async diff({ root: r, app: a, path: p }) {
    const root = rootOf(r), app = appOf(root, a), file = String(p);
    if (path.isAbsolute(file) || path.posix.normalize(file).startsWith("..") || !/\.(ts|tsx|js|jsx|css|json|md|txt|html|ya?ml|sh|svg)$/i.test(file) || /(^|\/)\.env/.test(file)) return null;
    const v = await versionsOf(root, app, file);
    return { path: file, ...v, added: diffOf({ path: file, ...v }).added };
  },
  terminals: ({ root }) => terminals(rootOf(root)),
  model: () => modelInfo(),
  async install() {
    const taken = new Map((await everyOne()).flatMap((l) => (l.port ? [[l.port, l.name] as [number, string]] : [])));
    return { dir: short(newFolder()), port: freePort([...taken.keys()]), door: [...known.values()].some((k) => k.about?.edge) };
  },
};

const POST: Record<string, (b: Q) => unknown> = {
  ask: (b) => ask(rootOf(b.root), b as any),
  run: ({ root, id }) => run(rootOf(root), String(id)),
  next: (b) => onward(rootOf(b.root), b as any),
  /** What it proposed isn't wanted: it doesn't wait any more. */
  discard({ root: r, id }) {
    const root = rootOf(r), s = sessions.read(root, String(id));
    if (!s || !(waits(s) || lost(s))) throw new No("There is nothing of it waiting any more.");
    s.discarded = true;
    sessions.save(root, s);
    return told(s);
  },
  stop({ root: r, id }) {
    const root = r === MACHINE ? MACHINE : rootOf(r), s = sessions.read(root, String(id));
    if (s?.task === "update-now") throw new No("An update isn't left halfway: if something fails, it goes back by itself.");
    const done = sessions.stop(root, String(id));
    return done && told(done);
  },
  async undo({ root: r, app: a }) {
    const root = rootOf(r);
    if (sessions.list(root).some((s) => s.status === "running")) throw new No("Something is under way here. Wait for it, or stop it.", 409);
    return { back: await undo(root, appOf(root, a)) };
  },
  /** Studio, made again from its folder, where it is seen. */
  async build({ root: r }) {
    const root = rootOf(r);
    if (!isStudio(root)) throw new No("Only Studio is built from here.");
    try { return await openTerminal(root, "", "run", { line: "bun run build", atRoot: true, onEnd() {} }); } catch (e: any) { throw new No(e.message); }
  },
  /** What puts right something that projectState told: its command, and no other. */
  async mend({ root: r, of, name }) {
    const root = rootOf(r), f = (await projectState(root, AbortSignal.timeout(2 * 60_000))).find((x) => x.of === of && x.name === name);
    if (!f?.command) throw new No("There is nothing to put right there any more.");
    const app = f.in ? appOf(root, f.in.replace(/^apps\//, "")) : "";
    try { return await openTerminal(root, app, "run", { line: f.command, atRoot: !app, onEnd() {} }); } catch (e: any) { throw new No(e.message); }
  },
  async power({ root: r, what }) {
    if (isStudio(rootOf(r))) throw new No("It has no server.");
    const root = rootOf(r), k = await look(root);
    if (!["start", "stop", "restart"].includes(what)) throw new No("What?");
    if (k.busy) throw new No(`It is ${k.busy}.`, 409);
    k.busy = { start: "starting", stop: "stopping", restart: "restarting" }[what as "start"];
    try { await power(root, what); } finally { k.busy = ""; await look(root, true); }
    return true;
  },
  preview({ root: r, site }) {
    const a = known.get(rootOf(r))?.about, s = a?.sites.find((x) => x.name === site);
    preview.show(a && s ? { port: a.port, domain: s.domain, url: s.url } : null);
    return { url: s ? `http://127.0.0.1:${preview.port}` : null };
  },
  save({ root: r, path: p, content, hash }) { return keep(rootOf(r), String(p), String(content), hash ?? null); },
  make({ root: r, path: p, dir }) { return make(rootOf(r), String(p), dir === true); },
  move({ root: r, from, to }) { return move(rootOf(r), String(from), String(to)); },
  /** To the trash, or for good what a program makes again. */
  "take-away"({ root: r, path: p }) { return { kept: takeAway(rootOf(r), String(p)) }; },
  "put-back"({ root: r, id }) { return putBack(rootOf(r), String(id)); },
  empty({ root: r, id }) { empty(rootOf(r), id ? String(id) : undefined); return true; },
  types({ root: r, path: p, content, known: has }) { return call(rootOf(r), "code-types", { file: path.posix.normalize(String(p)), content: String(content), known: has }); },
  async check({ root: r, app: a }) {
    const root = rootOf(r), w = { root, s: { app: appOf(root, a) }, signal: AbortSignal.timeout(6 * 60_000) } as any;
    return [await check(w, "types"), ...(w.s.app === STUDIO ? [] : [await check(w, "layers")])];
  },
  async push({ root: r, app: a, ...s }) {
    const root = rootOf(r), app = appOf(root, a);
    await changing(root);
    const ready = await prepare(root, app);
    const files = (s.files as string[]).filter((f) => ready.files.some((x) => x.path === f));
    const it: Send = { ...ready, files, message: String(s.message || ""), bump: s.bump, only: !!s.only };
    const no = refusal(it, ready.files.length) || (files.length && !it.message.trim() ? "What changes? Write the message." : "");
    if (no) throw new No(no);
    const risky = (await secretsIn(root, app, files)).filter((x) => files.some((f) => x.startsWith(`${f}:`)));
    if (risky.length && !s.anyway) throw new No(risky.join(" · "), 409, "SECRETS");
    return await send(root, app, it);
  },
  async release({ root: r, app: a, version, notes }) {
    const root = rootOf(r), app = appOf(root, a);
    await changing(root);
    if (sessions.list(root).some((s) => s.status === "running")) throw new No("Something is under way here. Wait for it, or stop it.", 409);
    try { return await release(root, app, { version: String(version), notes: String(notes ?? "").slice(0, 20_000) }, (what) => check({ root, s: { app }, signal: AbortSignal.timeout(30 * 60_000) } as any, what)); } catch (e: any) { throw new No(e.message); }
  },
  async "release-notes"({ root: r, app: a }) {
    const root = rootOf(r), app = appOf(root, a);
    if (!chosen(readConfig(), app)) throw new No("Choose a model first.", 409, "MODEL");
    return await suggestNotes(root, app);
  },
  async message({ root: r, app: a, files }) {
    const root = rootOf(r), app = appOf(root, a), changed = (await prepare(root, app)).files.map((f) => f.path);
    const some = (files as string[]).filter((f) => changed.includes(f));
    if (!chosen(readConfig(), app)) throw new No("Choose a model first.", 409, "MODEL");
    if ((await secretsIn(root, app, changed)).length) throw new No("There seem to be keys in what changed: it isn't sent to an AI.");
    return await suggestMessage(root, app, some);
  },
  async terminal({ root: r, app: a, kind }) { const root = rootOf(r), app = a && !whole(a) ? appOf(root, a) : ""; try { return await openTerminal(root, app, kind === "loopar" ? "loopar" : "shell"); } catch (e: any) { throw new No(e.message); } },
  "terminal-close": ({ id }) => closeTerminal(String(id)),
  model: (b) => settle(() => setModel(b)), "save-model": (b) => settle(() => saveModel(b)), "drop-model": ({ id }) => settle(() => dropModel(String(id))), key: ({ slot, key }) => settle(() => setKey(String(slot), String(key ?? ""))),
  "try-model": async ({ id }) => { try { return await tryModel(String(id)); } catch (e: any) { throw new No(String(e?.message || e).slice(0, 400)); } },
  async install({ dir, port: p }) {
    const taken = new Map((await everyOne()).flatMap((l) => (l.port ? [[l.port, l.name] as [number, string]] : [])));
    const no = badFolder(String(dir || "")) || badPort(p, taken);
    if (no) throw new No(no);
    return start(MACHINE, { task: "install", app: "", text: "", more: { title: `Install a Loopar in ${dir}`, given: { dir: folder(String(dir)), port: Number(p) } } });
  },
  add({ dir }) {
    const at = folder(String(dir || ""));
    if (isStudio(at)) { if (!fs.existsSync(path.join(at, ".git"))) throw new No("It needs its repository: bring it with git."); noteStudio(at); return { path: fs.realpathSync(at) }; }
    if (!isLoopar(at)) throw new No(`There is no Loopar in ${at}.`);
    noteInstance(at);
    return { path: fs.realpathSync(at) };
  },
  /** Takes a conversation out of the history. */
  remove({ root: r, id }) { const root = rootOf(r); try { return sessions.forget(root, String(id)); } catch (e: any) { throw new No(e.message, 409); } },
  forget({ root }) { if (root === studioSource()) noteStudio(null); else forgetInstance(String(root)); return true; },
};

// ─── who is let in ───────────────────────────────────────────────────────────

const random = () => Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");
const same = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual ? crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b)) : a === b;

export function serve() {
  const secret = random(), cookie = random(), program = build();
  const keys = new Map<string, number>();
  let idle = 0;
  const json = (v: unknown, status = 200) => Response.json(v ?? null, { status, headers: { "cache-control": "no-store" } });

  const server = onPort(lastPorts().page, (on) => Bun.serve<Seat>({
    websocket: socket,
    hostname: "127.0.0.1", port: on, idleTimeout: 255, maxRequestBodySize: 20 * 1024 * 1024,
    async fetch(req, server) {
      const me = `127.0.0.1:${port}`, url = new URL(req.url), name = `studio_${port}`;
      // By its number only: with a name, another page could be made to pass for this one.
      if (req.headers.get("host") !== me) return new Response("Not here", { status: 421 });

      // The program itself (open.ts), that reads the secret from a file only this user can.
      const bearer = req.headers.get("x-studio-secret");
      if (bearer !== null) {
        if (!same(bearer, secret)) return new Response("", { status: 403 });
        if (url.pathname === "/ping") return json({ build: program });
        if (url.pathname === "/key") { const k = random(); keys.set(k, Date.now() + 60_000); return json({ key: k }); }
        if (url.pathname === "/quit") { setTimeout(quit, 50); return json(true); }
        return new Response("", { status: 404 });
      }

      const key = url.searchParams.get("key");
      if (url.pathname === "/" && key) {
        const until = keys.get(key);
        keys.delete(key);
        if (!until || until < Date.now()) return new Response("This address was for one use. Open the window again: loopar studio", { status: 403 });
        const at = url.searchParams.get("at");
        return new Response(null, { status: 303, headers: { location: at ? `/#${encodeURIComponent(at)}` : "/", "set-cookie": `${name}=${cookie}; HttpOnly; SameSite=Strict; Path=/`, "cache-control": "no-store" } });
      }
      const given = (req.headers.get("cookie") || "").split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1);
      if (!given || !same(given, cookie)) return new Response("Open the window from the terminal: loopar studio", { status: 403 });
      const site = req.headers.get("sec-fetch-site");
      if (site && !["same-origin", "none"].includes(site)) return new Response("", { status: 403 });
      idle = 0;

      if (url.pathname === "/api/terminal" && req.method === "GET") {
        // A page of another origin can ask for one of these too: it says who it is.
        const id = url.searchParams.get("id") || "";
        if (req.headers.get("origin") !== `http://${me}`) return new Response("", { status: 403 });
        return !hasTerminal(id) ? new Response("", { status: 404 }) : server.upgrade(req, { data: { id } }) ? undefined : new Response("", { status: 426 });
      }
      if (url.pathname === "/api/given") return attachedPicture(url.searchParams.get("root"), url.searchParams.get("id"));
      if (url.pathname === "/api/shot") return shot(url.searchParams.get("root"), url.searchParams.get("name"));
      if (!url.pathname.startsWith("/api/")) return await asset(url.pathname) ?? new Response("Not found", { status: 404 });
      const what = url.pathname.slice(5), post = req.method === "POST";
      // A form of another page can't add a header.
      if (post && (req.headers.get("x-studio") !== "1" || req.headers.get("origin") !== `http://${me}`)) return new Response("", { status: 403 });
      // It comes as it is, not in JSON.
      if (post && what === "attach") {
        try { return json(attach(rootOf(url.searchParams.get("root")), url.searchParams.get("name") || "file", await req.bytes())); }
        catch (e: any) { return json({ error: String(e?.message || e) }, e instanceof No ? e.status : 400); }
      }
      const ways = post ? POST : GET;
      if (!Object.hasOwn(ways, what)) return json({ error: "Not found" }, 404);
      try { return json(await ways[what]!(post ? await req.json() : Object.fromEntries(url.searchParams))); }
      catch (e: any) { return json({ error: String(e?.message || e), code: e?.code }, e instanceof No ? e.status : 400); }
    },
  }));
  port = server.port!;
  keepPorts({ page: port, site: preview.port });
  fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  fs.writeFileSync(windowFile(), JSON.stringify({ port, secret, pid: process.pid }), { mode: 0o600 });
  const quit = () => {
    closeTerminals();
    try { if (JSON.parse(fs.readFileSync(windowFile(), "utf8")).pid === process.pid) fs.unlinkSync(windowFile()); } catch { /* another took its place */ }
    process.exit(0);
  };
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, quit);
  setInterval(() => { if (watched()) idle = 0; if (++idle > IDLE) quit(); }, 60_000);
  return { port, secret };
}
