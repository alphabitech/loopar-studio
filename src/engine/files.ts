/**
 * What Studio writes: files of one app, never of the framework. Edits
 * are kept in memory (a Draft) until they are approved; what they replace is
 * kept aside, so they can be undone.
 */
import fs from "node:fs";
import path from "node:path";
import { diffLines, type DiffLine } from "../lib/diff-lines.ts";
import { withoutNumbers } from "../lib/source-reader.ts";
import { home } from "../loopar/instances.ts";
import { call } from "./loopar.ts";

/** Instead of a Loopar's folder: work that is of none yet (installing one). */
export const MACHINE = "@machine";
/** Where Studio keeps what it does in a Loopar: with it, and out of its git. */
export const studioDir = (root: string) => (root === MACHINE ? path.join(home(), "studio") : path.join(root, ".loopar/studio"));
const undoDir = (root: string) => path.join(studioDir(root), "undo");

const WRITABLE = /\.(ts|tsx|js|jsx|css|json|md)$/;
const SKIP = new Set(["node_modules", "dist", "build", "uploads", "backups"]);
const FRAMEWORK = "loopar";

export interface Change { path: string; before: string | null; after: string }
export interface FileDiff { path: string; added: number; removed: number; created: boolean; lines: DiffLine[] }

export const appDir = (root: string, app: string) => path.join(root, "apps", app);

/** The absolute path of a file of `app` Studio may write; throws with the reason otherwise. */
export function writable(root: string, app: string, given: unknown): { rel: string; abs: string } {
  const rel = path.posix.normalize(String(given ?? "").trim().replace(/^\/+/, ""));
  const base = `apps/${app}/`;
  if (app === FRAMEWORK || !rel.startsWith(base)) throw new Error(`Only files of apps/${app}/ can be changed, not ${rel}. What the framework or another app does wrong is told to the user, not changed.`);
  const inside = rel.slice(base.length).split("/");
  if (rel === `${base}installer.json`) throw new Error("installer.json is written by Loopar: it isn't changed by hand.");
  if (inside.some((p) => p.startsWith(".") || SKIP.has(p)) || !WRITABLE.test(rel)) throw new Error(`${rel} isn't a file that can be changed here.`);
  const abs = path.join(root, rel);
  // A link may not lead out of the app: the nearest folder that exists decides.
  let real = abs;
  while (!fs.existsSync(real)) real = path.dirname(real);
  const from = path.relative(fs.realpathSync(appDir(root, app)), fs.realpathSync(real));
  if (from.startsWith("..") || path.isAbsolute(from)) throw new Error(`${rel} is outside the app.`);
  return { rel, abs };
}

const parses = (rel: string, content: string): string | null => {
  try {
    if (rel.endsWith(".json")) JSON.parse(content);
    const loader = /\.(tsx|ts|jsx|js)$/.exec(rel)?.[1] as "ts" | undefined;
    if (loader) new Bun.Transpiler({ loader }).transformSync(content);
    return null;
  } catch (e: any) {
    const all = e?.errors?.length ? e.errors : [e];
    return `${rel} doesn't parse: ${all.slice(0, 3).map((x: any) => `${x?.position?.line ? `line ${x.position.line}: ` : ""}${x?.message || x}`).join(" · ")}`;
  }
};

export class Draft {
  declare root: string;
  declare app: string;
  declare changes: Map<string, Change>;
  constructor(root: string, app: string) { this.root = root; this.app = app; this.changes = new Map(); }

  /** A file as it would be, or null when this draft doesn't touch it. */
  after(given: unknown) {
    return this.changes.get(path.posix.normalize(String(given ?? "").trim().replace(/^\/+/, "")))?.after ?? null;
  }

  #current(rel: string, abs: string) {
    return this.changes.get(rel)?.after ?? (fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null);
  }

  #put(rel: string, abs: string, after: string) {
    const before = this.changes.has(rel) ? this.changes.get(rel)!.before : fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null;
    if (before === after) this.changes.delete(rel);
    else this.changes.set(rel, { path: rel, before, after });
  }

  edit(given: unknown, oldText: unknown, newText: unknown) {
    const { rel, abs } = writable(this.root, this.app, given);
    const now = this.#current(rel, abs);
    if (now === null) throw new Error(`${rel} doesn't exist: write_file creates it.`);
    const old = String(oldText ?? "");
    if (!old) throw new Error("old_text is empty.");
    // Copied from a numbered part, with its numbers.
    const [find, put] = now.includes(old) ? [old, String(newText ?? "")] : [withoutNumbers(old), withoutNumbers(String(newText ?? ""))];
    const times = now.split(find).length - 1;
    if (times !== 1) throw new Error(times ? `That text is ${times} times in ${rel}: give more of what surrounds it.` : `That text isn't in ${rel}: read it again and copy it exactly.`);
    this.#put(rel, abs, now.replace(find, () => put));
    return { ok: true, path: rel };
  }

  rel(given: unknown) { return writable(this.root, this.app, given).rel; }

  write(given: unknown, content: unknown) {
    const { rel, abs } = writable(this.root, this.app, given);
    // Its files alone aren't an entity: its record, its table and its line in installer.json are written by the desk.
    if (rel.endsWith(".def.ts") && !fs.existsSync(abs)) throw new Error(`${rel} would be a new entity or page, and those aren't made by writing their files: they would have no table and couldn't be opened. make_entities is how they are made; without it, tell the user to make it in the desk, and that you go on from there.`);
    this.#put(rel, abs, String(content ?? ""));
    return { ok: true, path: rel };
  }

  /** What doesn't even parse: said before it is proposed. */
  problems() {
    return [...this.changes.values()].map((c) => parses(c.path, c.after)).filter(Boolean) as string[];
  }

  list() { return [...this.changes.values()]; }
}

export function diffOf(c: Change): FileDiff {
  const lines = diffLines(c.before ?? "", c.after);
  return { path: c.path, created: c.before === null, added: lines.filter((l) => l.t === "+").length, removed: lines.filter((l) => l.t === "-").length, lines };
}

// ─── writing, and going back ─────────────────────────────────────────────────

/** What takes a change back: the files it replaced, or the build of an app (made by Loopar itself, in a site). */
export interface Undo { id: string; app: string; at: number; changes: Change[]; build?: { id: string; site: string; /** Not a whole app: what of it. */ part?: string } }

export function keepUndo(root: string, { id, ...undo }: Undo) {
  fs.mkdirSync(undoDir(root), { recursive: true });
  fs.writeFileSync(path.join(undoDir(root), `${id}.json`), JSON.stringify(undo), { mode: 0o600 });
}

/** Write the changes, if every file is still as it was read. What they replace is kept under `id`. */
export function applyChanges(root: string, app: string, id: string, changes: Change[]) {
  const all = changes.map((c) => ({ ...c, abs: writable(root, app, c.path).abs }));
  const moved = all.filter((c) => (fs.existsSync(c.abs) ? fs.readFileSync(c.abs, "utf8") : null) !== c.before);
  if (moved.length) throw new Error(`Changed since it was read: ${moved.map((c) => c.path).join(", ")}. Nothing was written; ask for it again.`);
  keepUndo(root, { id, app, at: Date.now(), changes });
  for (const c of all) {
    fs.mkdirSync(path.dirname(c.abs), { recursive: true });
    fs.writeFileSync(c.abs, c.after);
  }
}

/** The last change that can be undone in `app`. */
export function lastUndo(root: string, app: string): Undo | null {
  let names: string[] = [];
  try { names = fs.readdirSync(undoDir(root)).filter((f) => f.endsWith(".json")); } catch { return null; }
  for (const name of names.sort().reverse()) {
    try {
      const u = JSON.parse(fs.readFileSync(path.join(undoDir(root), name), "utf8"));
      if (u.app === app) return { ...u, id: name.slice(0, -5) };
    } catch { /* unreadable: the one before */ }
  }
  return null;
}

/** Put back what the last change of `app` replaced; what you wrote since then is never lost. */
export async function undo(root: string, app: string) {
  const u = lastUndo(root, app);
  if (!u) throw new Error(`Studio has changed nothing to undo in ${app}.`);
  const drop = () => fs.unlinkSync(path.join(undoDir(root), `${u.id}.json`));
  if (u.build) {
    const { undone } = await call(root, "build-undo", { id: u.build.id, site: u.build.site }, { timeoutMs: 10 * 60_000 });
    drop();
    return undone;
  }
  const all = u.changes.map((c) => ({ ...c, abs: writable(root, app, c.path).abs }));
  const touched = all.filter((c) => (fs.existsSync(c.abs) ? fs.readFileSync(c.abs, "utf8") : null) !== c.after);
  if (touched.length) throw new Error(`Edited after Studio: ${touched.map((c) => c.path).join(", ")}. Undoing would lose that; nothing was touched.`);
  for (const c of all) { if (c.before === null) fs.unlinkSync(c.abs); else fs.writeFileSync(c.abs, c.before); }
  drop();
  return u.changes.map((c) => c.path);
}
