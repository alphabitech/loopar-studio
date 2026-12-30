/**
 * What the model is told of how an app is made. Each Loopar brings its own
 * guide, of its version (packages/loopar/guide), and so may the apps this one
 * is built on (apps/<app>/guide): a file per topic, "# Title" and
 * "> when to read it" first. It gets a line of each, and reads the ones it
 * needs. They are files: with the server down, or broken, they are there.
 */
import fs from "node:fs";
import path from "node:path";
import { appDir, FRAMEWORK, STUDIO } from "./files.ts";
import { guidesFor } from "./extensions.ts";

export interface Topic { name: string; title: string; when: string; text: string; /** Files it is about, as globs: "> files: …", its third line. */ files: string[] }

function topicsIn(dir: string, prefix = ""): Topic[] {
  let files: string[] = [];
  try { files = fs.readdirSync(dir).filter((f) => f.endsWith(".md") && f !== "README.md").sort(); } catch { return []; }
  return files.flatMap((f) => {
    const text = fs.readFileSync(path.join(dir, f), "utf8").slice(0, 20_000);
    const [, title, when] = /^# (.+)\n+> (.+)/.exec(text) || [];
    const files = /^# .+\n+> .+\n> files: (.+)/.exec(text)?.[1]?.split(/,\s*/) ?? [];
    return title ? [{ name: prefix + f.slice(0, -3), title, when, text, files }] : [];
  });
}

/** What `app` requires, and what those do. */
function below(root: string, app: string, seen = new Set<string>()): string[] {
  let requires = "";
  try { requires = JSON.parse(fs.readFileSync(path.join(appDir(root, app), "installer.json"), "utf8")).documents?.[`App:${app}`]?.requires || ""; } catch { /* none */ }
  for (const a of String(requires).split(/[\s,]+/).filter(Boolean)) if (!seen.has(a) && a !== app) { seen.add(a); below(root, a, seen); }
  return [...seen];
}

/** `STUDIO_NO_GUIDE`: as it was without one, to compare (bench/). */
export const topicsFor = (root: string, app: string): Topic[] => (process.env.STUDIO_NO_GUIDE ? [] : [
  ...topicsIn(path.join(root, "packages/loopar/guide")),
  // Of an extension: what comes later is what counts, for a topic of the same name.
  ...(app === STUDIO ? [] : guidesFor(app === FRAMEWORK)).flatMap((dir) => topicsIn(dir)),
  ...below(root, app).flatMap((a) => topicsIn(path.join(appDir(root, a), "guide"), `${a}/`)),
]);

/** What has to be known before writing a file, by what the file is. */
export function topicOf(rel: string): string {
  const inside = rel.split("/").slice(2).join("/");
  if (inside.startsWith("test/")) return "tests";
  if (inside.startsWith("migrations/") || /^jobs\.[tj]s$/.test(inside)) return "background";
  if (/^installer\.[tj]s$/.test(inside)) return "permissions";
  if (inside.includes("/client/") || /\.(tsx|jsx|css)$/.test(inside)) return "client";
  if (inside.endsWith(".def.ts")) return "definition";
  if (/-controller\.[tj]s$/.test(inside)) return "routes";
  if (/\.api\.[tj]s$/.test(inside)) return "other-apps";
  if (/^modules\/[^/]+\/entities\/([^/]+)\/\1\.[tj]s$/.test(inside)) return "model";
  return /\.[tj]s$/.test(inside) ? "data" : "";
}

/** The guide along one conversation: what was read isn't told twice. */
export class Guide {
  declare of: string;
  declare topics: Topic[];
  declare read: Set<string>;
  declare start: Topic[];
  constructor(root: string, app: string, first: string[]) {
    this.topics = [...new Map(topicsFor(root, app).map((t) => [t.name, t])).values()];
    this.of = app;
    this.start = this.topics.filter((t) => first.includes(t.name));
    this.read = new Set(this.start.map((t) => t.name));
  }

  /** For the instructions; "" when this Loopar has no guide. */
  get text() {
    if (!this.topics.length) return "";
    return `How ${this.of === FRAMEWORK ? "Loopar and its apps are" : "an app is"} made here, by topics:
${this.topics.map((t) => `- ${t.name}: ${t.when}`).join("\n")}
Before you change something, or say how it is done, read the ones it touches with read_guide, all in one call. They are of this version of Loopar: when they and what you remember disagree, they are right.${this.start.map((t) => `\n\n<guide topic="${t.name}">\n${t.text.trim()}\n</guide>`).join("")}`;
  }

  take(names: unknown) {
    const asked = (Array.isArray(names) ? names : [names]).map((n) => String(n ?? "").trim().toLowerCase().replace(/\.md$/, ""));
    const found = this.topics.filter((t) => asked.includes(t.name));
    const fresh = found.filter((t) => !this.read.has(t.name));
    for (const t of fresh) this.read.add(t.name);
    const unknown = asked.filter((n) => !this.topics.some((t) => t.name === n));
    return {
      ...Object.fromEntries(fresh.map((t) => [t.name, t.text])),
      ...(found.length > fresh.length ? { already_read: found.filter((t) => !fresh.includes(t)).map((t) => t.name) } : {}),
      ...(unknown.length ? { error: `There is no topic ${unknown.join(", ")}. There are: ${this.topics.map((t) => t.name).join(", ")}` } : {}),
    };
  }

  /** The first time it writes a kind of file without having read how it is written, it reads it. */
  before(rel: string) {
    const t = this.topics.find((x) => x.files.some((g) => new Bun.Glob(g).match(rel))) ?? this.topics.find((x) => rel.startsWith("apps/") && x.name === topicOf(rel));
    if (!t || this.read.has(t.name)) return;
    this.read.add(t.name);
    throw new Error(`Not written yet: this is how a file like ${rel} is made here. Read it, correct what you were going to write if it needs it, and send it again.\n\n${t.text}`);
  }
}
