/**
 * What the model reads of a Loopar: any file of its folder, in parts when it
 * is long, and a search through its code. What each one is, kinds.ts says: of
 * the settings, without their keys; of records and of what programs make,
 * nothing. It reads the Loopar whose folder this process runs in (engine/run.ts).
 */
import fs from "node:fs";
import path from "node:path";
import { kindOf, type PathKind } from "./kinds.ts";
import { namesOf, withoutKeys } from "./redact.ts";

/** What a result may measure, as JSON: under the cut of the conversation. */
const PART = 36000;
const MAX_LINE = 2000;
const MAX_FOUND = 60;
const MAX_FILE = 2_000_000;
/** Asked each time: the bench goes to it once it is running. */
const rootOf = () => process.cwd();
/** Of a Loopar or, in the folder of Studio itself, of it. */
const itself = () => !fs.existsSync(path.join(rootOf(), "packages")) && fs.existsSync(path.join(rootOf(), "studio/index.ts"));
/** The repository of Loopar. The rest of its folder is of whoever uses it: sites, settings, other apps. */
export const FRAMEWORK_CODE = ["packages", "apps/loopar", "bin", "test", "app", "dev-databases", "CLAUDE.md", "README.md", "package.json", "main.html", "vite.config.ts", "bunfig.toml", ...["", ".base", ".client", ".server", ".aliases"].map((t) => `tsconfig${t}.json`)];
/** Where a search looks when it isn't told: what an app is made with. */
const USUAL = ["apps", "packages/loopar"];
/** Where a search looks: the texts of a translation, or a list of libraries, would be all that is found. */
const CODE = /\.(ts|tsx|js|jsx|css|html|ya?ml|toml|sh)$/;
const MAX_FOLDER = 300;

const clip = (line: string, max: number) => (line.length > max ? `${line.slice(0, max)}… (line cut)` : line);

/** Lines from `from`, numbered, up to what fits; `next_from` when there is more. */
export function part(content: string, from: unknown = 1) {
  const lines = content.replace(/\r?\n$/, "").split("\n");
  const start = Math.max(1, Math.floor(Number(from)) || 1);
  if (start > lines.length) return { error: `It has ${lines.length} lines.` };
  const out: string[] = [];
  let size = 0;
  for (let n = start; n <= lines.length; n++) {
    const line = `${n}| ${clip(lines[n - 1], MAX_LINE)}`;
    size += JSON.stringify(line).length;
    if (out.length && size > PART) break;
    out.push(line);
  }
  const last = start + out.length - 1;
  return {
    lines: lines.length,
    ...(last < lines.length ? { incomplete: `Lines ${start} to ${last} only. Go on with from: ${last + 1}`, next_from: last + 1 } : {}),
    content: out.join("\n"),
  };
}

/** Text copied from a numbered part, without its numbers. */
export function withoutNumbers(text: string) {
  const lines = text.split("\n");
  const numbered = lines.filter((l) => /^\d+\|( |$)/.test(l)).length;
  return numbered && lines.every((l) => !l || /^\d+\|( |$)/.test(l)) ? lines.map((l) => l.replace(/^\d+\| ?/, "")).join("\n") : text;
}

/** A place of the folder, as it is named from its root; null when it is out of it, or isn't there. */
function locate(given: unknown): { rel: string; file: string } | null {
  const rel = path.posix.normalize(String(given ?? "").trim().replace(/^\/+/, "").replace(/\/+$/, "") || ".");
  if (rel === ".." || rel.startsWith("../")) return null;
  const file = path.join(rootOf(), rel);
  try {
    // A link may not lead out of it either, nor to what isn't told.
    const inside = path.relative(fs.realpathSync(rootOf()), fs.realpathSync(file)).split(path.sep).join("/");
    return inside.startsWith("..") || path.isAbsolute(inside) || kindOf(inside) !== kindOf(rel) ? null : { rel, file };
  } catch { return null; }
}

const WHY: Record<Exclude<PathKind, "code" | "config">, string> = {
  secret: "It is where keys are kept: it is there, and what it has isn't told to you. If something of it is wrong, tell the user what to look at.",
  data: "It is what a site keeps, of its people: it isn't told to you. If it is there, and answers, is in project_state.",
  made: "It is made by a program, and isn't read: what is missing or old of it is in project_state.",
};

/** `text`: what it would be, instead of what is written. */
export function readSource(given: unknown, from?: unknown, text?: string | null) {
  const at = text == null ? locate(given) : { rel: path.posix.normalize(String(given).replace(/^\/+/, "")), file: "" };
  if (!at) return { error: "There is nothing there. Paths start at the root of the project: apps/…, packages/…; an empty one gives what the root has, and search_code finds them." };
  const { rel, file } = at, kind = kindOf(rel);
  if (text == null && fs.statSync(file).isDirectory()) {
    if (kind !== "code" && kind !== "config") return { error: WHY[kind] };
    const entries = fs.readdirSync(file, { withFileTypes: true }).filter((e) => !/^(\.git|\.DS_Store|_to_delete)$/.test(e.name));
    // What isn't read is named too: that it is there says something.
    const name = (e: fs.Dirent) => { const k = kindOf(rel === "." ? e.name : `${rel}/${e.name}`); return `${e.name}${e.isDirectory() ? "/" : ""}${k === "code" || k === "config" ? "" : ` (${k === "secret" ? "keys" : k === "data" ? "records" : "made by a program"})`}`; };
    return { folder: entries.slice(0, MAX_FOLDER).map(name).sort(), ...(entries.length > MAX_FOLDER ? { more: entries.length - MAX_FOLDER } : {}) };
  }
  if (kind === "secret" && /(^|\/)\.env/.test(rel)) return { names: namesOf(text ?? fs.readFileSync(file, "utf8")), note: "Only which names it has. [set]: it has a value, that isn't told to you." };
  if (kind !== "code" && kind !== "config") return { error: WHY[kind] };
  if (text == null && fs.statSync(file).size > MAX_FILE) return { error: "It is too big to be read." };
  const content = text ?? fs.readFileSync(file, "utf8");
  if (content.slice(0, 8000).includes("\0")) return { error: "It isn't text." };
  return kind === "config" ? { ...part(withoutKeys(content), from), note: "Settings: [hidden] is where a key is, that isn't told to you. They are changed with edit_file, a text of them without [hidden]." } : part(content, from);
}

async function* codeIn(dir: string): AsyncGenerator<string> {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, e.name);
    if (kindOf(path.relative(rootOf(), full).split(path.sep).join("/")) !== "code" || (e.isDirectory() && e.name.startsWith("."))) continue;
    if (e.isDirectory()) yield* codeIn(full);
    else if (e.isFile() && CODE.test(e.name)) yield full;
  }
}

/** Where a text is in the code, as `file:line: text`; case doesn't matter. */
export async function searchCode(query: unknown, folder?: unknown, usual = itself() ? ["."] : USUAL) {
  const wanted = String(query ?? "").trim().toLowerCase();
  if (wanted.length < 3) return { error: "Search for at least 3 characters." };
  const start = folder ? locate(folder) : null;
  if (folder && !start) return { error: "There is no such folder. Paths start at the root of the project." };
  const found: string[] = [];
  let total = 0;
  const look = async (file: string) => {
    if ((await fs.promises.stat(file)).size > MAX_FILE) return;
    const content = await fs.promises.readFile(file, "utf8");
    if (!content.toLowerCase().includes(wanted)) return;
    const name = path.relative(rootOf(), file).split(path.sep).join("/");
    content.split("\n").forEach((line, i) => {
      if (!line.toLowerCase().includes(wanted)) return;
      if (++total <= MAX_FOUND) found.push(`${name}:${i + 1}: ${clip(line.trim(), 200)}`);
    });
  };
  if (start && kindOf(start.rel) !== "code") return { error: "Only code is searched." };
  if (start && fs.statSync(start.file).isFile()) await look(start.file);
  else for (const root of start ? [start.file] : usual.map((r) => path.join(rootOf(), r))) {
    if (CODE.test(root)) { if (fs.existsSync(root)) await look(root); }
    else for await (const file of codeIn(root)) await look(file);
  }
  return { found, ...(total > found.length ? { more: total - found.length, hint: "Search in a folder, or for a longer text." } : {}) };
}
