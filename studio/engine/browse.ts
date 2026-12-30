/**
 * The folder of a Loopar for who works in it by hand: what there is, reading a
 * file and keeping it, and making, moving and taking away. It is the folder as
 * it is. What git ignores is there too, closed: it is read when it is opened,
 * and it isn't searched.
 */
import fs from "node:fs";
import path from "node:path";
import { kindOf, outOfGit, partOf } from "../lib/kinds.ts";
import { isStudio } from "../loopar/instances.ts";
import { FRAMEWORK, hashOf, inProduction, parses, STUDIO, TEXT, whole, writable } from "./files.ts";
import { git, reposOf } from "./git.ts";
import { putAside } from "./trash.ts";

const MAX = 2_000_000, MOST = 40_000;

/** `dim`: what git ignores and isn't of the project, that is opened apart. `marks`: what changed since the last commit, or git doesn't have. */
export interface Listed { files: string[]; folders: string[]; dim: { path: string; dir: boolean }[]; marks: Record<string, "M" | "U"> }

/** The code of an app, of the framework or of Studio: their paths, from the root. */
export function filesIn(root: string, app: string) {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      if (e.name.startsWith(".") || kindOf(rel) !== "code" || (app === FRAMEWORK && /^apps\/(?!loopar(\/|$))/.test(rel))) continue;
      if (e.isDirectory()) walk(rel);
      else if (e.isFile() && TEXT.test(e.name)) out.push(rel);
    }
  };
  walk(whole(app) ? "" : `apps/${app}`);
  return out.sort();
}

/** What each repository ignores, and what changed in it: `status` says both. */
async function told(root: string, app: string) {
  const base = whole(app) ? "" : `apps/${app}/`, ignored = new Set<string>(), marks: Listed["marks"] = {};
  const out = await git(path.join(root, base), ["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all", "--ignored=matching"]).catch(() => "");
  for (const line of out.split("\0")) {
    if (line.length < 4) continue;
    const at = `${base}${line.slice(3)}`;
    if (line.startsWith("!!")) ignored.add(at.replace(/\/$/, ""));
    else marks[at] = line.startsWith("??") || line.startsWith("A") ? "U" : "M";
  }
  return { ignored, marks };
}

export async function listed(root: string): Promise<Listed> {
  const repos = reposOf(root), all: Awaited<ReturnType<typeof told>>[] = [];
  // A few at a time: each asks git.
  for (let i = 0; i < repos.length; i += 6) all.push(...await Promise.all(repos.slice(i, i + 6).map((r) => told(root, r))));
  const ignored = new Set(all.flatMap((r) => [...r.ignored])), own = new Set(repos);
  const it: Listed = { files: [], folders: [], dim: [], marks: Object.assign({}, ...all.map((r) => r.marks)) };
  /** Of a folder without a repository, its kind says what a repository would. */
  const shut = (rel: string) => {
    const kind = kindOf(rel);
    if (kind === "data") return true;
    if (kind === "config" || kind === "secret" || /^(apps|sites)$/.test(rel) || /^apps\/[^/]+$/.test(rel) && !/\.\w+$/.test(rel)) return false;
    const part = partOf(rel);
    return ignored.has(rel) || (kind === "made" && !(own.has(part) || own.has(STUDIO)));
  };
  const walk = (dir: string) => {
    let here: fs.Dirent[];
    try { here = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return; }
    if (dir && !here.length) it.folders.push(dir);
    for (const e of here) {
      if (it.files.length > MOST) return;
      // As in any editor: they say nothing, and each app has one.
      if (/^\.(git|DS_Store)$/.test(e.name)) continue;
      const rel = dir ? `${dir}/${e.name}` : e.name;
      let isDir = e.isDirectory();
      if (e.isSymbolicLink()) try { isDir = fs.statSync(path.join(root, rel)).isDirectory(); } catch { /* it leads nowhere */ }
      // What a link leads to is seen where it is, but for an app.
      if (shut(rel) || (isDir && e.isSymbolicLink() && !/^apps\/[^/]+$/.test(rel))) it.dim.push({ path: rel, dir: isDir });
      else if (isDir) walk(rel);
      else it.files.push(rel);
    }
  };
  walk("");
  it.files.sort();
  return it;
}

/** What one of the closed ones has. */
export function inside(root: string, given: string) {
  const { rel, abs } = within(root, given), all = fs.readdirSync(abs, { withFileTypes: true });
  const isDir = (e: fs.Dirent) => { if (!e.isSymbolicLink()) return e.isDirectory(); try { return fs.statSync(path.join(abs, e.name)).isDirectory(); } catch { return false; } };
  return { list: all.slice(0, 1000).map((e) => ({ path: `${rel}/${e.name}`, dir: isDir(e) })), more: Math.max(0, all.length - 1000) };
}

/** A path of this folder and of nowhere else. */
function within(root: string, given: string) {
  const rel = path.posix.normalize(String(given)).replace(/^\/+|\/+$/g, "");
  if (!rel || rel === "." || rel === ".." || rel.startsWith("../") || rel.includes("\0")) throw new Error("That isn't of this project.");
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) throw new Error(`${rel} isn't there any more.`);
  const real = fs.realpathSync(abs), out = (base: string) => { const from = path.relative(fs.realpathSync(base), real); return from.startsWith("..") || path.isAbsolute(from); };
  const app = /^apps\/[^/]+/.exec(rel)?.[0];
  if (out(root) && !(app && !out(path.join(root, app)))) throw new Error(`${rel} is outside of it.`);
  return { rel, abs };
}

/** A text found: its line, and the piece of it that is shown, with where the text is there (`at`) and in the line (`column`). */
export interface Hit { line: number; column: number; text: string; at: number }
export interface Found { file: string; hits: Hit[]; /** How many times, those that aren't shown too. */ count: number }
const MAX_HITS = 400, OF_A_FILE = 20, AROUND = 160;
/** Lists that programs write: nobody looks for something there. */
const LISTS = /(^|\/)(bun|yarn|package-lock|pnpm-lock)\.(lock|json|yaml)$|\.(map|svg|png|jpe?g|gif|webp|ico|woff2?|ttf|pdf|mp4|zip)$/i;

/** Where a text is, whatever its case: in the code and the settings, not in what programs make. */
export async function searchIn(root: string, under: string, text: string): Promise<{ found: Found[]; more: boolean }> {
  const wanted = text.toLowerCase(), found: Found[] = [];
  if (wanted.trim().length < 2) return { found, more: false };
  const files = (await listed(root)).files.filter((f) => (!under || f.startsWith(`${under}/`)) && !LISTS.test(f));
  let hits = 0;
  for (let i = 0; i < files.length; i += 40) {
    if (hits >= MAX_HITS) return { found, more: true };
    const texts = await Promise.all(files.slice(i, i + 40).map(async (file) => {
      const f = Bun.file(path.join(root, file));
      return { file, content: f.size > MAX ? "" : await f.text().catch(() => "") };
    }));
    for (const { file, content } of texts) {
      if (!content.toLowerCase().includes(wanted) || content.slice(0, 8000).includes("\0")) continue;
      const one: Found = { file, hits: [], count: 0 };
      content.split("\n").forEach((l, n) => {
        const at = l.toLowerCase().indexOf(wanted);
        if (at < 0) return;
        one.count++;
        if (one.hits.length >= OF_A_FILE) return;
        // From where its code starts or, when it is far from there, from a bit before: where it is shown is narrow.
        const from = Math.min(l.length - l.trimStart().length, at), cut = at - from > 14, start = cut ? at - 8 : from;
        one.hits.push({ line: n + 1, column: at + 1, at: at - start + (cut ? 1 : 0), text: (cut ? "…" : "") + l.slice(start, start + AROUND).trimEnd() });
      });
      if (one.count) { found.push(one); hits += one.hits.length; }
    }
  }
  return { found, more: false };
}

export function open(root: string, given: string) {
  const { rel, abs } = within(root, given), it = fs.statSync(abs);
  if (!it.isFile()) throw new Error(`${rel} is a folder.`);
  if (it.size > MAX) throw new Error(`${rel} is too big to be opened here.`);
  const data = fs.readFileSync(abs);
  if (data.subarray(0, 8000).includes(0)) throw new Error(`${rel} isn't text.`);
  const content = data.toString("utf8");
  let why = "";
  try { writable(root, rel, { hand: true }); } catch (e: any) { why = e.message; }
  // What isn't UTF-8 would be spoilt when it is saved.
  if (!why && content.includes("\uFFFD") && !data.includes(Buffer.from("\uFFFD"))) why = "It isn't written in UTF-8.";
  return { path: rel, content, hash: hashOf(content), /** Why it can only be read. */ why };
}

/** `hash`: of the file as it was opened; null, a new one. What git doesn't keep is kept aside as it was. */
export function keep(root: string, given: string, content: string, hash: string | null) {
  const { rel, abs } = writable(root, given, { hand: true });
  const there = fs.existsSync(abs);
  if (!there && rel.endsWith(".def.ts")) throw new Error("An entity or a page isn't made by writing its file: it would have no table. Ask for it, or make it in the desk.");
  if (there !== (hash !== null) || (there && hashOf(fs.readFileSync(abs, "utf8")) !== hash)) throw Object.assign(new Error(there ? (hash === null ? `${rel} is there already.` : `${rel} changed since you opened it.`) : `${rel} isn't there any more.`), { code: "MOVED" });
  const wrong = parses(rel, content);
  if (wrong) throw Object.assign(new Error(wrong), { code: "WRONG" });
  if (there && outOfGit(rel)) putAside(root, rel, "before");
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, there ? {} : { mode: kindOf(rel) === "secret" ? 0o600 : 0o644 });
  return { path: rel, hash: hashOf(content) };
}

// ─── making, moving and taking away ──────────────────────────────────────────

/** An app or a site has records and tables: it isn't made, moved nor taken away as a folder. */
const REGISTERED = (root: string, rel: string) => {
  const app = /^apps\/([^/]+)$/.exec(rel)?.[1], site = /^sites\/([^/]+)$/.exec(rel)?.[1];
  if (app && (app === FRAMEWORK || fs.existsSync(path.join(root, rel, "installer.json")))) return `${app} is an app: it has tables and records in the sites that use it. It is taken away in the desk, in App Manager.`;
  if (site && fs.existsSync(path.join(root, rel, "config.json"))) return `${site} is a site, with its records. It is taken away in the desk, in Tenant Manager.`;
  return "";
};
/** What the project stands on. */
const FIXED = /^(apps|sites|packages|config|bin|package\.json|\.git|\.loopar)$/;

/** Something that is moved or taken away: it may be a folder, and then all in it goes. */
function movable(root: string, given: string) {
  const { rel, abs } = within(root, given);
  if (inProduction(root)) throw new Error("This server is in production: nothing is moved nor taken away here.");
  const no = REGISTERED(root, rel);
  if (no) throw new Error(no);
  if ((!isStudio(root) && FIXED.test(rel)) || /(^|\/)\.git(\/|$)/.test(rel) || /^\.loopar(\/|$)/.test(rel)) throw new Error(`${rel} isn't moved nor taken away: the project stands on it.`);
  if (kindOf(rel) === "data" || (kindOf(rel) === "config" && fs.statSync(abs).isDirectory())) throw new Error(`${rel} is what a site needs to work: it isn't moved nor taken away from here.`);
  // As one that is written: it says why not, when it isn't.
  if (kindOf(rel) !== "made") writable(root, fs.statSync(abs).isDirectory() ? `${rel}/x.ts` : rel, { hand: true });
  return { rel, abs };
}

const NAME = /^[^\\:*?"<>|\0]+$/;
/** A new file or folder; its folders are made with it. */
export function make(root: string, given: string, dir: boolean) {
  const { rel, abs } = writable(root, String(given).replace(/\/+$/, ""), { hand: true });
  if (!NAME.test(rel) || rel.split("/").some((p) => !p.trim() || p !== p.trim())) throw new Error("That name can't be used.");
  if (inProduction(root)) throw new Error("This server is in production: nothing is made here.");
  if (/^(apps|sites)\/[^/]+$/.test(rel)) throw new Error(rel.startsWith("apps/") ? "An app is made with /new: it needs more than its folder." : "A site is made in the desk, in Tenant Manager: it needs its database.");
  if (fs.existsSync(abs)) throw new Error(`${rel} is there already.`);
  if (dir) { fs.mkdirSync(abs, { recursive: true }); return { path: rel, dir }; }
  return { ...keep(root, rel, rel.endsWith(".json") ? "{}\n" : "", null), dir };
}

export function move(root: string, from: string, to: string) {
  const a = movable(root, from), b = writable(root, String(to).replace(/\/+$/, ""), { hand: true });
  if (kindOf(a.rel) === "made") throw new Error(`${a.rel} is made by a program: it would be made again where it was.`);
  if (!NAME.test(b.rel) || b.rel.split("/").some((p) => !p.trim() || p !== p.trim())) throw new Error("That name can't be used.");
  if (/^(apps|sites)\/[^/]+$/.test(b.rel)) throw new Error("An app or a site isn't made by moving a folder there.");
  if (`${b.rel}/`.startsWith(`${a.rel}/`) && a.rel !== b.rel) throw new Error("A folder can't go inside itself.");
  // On a Mac, one that only changes its capitals is the same file.
  if (fs.existsSync(b.abs) && fs.realpathSync(b.abs).toLowerCase() !== fs.realpathSync(a.abs).toLowerCase()) throw new Error(`${b.rel} is there already.`);
  fs.mkdirSync(path.dirname(b.abs), { recursive: true });
  fs.renameSync(a.abs, b.abs);
  return { from: a.rel, to: b.rel };
}

export function takeAway(root: string, given: string) { const { rel } = movable(root, given); return putAside(root, rel, "deleted"); }
