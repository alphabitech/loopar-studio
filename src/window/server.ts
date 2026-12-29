/**
 * The window: the same work as the terminal, in a page of this machine. This
 * server only shows and starts it; who does it is engine/. It answers to the
 * page it opened and to nobody else: only on 127.0.0.1, with a cookie that a
 * key of one use gives, and never to a page of another origin.
 */
import fs from "node:fs";
import path from "node:path";
import { filesIn, keep, open, searchIn } from "../engine/browse.ts";
import { asked, commands, extensions, frameworkOpen } from "../engine/extensions.ts";
import { baseOf, diffOf, FRAMEWORK, lastUndo, MACHINE, undo } from "../engine/files.ts";
import { approved, correcting, fixing, reply, waits, type Next } from "../engine/flow.ts";
import { appInfo, appNames, changedFiles, nextVersion, repoInfo, secretsIn, versionsOf, whoPushes, type AppInfo } from "../engine/git.ts";
import { about, call, CORE, logFiles, power, stats } from "../engine/loopar.ts";
import { badFolder, badPort, clashing, folder, freePort, nameIn, newFolder, short } from "../engine/machine.ts";
import { prepare, refusal, send, type Send } from "../engine/push.ts";
import * as sessions from "../engine/session.ts";
import type { Session, Task } from "../engine/session.ts";
import { chosen, PRESETS, readConfig, spentThisMonth, writeConfig, type StudioConfig } from "../engine/settings.ts";
import { knew } from "../engine/talk.ts";
import { check, serverErrors, suggestMessage } from "../engine/tasks.ts";
import { readTail } from "../lib/read-tail.ts";
import { forgetInstance, home, isLoopar, noteInstance, readInstances } from "../loopar/instances.ts";
import type { About, SupervisorStats } from "../loopar/contract.ts";
import { asset } from "./assets.ts";
import { build, keepPorts, lastPorts, onPort, windowFile } from "./where.ts";
import { startPreview } from "./preview.ts";
import pkg from "../../package.json" with { type: "json" };

/** Minutes without a page open, awake ones, and it ends; the work under way doesn't. */
const IDLE = 120;

class No extends Error { declare status: number; declare code?: string; constructor(message: string, status = 400, code?: string) { super(message); this.status = status; if (code) this.code = code; } }

// ─── the Loopars ─────────────────────────────────────────────────────────────

interface Known { about: About | null; error: string; aboutAt: number; stats: SupervisorStats | null; statsAt: number; repo: Omit<AppInfo, "name" | "version"> | null; busy: string; asking: Promise<void> | null }
const known = new Map<string, Known>();
const paths = () => readInstances().map((i) => i.path);

async function look(root: string, fresh = false) {
  const k = known.get(root) ?? { about: null, error: "", aboutAt: 0, stats: null, statsAt: 0, repo: null, busy: "", asking: null };
  known.set(root, k);
  const now = Date.now(), jobs: Promise<void>[] = [];
  if (fresh || now - k.statsAt > 2000) { k.statsAt = now; jobs.push(stats(root).then((s) => { k.stats = s; })); }
  if (fresh || now - k.aboutAt > 45_000) {
    k.aboutAt = now;
    k.asking = Promise.all([about(root), repoInfo(root, { tracked: true })]).then(([a, r]) => { k.about = a; k.repo = r.git ? r : null; k.error = a.contract ? "" : "Older than Studio: bring it up to date."; }, (e) => { k.error = String(e?.message || e); }).finally(() => { k.asking = null; });
  }
  // What is known already is told at once; the first time there is nothing to tell.
  if (k.asking && (fresh || !k.about)) jobs.push(k.asking);
  await Promise.all(jobs);
  return k;
}

const core = (k: Known) => k.stats?.processes.find((p) => p.name === CORE) ?? null;

async function everyOne() {
  const all = paths();
  const seen = await Promise.all(all.map(async (p) => ({ p, gone: !isLoopar(p), k: isLoopar(p) ? await look(p).catch(() => known.get(p)!) : null })));
  const ones = seen.map(({ p, k }) => ({ name: nameIn(all, p), about: k?.about ?? null, up: !!k && core(k)?.status === "online" }));
  return seen.map(({ p, gone, k }, i) => ({
    path: p, name: ones[i]!.name, folder: short(p), gone, error: k?.error || "", busy: k?.busy || "",
    version: k?.about?.version ?? "", mode: k?.about?.mode ?? null, locked: !!k?.about?.locked, port: k?.about?.port ?? null, sites: k?.about?.sites ?? [],
    server: k && core(k) ? { status: core(k)!.status, since: core(k)!.startedAt, crashes: core(k)!.crashes, cpu: core(k)!.cpu, rss: core(k)!.rss } : null,
    behind: k?.repo?.behind ?? 0, framework: frameworkOpen() && !!k?.about?.framework && !!k?.repo,
    clashes: k ? clashing(ones[i]!, ones.filter((_, j) => j !== i)) : [],
  }));
}

/** A Loopar of the list, and nothing else of this machine. */
function rootOf(given: unknown) {
  const root = paths().find((p) => p === given);
  if (!root || !isLoopar(root)) throw new No("That Loopar isn't on the list.", 404);
  return root;
}
function appOf(root: string, given: unknown) {
  if (given === FRAMEWORK && frameworkOpen()) return FRAMEWORK;
  const app = appNames(root).find((n) => n === given);
  if (!app) throw new No("There is no such app.", 404);
  return app;
}

/** A picture of a page it looked at (engine/site.ts). */
function shot(root: string | null, name: string | null) {
  const known = paths().find((p) => p === root);
  if (!known || !/^[\w-]+\.jpg$/.test(name ?? "")) return new Response("Not found", { status: 404 });
  const file = path.join(sessions.shotsDir(known), name!);
  return fs.existsSync(file) ? new Response(Bun.file(file), { headers: { "content-type": "image/jpeg", "cache-control": "private, max-age=86400", "x-content-type-options": "nosniff" } }) : new Response("Not found", { status: 404 });
}

// ─── the work ────────────────────────────────────────────────────────────────

/** As the page gets it: what is written is only of the ones that wait, the rest is in the diffs. */
const told = (s: Session) => ({ ...s, changes: undefined, given: undefined, look: s.look && { ...s.look, text: "" }, waits: waits(s), corrects: !!correcting(s), to: s.task === "update" ? s.given?.to ?? null : null, dir: s.given?.dir ?? null });
/** Its conversations, the last first: each by what was asked first, as it is now, with the apps it went through and the files it knew. */
const briefs = (root: string) => sessions.conversations(root).map((thread) => {
  const s = thread.at(-1)!, first = thread[0]!;
  return { id: s.id, app: s.app, apps: [...new Set(thread.map((t) => t.app))], files: knew(thread), task: s.task, title: first.title || first.text.split("\n")[0]!.slice(0, 160) || (s === first ? "" : s.summary), status: s.status, at: s.startedAt, summary: s.summary, waits: waits(s), applied: s.applied, failed: (s.checks || []).filter((c) => !c.ok).length };
});

/** What is open in the editor, if it is a file that may be read. */
function looking(root: string, app: string, given: any): Session["look"] {
  if (!given?.file) return null;
  const file = String(given.file), line = (n: unknown) => Math.max(0, Math.floor(Number(n)) || 0);
  try { return { file: open(root, appOf(root, app), file).path, from: line(given.from), to: line(given.to), text: String(given.text ?? "").slice(0, 20_000), unsaved: !!given.unsaved, ...(given.errors ? { errors: String(given.errors).slice(0, 8000) } : {}) }; } catch { return null; }
}

function start(root: string, { task, app, text, more }: Next) {
  if (sessions.list(root).some((s) => s.status === "running")) throw new No("Something is under way here. Wait for it, or stop it.", 409);
  if (["change", "repair", "new"].includes(task) && !chosen(readConfig(), app)) throw new No("Choose a model first.", 409, "MODEL");
  return told(sessions.launch(root, sessions.create(root, { app, task, text, ...more })));
}

const TYPED: Task[] = ["analyze", "repair"];

/** Words, or a command, about an app or in answer to a session. */
function ask(root: string, { app: given, text: raw, session, look: open }: { app?: string; text: string; session?: string; look?: unknown }) {
  const text = String(raw || "").trim();
  if (!text) throw new No("Say what to do.");
  const s = session ? sessions.read(root, session) : null, look = looking(root, s?.app || String(given ?? ""), open);
  const m = /^(\/\S+)\s*([\s\S]*)$/.exec(text);
  if (!m) {
    if (s && (s.app || s.task === "new")) { const next = reply(s, text); return start(root, { ...next, more: { ...next.more, look } }); }
    return start(root, { task: "change", app: appOf(root, given), text, more: { look } });
  }
  const [, command, rest] = m as unknown as [string, string, string];
  const more = { title: text };
  if (command === "/new") return start(root, { task: "new", app: "", text: rest, more });
  if (command === "/update") return start(root, { task: "update", app: "", text: "", more });
  const app = appOf(root, given || s?.app);
  const task = command.slice(1) as Task;
  if (TYPED.includes(task)) return start(root, { task, app, text: rest, more: { look } });
  const own = commands().find((c) => c.name === command);
  if (own) return start(root, { task: "change", app, text: asked(own, rest), more: { ...more, look } });
  throw new No(`There is no ${command}.`);
}

function onward(root: string, { session, what, picked = [] }: { session: string; what: "approve" | "fix" | "correct"; picked?: number[] }) {
  const s = sessions.read(root, session);
  if (!s) throw new No("That work isn't there any more.", 404);
  const next = what === "fix" ? fixing(s, picked) : what === "correct" ? correcting(s) : approved(s);
  if (!next) throw new No(what === "fix" ? "Choose at least one." : "There is nothing to do with it any more.");
  return start(root, next);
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
      model: model && { label: model.label, framework: config.framework ? chosen(config, FRAMEWORK)?.label ?? "" : "" }, spent: spentThisMonth(), monthly: config.monthly,
      commands: [["/analyze", "Check it and review its code"], ["/repair", "Find why it broke and propose the fix"], ...commands().map((c) => [c.name, c.what]), ["/new", "Make a new app: what it is for, in your words"], ["/update", "Bring this Loopar up to date"], ["/start", "Start its server"], ["/restart", "Restart its server"], ["/stop", "Stop its server"]],
      extensions: extensions().map((e) => e.name),
      machine: sessions.list(MACHINE, 1).map(told)[0] ?? null,
    };
  },
  async apps({ root: r }) {
    const root = rootOf(r), names = [...(frameworkOpen() && (await look(root)).about?.framework && known.get(root)?.repo ? [FRAMEWORK] : []), ...appNames(root)];
    const apps: AppInfo[] = [];
    // A few at a time: each asks git.
    for (let i = 0; i < names.length; i += 6) apps.push(...await Promise.all(names.slice(i, i + 6).map((n) => appInfo(root, n))));
    return { apps, sessions: briefs(root) };
  },
  thread({ root: r, id }) {
    const root = r === MACHINE ? MACHINE : rootOf(r);
    return sessions.thread(root, String(id)).map(told);
  },
  /** The files a session would write, whole, to be seen side by side. */
  changes({ root, id }) { return (sessions.read(rootOf(root), String(id))?.changes ?? []).map(({ path: p, before, after }) => ({ path: p, before, after })); },
  /** With those that changed since the last commit: M, or U when git doesn't have it. */
  async files({ root: r, app: a }) {
    const root = rootOf(r), app = appOf(root, a), base = app === FRAMEWORK ? "" : baseOf(app);
    const changed = await changedFiles(root, app).catch(() => []);
    return { files: filesIn(root, app), marks: Object.fromEntries(changed.map((f) => [`${base}${f.path}`, f.untracked || f.flag.startsWith("A") ? "U" : "M"])) };
  },
  /** Without an app, in all that can be opened. */
  async search({ root: r, app: a, text }) {
    const root = rootOf(r);
    return searchIn(root, a ? [appOf(root, a)] : [...appNames(root), ...(frameworkOpen() && (await look(root)).about?.framework ? [FRAMEWORK] : [])], String(text ?? "").slice(0, 200));
  },
  file({ root: r, app, path: p }) { const root = rootOf(r); return open(root, appOf(root, app), String(p)); },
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
  async diff({ root: r, app: a, path: p }) {
    const root = rootOf(r), app = appOf(root, a), file = String(p);
    if (path.isAbsolute(file) || path.posix.normalize(file).startsWith("..") || !/\.(ts|tsx|js|jsx|css|json|md|txt|html|ya?ml|sh|svg)$/i.test(file) || /(^|\/)\.env/.test(file)) return null;
    const v = await versionsOf(root, app, file);
    return { path: file, ...v, added: diffOf({ path: file, ...v }).added };
  },
  model() {
    const { keys, ...config } = readConfig();
    return { ...config, has: Object.keys(keys).filter((k) => keys[k]), presets: Object.entries(PRESETS).map(([id, p]) => ({ id, label: p.label, provider: p.provider, key: p.key, price: p.price })), opensFramework: frameworkOpen() };
  },
  async install() {
    const taken = new Map((await everyOne()).flatMap((l) => (l.port ? [[l.port, l.name] as [number, string]] : [])));
    return { dir: short(newFolder()), port: freePort([...taken.keys()]), door: [...known.values()].some((k) => k.about?.edge) };
  },
};

const POST: Record<string, (b: Q) => unknown> = {
  ask: (b) => ask(rootOf(b.root), b as any),
  next: (b) => onward(rootOf(b.root), b as any),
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
  async power({ root: r, what }) {
    const root = rootOf(r), k = await look(root);
    if (!["start", "stop", "restart"].includes(what)) throw new No("What?");
    if (k.busy) throw new No(`It is ${k.busy}.`, 409);
    k.busy = { start: "starting", stop: "stopping", restart: "restarting" }[what as "start"];
    try { await power(root, what); } finally { k.busy = ""; await look(root, true); }
    return true;
  },
  preview({ root: r, site }) {
    const a = known.get(rootOf(r))?.about, s = a?.sites.find((x) => x.name === site);
    preview.show(a && s ? { port: a.port, domain: s.domain } : null);
    return { url: s ? `http://127.0.0.1:${preview.port}` : null };
  },
  save({ root: r, app: a, path: p, content, hash }) {
    const root = rootOf(r);
    if (known.get(root)?.about?.locked) throw new No("This server is in production: apps are changed where they are developed.");
    return keep(root, appOf(root, a), String(p), String(content), hash ?? null);
  },
  types({ root: r, app: a, path: p, content, known: has }) {
    const root = rootOf(r), file = path.posix.normalize(String(p));
    appOf(root, a);
    return call(root, "code-types", { file, content: String(content), known: has });
  },
  async check({ root: r, app: a }) {
    const root = rootOf(r), w = { root, s: { app: appOf(root, a) }, signal: AbortSignal.timeout(6 * 60_000) } as any;
    return [await check(w, "types"), await check(w, "layers")];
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
  async message({ root: r, app: a, files }) {
    const root = rootOf(r), app = appOf(root, a), changed = (await prepare(root, app)).files.map((f) => f.path);
    const some = (files as string[]).filter((f) => changed.includes(f));
    if (!chosen(readConfig(), app)) throw new No("Choose a model first.", 409, "MODEL");
    if ((await secretsIn(root, app, changed)).length) throw new No("There seem to be keys in what changed: it isn't sent to an AI.");
    return await suggestMessage(root, app, some);
  },
  model(b) {
    const config = readConfig(), use = String(b.use);
    if (use !== "other" && !PRESETS[use]) throw new No("Choose one of the list.");
    const monthly = Number(b.monthly);
    if (!(monthly > 0 && monthly <= 1000)) throw new No("The limit is an amount in dollars, like 15.");
    const next: StudioConfig = { ...config, use, monthly, keys: { ...config.keys } };
    if (use === "other") {
      const o = b.other ?? {}, n = (v: unknown) => { const x = Number(v); if (v === "" || !(x >= 0)) throw new No("Its prices are needed, in dollars per million tokens: without them the limit can't be kept."); return x; };
      if (!o.label || !o.model) throw new No("It needs a name, and its provider's id.");
      if (!/^https:\/\/\S+$|^http:\/\/(localhost|127\.0\.0\.1)[:/]\S*$/.test(o.baseURL || "")) throw new No("Its address starts with https://");
      next.other = { label: String(o.label), provider: String(o.label), key: "other", model: String(o.model), baseURL: String(o.baseURL), price: { input: n(o.input), cached: n(o.input), output: n(o.output) } };
    }
    const slot = use === "other" ? "other" : PRESETS[use]!.key;
    if (b.apiKey) { if (String(b.apiKey).trim().length < 8) throw new No("That isn't a whole key."); next.keys[slot] = String(b.apiKey).trim(); }
    if (!next.keys[slot]) throw new No("Paste its key.");
    next.framework = b.framework && b.framework !== "same" ? String(b.framework) : undefined;
    if (next.framework && !chosen(next, FRAMEWORK)) throw new No("The one for the framework has no key yet: choose it as the model once, with its key.");
    writeConfig(next);
    return GET.model!({});
  },
  async install({ dir, port: p }) {
    const taken = new Map((await everyOne()).flatMap((l) => (l.port ? [[l.port, l.name] as [number, string]] : [])));
    const no = badFolder(String(dir || "")) || badPort(p, taken);
    if (no) throw new No(no);
    const door = [...known.values()].some((k) => k.about?.edge);
    return start(MACHINE, { task: "install", app: "", text: "", more: { title: `Install a Loopar in ${dir}`, given: { dir: folder(String(dir)), port: Number(p), edge: !door } } });
  },
  add({ dir }) {
    const at = folder(String(dir || ""));
    if (!isLoopar(at)) throw new No(`There is no Loopar in ${at}.`);
    noteInstance(at);
    return { path: fs.realpathSync(at) };
  },
  /** Takes a conversation out of the history. */
  remove({ root: r, id }) { const root = rootOf(r); try { return sessions.forget(root, String(id)); } catch (e: any) { throw new No(e.message, 409); } },
  forget({ root }) { forgetInstance(String(root)); return true; },
};

// ─── who is let in ───────────────────────────────────────────────────────────

const random = () => Buffer.from(crypto.getRandomValues(new Uint8Array(24))).toString("base64url");
const same = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual ? crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b)) : a === b;

export function serve() {
  const secret = random(), cookie = random(), program = build();
  const keys = new Map<string, number>();
  let idle = 0;
  const json = (v: unknown, status = 200) => Response.json(v ?? null, { status, headers: { "cache-control": "no-store" } });

  const server = onPort(lastPorts().page, (on) => Bun.serve({
    hostname: "127.0.0.1", port: on, idleTimeout: 255, maxRequestBodySize: 20 * 1024 * 1024,
    async fetch(req) {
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

      if (url.pathname === "/api/shot") return shot(url.searchParams.get("root"), url.searchParams.get("name"));
      if (!url.pathname.startsWith("/api/")) return await asset(url.pathname) ?? new Response("Not found", { status: 404 });
      const what = url.pathname.slice(5), post = req.method === "POST";
      // A form of another page can't add a header.
      if (post && (req.headers.get("x-studio") !== "1" || req.headers.get("origin") !== `http://${me}`)) return new Response("", { status: 403 });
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
    try { if (JSON.parse(fs.readFileSync(windowFile(), "utf8")).pid === process.pid) fs.unlinkSync(windowFile()); } catch { /* another took its place */ }
    process.exit(0);
  };
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, quit);
  setInterval(() => { if (++idle > IDLE) quit(); }, 60_000);
  return { port, secret };
}
