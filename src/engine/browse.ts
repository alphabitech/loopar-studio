/** The files of an app, or of the framework, for who edits them by hand: what there is, reading one and keeping it. */
import fs from "node:fs";
import path from "node:path";
import { appDir, baseOf, FRAMEWORK, FRAMEWORK_CODE, hashOf, hiddenPart, parses, TEXT, writable } from "./files.ts";

const MAX = 2_000_000;

/** Their paths, from the root. */
export function filesIn(root: string, app: string) {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      if (hiddenPart(e.name)) continue;
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (e.isFile() && TEXT.test(e.name)) out.push(rel);
    }
  };
  for (const dir of app === FRAMEWORK ? FRAMEWORK_CODE : [`apps/${app}`]) if (fs.existsSync(path.join(root, dir))) walk(dir);
  return out.sort();
}

/** A text found: its line, and the piece of it that is shown, with where the text is there (`at`) and in the line (`column`). */
export interface Hit { line: number; column: number; text: string; at: number }
export interface Found { file: string; hits: Hit[]; /** How many times, those that aren't shown too. */ count: number }
const MAX_HITS = 400, OF_A_FILE = 20, AROUND = 160;

/** Where a text is in the files of those apps, whatever its case. */
export async function searchIn(root: string, apps: string[], text: string): Promise<{ found: Found[]; more: boolean }> {
  const wanted = text.toLowerCase(), found: Found[] = [];
  if (wanted.trim().length < 2) return { found, more: false };
  const files = [...new Set(apps.flatMap((a) => filesIn(root, a)))];
  let hits = 0;
  for (let i = 0; i < files.length; i += 40) {
    if (hits >= MAX_HITS) return { found, more: true };
    const texts = await Promise.all(files.slice(i, i + 40).map(async (file) => {
      const f = Bun.file(path.join(root, file));
      return { file, content: f.size > MAX ? "" : await f.text().catch(() => "") };
    }));
    for (const { file, content } of texts) {
      if (!content.toLowerCase().includes(wanted)) continue;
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

function inside(root: string, app: string, given: string) {
  const rel = path.posix.normalize(given).replace(/^\/+/, "");
  const roots = app === FRAMEWORK ? FRAMEWORK_CODE.map((d) => `${d}/`) : [baseOf(app)];
  if (!roots.some((r) => rel.startsWith(r)) || rel.split("/").some(hiddenPart) || !TEXT.test(rel)) throw new Error(`${rel} isn't a file that is opened here.`);
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) throw new Error(`${rel} isn't there any more.`);
  const from = path.relative(fs.realpathSync(appDir(root, app)), fs.realpathSync(abs));
  if (from.startsWith("..") || path.isAbsolute(from)) throw new Error(`${rel} is outside of it.`);
  return { rel, abs };
}

/** What the code of an app uses, of Loopar and of the other apps: it is followed there, only to be read. */
function around(root: string, app: string, given: string) {
  const rel = path.posix.normalize(given).replace(/^\/+/, ""), base = `${rel.split("/")[0]}`;
  if (!["apps", "packages"].includes(base) || (app !== FRAMEWORK && rel.startsWith(baseOf(app))) || rel.split("/").some(hiddenPart) || !/\.(ts|tsx|js|jsx|css)$/.test(rel)) return null;
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return null;
  const from = path.relative(fs.realpathSync(path.join(root, base)), fs.realpathSync(abs));
  return from.startsWith("..") || path.isAbsolute(from) ? null : { rel, abs };
}

export function open(root: string, app: string, given: string) {
  const other = around(root, app, given), { rel, abs } = other ?? inside(root, app, given);
  if (fs.statSync(abs).size > MAX) throw new Error(`${rel} is too big to be edited here.`);
  const content = fs.readFileSync(abs, "utf8");
  let why = "";
  try { writable(root, app, rel); } catch (e: any) { why = other ? `It is of ${/^apps\/(?!loopar\/)([^/]+)/.exec(rel)?.[1] ?? "Loopar"}, and what ${app === FRAMEWORK ? "the framework" : app} uses of it is seen here.` : e.message; }
  return { path: rel, content, hash: hashOf(content), /** Why it can only be read. */ why };
}

/** `hash`: of the file as it was opened; null, a new one. */
export function keep(root: string, app: string, given: string, content: string, hash: string | null) {
  const { rel, abs } = writable(root, app, given);
  const there = fs.existsSync(abs);
  if (!there && rel.endsWith(".def.ts")) throw new Error("An entity or a page isn't made by writing its file: it would have no table. Ask for it, or make it in the desk.");
  if (there !== (hash !== null) || (there && hashOf(fs.readFileSync(abs, "utf8")) !== hash)) throw Object.assign(new Error(there ? `${rel} changed since you opened it.` : `${rel} isn't there any more.`), { code: "MOVED" });
  const wrong = parses(rel, content);
  if (wrong) throw Object.assign(new Error(wrong), { code: "WRONG" });
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  return { path: rel, hash: hashOf(content) };
}
