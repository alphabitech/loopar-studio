/**
 * How a project stands, without an AI and with its server down: what is
 * missing of its libraries, if what is built is of the code there is, and if
 * each site has its settings and its database. Only facts: no key, no record.
 */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { branchOf, inProduction } from "./files.ts";
import { appNames } from "./git.ts";
import { isStudio } from "../loopar/instances.ts";
import { run, runtime, serverStatus } from "./loopar.ts";

/** `ok` null: it isn't known, or it isn't a problem. */
export interface Fact { of: "server" | "git" | "libraries" | "build" | "site"; name: string; ok: boolean | null; say: string; /** What puts it right, typed at the root or, with `in`, there. */ command?: string; in?: string }

const json = (file: string) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
const few = (all: string[], n = 8) => `${all.slice(0, n).join(", ")}${all.length > n ? ` and ${all.length - n} more` : ""}`;

/** The libraries that a package.json asks for, and aren't there or are of another version. */
export function lacking(root: string, dir: string) {
  const pkg = json(path.join(root, dir, "package.json")), missing: string[] = [], old: string[] = [];
  for (const [name, wants] of Object.entries<string>({ ...pkg?.dependencies, ...pkg?.devDependencies })) {
    let has: any = null;
    // As it is looked for when it is used: here, and upwards.
    for (let at = path.join(root, dir); at.startsWith(root); at = path.dirname(at)) { has = json(path.join(at, "node_modules", name, "package.json")); if (has) break; }
    if (!has) missing.push(name);
    else if (/^[\^~\d]/.test(wants) && has.version && !Bun.semver.satisfies(has.version, wants)) old.push(`${name} ${has.version}, and it asks for ${wants}`);
  }
  return { asks: !!pkg, missing, old };
}

function libraries(root: string): Fact[] {
  const inside = (d: string) => { try { return fs.readdirSync(path.join(root, d)).map((n) => `${d}/${n}`); } catch { return []; } };
  const one = (name: string, dirs: string[], at?: string): Fact | null => {
    const all = dirs.map((d) => lacking(root, d)).filter((l) => l.asks), missing = [...new Set(all.flatMap((l) => l.missing))], old = [...new Set(all.flatMap((l) => l.old))];
    if (!all.length) return null;
    return { of: "libraries", name, ok: !missing.length && !old.length, say: missing.length || old.length ? [missing.length && `not installed: ${few(missing)}`, old.length && `of another version: ${few(old, 4)}`].filter(Boolean).join("; ") : "installed", ...(missing.length || old.length ? { command: "bun install", ...(at ? { in: at } : {}) } : {}) };
  };
  if (isStudio(root)) return [one("libraries of Studio", ["."])].filter((f) => f !== null);
  return [one("libraries of the framework", [".", ...inside("packages")]), ...appNames(root).map((a) => one(`libraries of ${a}`, [`apps/${a}`], `apps/${a}`))].filter((f) => f !== null);
}

async function built(root: string, signal?: AbortSignal): Promise<Fact> {
  const it = { of: "build" as const, name: "the build" }, needed = inProduction(root);
  if (!fs.existsSync(path.join(root, "dist"))) return { ...it, ok: needed ? false : null, say: `there is none${needed ? ", and in production it is what is served" : ": in development it isn't used"}`, ...(needed ? { command: "bun run build" } : {}) };
  if (!fs.existsSync(path.join(root, "bin/build/status.ts"))) return { ...it, ok: null, say: "this Loopar is too old to say if it is of the code there is" };
  try {
    const { out } = await run(runtime(root), ["bin/build/status.ts", "--json"], { cwd: root, signal, timeoutMs: 90_000, errors: false });
    const s = JSON.parse(out.split("\n").findLast((l) => l.startsWith("{")) ?? "null");
    if (s?.state === "current") return { ...it, ok: true, say: "it is of the code there is" };
    if (!s || s.state === "unknown") return { ...it, ok: null, say: "it can't be told if it is of the code there is" };
    const files = (s.changes ?? []).map((c: any) => `${c.app || c.reason}${c.files?.length ? ` (${few(c.files, 3)})` : ""}`);
    return { ...it, ok: needed ? false : null, say: `it is older than the code: ${few(files, 6)}${needed ? "" : ". In development it isn't used"}`, command: "bun run build" };
  } catch (e: any) { signal?.throwIfAborted(); return { ...it, ok: null, say: `it couldn't be seen: ${String(e.message).split("\n")[0]}` }; }
}

/** Something answers there: neither who, nor if it lets in. */
const reaches = (host: string, port: number) => new Promise<boolean>((done) => {
  const s = net.connect({ host, port, timeout: 3000 }), end = (ok: boolean) => { s.destroy(); done(ok); };
  s.once("connect", () => end(true)).once("timeout", () => end(false)).once("error", () => end(false));
});

async function site(root: string, name: string): Promise<Fact> {
  const dir = path.join(root, "sites", name), it = { of: "site" as const, name }, config = json(path.join(dir, "config.json")), db = json(path.join(dir, "config/db.config.json"));
  if (!config) return { ...it, ok: false, say: "its config.json can't be read" };
  if (!db) return { ...it, ok: false, say: fs.existsSync(path.join(dir, "config/db.config.json")) ? "its db.config.json can't be read" : "it has no db.config.json: it doesn't know its database" };
  const kind = String(db.dialect || "sqlite"), off = config.status && config.status !== "active" ? " It is off." : "";
  if (kind === "sqlite") {
    let there = false;
    try { there = fs.readdirSync(path.join(dir, "database")).some((f) => /\.sqlite3?$/.test(f)); } catch { /* no folder */ }
    return { ...it, ok: there, say: `${there ? "its database (sqlite) is there" : "its database (sqlite) isn't there"}.${off}` };
  }
  const c = db.connection ?? {}, host = String(c.host || "127.0.0.1"), port = Number(c.port) || (kind.startsWith("postgres") ? 5432 : 3306);
  const lacks = [!db.database && "the name of its database", !c.user && "its user"].filter(Boolean).join(" and ");
  if (lacks) return { ...it, ok: false, say: `${kind}: db.config.json lacks ${lacks}.${off}` };
  const up = await reaches(host, port);
  return { ...it, ok: up || (off ? null : false), say: `${up ? `its database server (${kind}) answers` : `its database server (${kind}, port ${port}) doesn't answer`}.${off}` };
}

export async function projectState(root: string, signal?: AbortSignal): Promise<Fact[]> {
  const branch = branchOf(root);
  const git: Fact = { of: "git", name: isStudio(root) ? "Studio" : "the framework", ok: branch === null ? false : null, say: branch === null ? "without its repository" : branch ? `on the branch ${branch}` : "at a version, that isn't changed" };
  if (isStudio(root)) return [git, ...libraries(root)];
  let sites: string[] = [];
  try { sites = fs.readdirSync(path.join(root, "sites"), { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(root, "sites", d.name, "config.json"))).map((d) => d.name); } catch { /* none */ }
  const [status, build, ...each] = await Promise.all([serverStatus(root).catch(() => "stopped"), built(root, signal), ...sites.map((s) => site(root, s))]);
  return [
    { of: "server", name: "the server", ok: status === "online", say: `${status === "online" ? "running" : status === "errored" ? "it doesn't start: its log says why" : status}, in ${inProduction(root) ? "production" : "development"}` },
    git, ...libraries(root), build, ...(each.length ? each : [{ of: "site" as const, name: "sites", ok: false, say: "there is none" }]),
  ];
}
