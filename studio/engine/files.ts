/**
 * What Studio writes, of all the folder of a Loopar: its apps, the framework
 * where it is developed, and its settings. Edits are kept in memory (a Draft)
 * until they are approved; what they replace is kept aside, so they can be undone.
 */
import fs from "node:fs";
import path from "node:path";
import { diffLines, type DiffLine } from "../lib/diff-lines.ts";
import { kindOf, partOf } from "../lib/kinds.ts";
import { HIDDEN } from "../lib/redact.ts";
import { FRAMEWORK_CODE, withoutNumbers } from "../lib/source-reader.ts";
import { home, isStudio } from "../loopar/instances.ts";
import { call } from "./loopar.ts";

/** Instead of a Loopar's folder: work that is of none yet (installing one). */
export const MACHINE = "@machine";
/** Where Studio keeps what it does in a Loopar: with it, and out of its git. Of itself, apart: its repository is public. */
export const studioDir = (root: string) => (root === MACHINE ? path.join(home(), "studio") : isStudio(root) ? path.join(home(), "studio-itself") : path.join(root, ".loopar/studio"));
const undoDir = (root: string) => path.join(studioDir(root), "undo");

/** Text that is worked on. What else there is, is seen by what it has (browse.ts). */
export const TEXT = /\.(ts|tsx|js|jsx|css|json|md|html|toml|ya?ml)$/;
/** Loopar itself, worked on as one more app: its repository is the whole Loopar. */
export const FRAMEWORK = "loopar";
export { FRAMEWORK_CODE };

/** Studio itself, in its own folder (itself.ts): the only thing there is there. */
export const STUDIO = "@studio";
/** What is worked on is the repository of the folder, and not an app in it. */
export const whole = (app: string) => app === FRAMEWORK || app === STUDIO;
export interface Change { path: string; before: string | null; after: string }
export interface FileDiff { path: string; added: number; removed: number; created: boolean; lines: DiffLine[] }

/** To know whether a file is still as it was. */
export const hashOf = (text: string) => new Bun.CryptoHasher("sha1").update(text).digest("hex").slice(0, 16);

export const appDir = (root: string, app: string) => (whole(app) ? root : path.join(root, "apps", app));
/** How its files start, from the root. */
export const baseOf = (app: string) => (whole(app) ? "" : `apps/${app}/`);
export const installerOf = (root: string, app: string) => path.join(root, "apps", app, "installer.json");

const jsonOf = (file: string) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; } };

/** In production nothing of its code is changed: it is kept running, and looked into. */
export const inProduction = (root: string) => { if (isStudio(root)) return false; const core = jsonOf(path.join(root, "config/core.json")); return !!(core.sourceLock ?? (core.nodeEnv === "production")); };

/** The branch a repository is in; "" when it is at a version, that doesn't change any more; null when there is none. */
export function branchOf(dir: string): string | null {
  try {
    let git = path.join(dir, ".git");
    // Of another tree of the same repository, it is a file that says where.
    if (fs.statSync(git).isFile()) git = path.resolve(dir, fs.readFileSync(git, "utf8").replace(/^gitdir:\s*/, "").trim());
    return /^ref: refs\/heads\/(.+)/.exec(fs.readFileSync(path.join(git, "HEAD"), "utf8").trim())?.[1] ?? "";
  } catch { return null; }
}

/** Why the framework isn't changed in this Loopar, or "": it is where it is developed, on a branch. */
export function coreShut(root: string) {
  if (inProduction(root)) return "This Loopar is in production: Loopar is changed where it is developed.";
  const branch = branchOf(root);
  if (branch === null) return "This Loopar was installed without its repository: what is changed in it couldn't reach any other, and an update would lose it.";
  return branch ? "" : "This Loopar is at a version, and a version doesn't change any more. Open a branch from it (git switch -c), or change Loopar where it is on one.";
}

const ONCE = "This server is in production: apps are changed where they are developed, not here.";
/** What is written by hand has the look of its files; a model, besides, says what it changes and is told why it can't. */
export interface Writer { hand?: boolean }

/** The absolute path of a file that may be written; throws with the reason otherwise. */
export function writable(root: string, given: unknown, { hand = false }: Writer = {}): { rel: string; abs: string } {
  const rel = path.posix.normalize(String(given ?? "").trim().replace(/^\/+/, "")), kind = kindOf(rel);
  if (!rel || rel === "." || rel === ".." || rel.startsWith("../") || rel.endsWith("/") || rel.includes("\0")) throw new Error(`${rel || "That"} isn't a file of this project.`);
  if (kind === "made") throw new Error(`${rel} is made by a program: what is changed in it is lost the next time.`);
  if (kind === "data") throw new Error(`${rel} is what a site keeps: it isn't changed from here.`);
  if (kind === "secret" && !hand) throw new Error(`${rel} is where keys are: tell the user what to change in it.`);
  const part = isStudio(root) ? STUDIO : partOf(rel);
  // What takes a server down may be a setting, and that doesn't come with git: by hand, it can be put right there.
  if (inProduction(root) && !(hand && kind !== "code")) throw new Error(ONCE);
  if (part === FRAMEWORK && kind === "code") { const shut = coreShut(root); if (shut) throw new Error(shut); }
  if (part && part !== FRAMEWORK && part !== STUDIO && !fs.existsSync(path.join(root, "apps", part))) throw new Error(`There is no app ${part}. A new one is made with /new, not by writing its files.`);
  if (!hand) {
    if (kind === "code" && !TEXT.test(rel) && !fs.existsSync(path.join(root, rel))) throw new Error(`${rel} isn't a kind of file that is made here.`);
    if (/^apps\/[^/]+\/installer\.json$/.test(rel)) throw new Error("installer.json is written by Loopar: it isn't changed by hand.");
    if (kind === "config" && !fs.existsSync(path.join(root, rel))) throw new Error("A setting that isn't there isn't made by writing it: tell the user where it is made.");
  }
  const abs = path.join(root, rel);
  // A link may not lead out: the nearest folder that exists decides. An app may be one itself.
  let real = abs;
  while (!fs.existsSync(real)) real = path.dirname(real);
  const base = part && part !== STUDIO && part !== FRAMEWORK ? path.join(root, "apps", part) : root, from = path.relative(fs.realpathSync(base), fs.realpathSync(real));
  if (from.startsWith("..") || path.isAbsolute(from)) throw new Error(`${rel} is outside of this project.`);
  return { rel, abs };
}

export const parses = (rel: string, content: string): string | null => {
  try {
    // With comments, those of TypeScript.
    if (rel.endsWith(".json")) (/(^|\/)tsconfig[^/]*$/.test(rel) ? Bun.JSONC : JSON).parse(content);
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
  declare changes: Map<string, Change>;
  constructor(root: string) { this.root = root; this.changes = new Map(); }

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
    const { rel, abs } = writable(this.root, given);
    if ([oldText, newText].some((t) => String(t ?? "").includes(HIDDEN))) throw new Error(`${HIDDEN} is where a key is: leave that line as it is, and change others.`);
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

  rel(given: unknown) { return writable(this.root, given).rel; }

  write(given: unknown, content: unknown) {
    const { rel, abs } = writable(this.root, given);
    if (kindOf(rel) === "config") throw new Error("It has keys that you don't see, and they would be lost: change a text of it with edit_file.");
    // Its files alone aren't an entity: its record, its table and its line in installer.json are written by the desk.
    if (rel.startsWith("apps/") && rel.endsWith(".def.ts") && !fs.existsSync(abs)) throw new Error(`${rel} would be a new entity or page, and those aren't made by writing their files: they would have no table and couldn't be opened. make_entities is how they are made; without it, tell the user to make it in the desk, and that you go on from there.`);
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

/** What of the project some files are of: apps, the framework. What is of the server is of none. */
export const partsOf = (root: string, files: string[]) => (isStudio(root) ? [STUDIO] : [...new Set(files.map(partOf).filter(Boolean))]);

/** Write the changes, if every file is still as it was read. What they replace is kept under `id`. */
export function applyChanges(root: string, app: string, id: string, changes: Change[]) {
  const all = changes.map((c) => ({ ...c, abs: writable(root, c.path).abs }));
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
  const all = u.changes.map((c) => ({ ...c, abs: writable(root, c.path).abs }));
  const touched = all.filter((c) => (fs.existsSync(c.abs) ? fs.readFileSync(c.abs, "utf8") : null) !== c.after);
  if (touched.length) throw new Error(`Edited after Studio: ${touched.map((c) => c.path).join(", ")}. Undoing would lose that; nothing was touched.`);
  for (const c of all) { if (c.before === null) fs.unlinkSync(c.abs); else fs.writeFileSync(c.abs, c.before); }
  drop();
  return u.changes.map((c) => c.path);
}
