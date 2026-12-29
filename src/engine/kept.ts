/**
 * What was said with the model, whole: what it read, did and answered, kept
 * beside the piece of work it was for. The one that follows goes on from
 * there, so it reads nothing twice, and the provider has it in its cache
 * already: that is why it only grows, and nothing before is ever rewritten
 * until it weighs too much. Then what it read goes first, which can be read
 * again. When there is none to go on from, talk.ts tells it in short.
 */
import fs from "node:fs";
import path from "node:path";
import { hashOf, studioDir, type Change } from "./files.ts";
import { thread, type Session } from "./session.ts";

/** About 60,000 tokens: over it, what was read long ago is left out. */
const HEAVY = 240_000;
/** What was read last, that stays. */
const RECENT = 80_000;
/** Of how many pieces of work it is kept. */
const KEEP = 60;
const LEFT_OUT = "[You read this before. It is left out now, to make room: read it again if you need it.]";

export interface Kept {
  app: string;
  /** Whose words they are: what a model reasoned is only for itself. */
  model: string;
  /** Of what it was told at the start: the guide and the rules. When they change, it starts again. */
  base: string;
  /** The topics of the guide it started with, and all it has read. */
  start: string[];
  topics: string[];
  /** The files it saw, each as it was then. */
  files: Record<string, string>;
  /** Those the app had. */
  list: string[];
  /** What it was editing. */
  draft: Change[];
  messages: any[];
}

/** `code`: of what an app has. `plan`: of what is to be made. */
export type Kind = "code" | "plan";
const dirOf = (root: string) => path.join(studioDir(root), "talks");
const fileOf = (root: string, id: string, kind: Kind) => path.join(dirOf(root), `${id}.${kind}`);

export function keep(root: string, id: string, kind: Kind, talk: Kept) {
  fs.mkdirSync(dirOf(root), { recursive: true, mode: 0o700 });
  const tmp = `${fileOf(root, id, kind)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(talk), { mode: 0o600 });
  fs.renameSync(tmp, fileOf(root, id, kind));
}

export function drop(root: string, id: string, kinds: Kind[] = ["code", "plan"]) { for (const k of kinds) fs.rmSync(fileOf(root, id, k), { force: true }); }

/** The old ones: those conversations go on from what is told of them. */
export function prune(root: string) {
  try { for (const old of fs.readdirSync(dirOf(root)).sort().reverse().slice(KEEP)) fs.rmSync(path.join(dirOf(root), old), { force: true }); } catch { /* none yet */ }
}

const weigh = (messages: any[]) => JSON.stringify(messages).length;

/** Leave out what tools gave long ago, here. True when that made room. */
export function lighten(messages: any[], recent = RECENT) {
  let after = 0, out = 0;
  for (const m of [...messages].reverse()) {
    if (m.role !== "tool") continue;
    const size = String(m.content ?? "").length;
    if (size > 400 && after + size > recent) { m.content = LEFT_OUT; out += size; } else after += size;
  }
  return out > 0;
}

/** Every call with its result, or no provider takes it: it was stopped, or it ended there. */
function closed(messages: any[]) {
  const out: any[] = [];
  let open: string[] = [];
  const close = () => { for (const id of open) out.push({ role: "tool", tool_call_id: id, content: "[It was stopped before this was done.]" }); open = []; };
  for (const m of messages) {
    if (m.role === "tool") open = open.filter((id) => id !== m.tool_call_id); else close();
    out.push(m);
    if (m.tool_calls) open = m.tool_calls.map((c: any) => c.id);
  }
  close();
  return out;
}

/** What to go on from in `s`, and what came after it was said. `baseOf`: what it would be told now, having started with those topics. */
export function recall(root: string, s: Session, kind: Kind, model: string, baseOf: (start: string[]) => string): { talk: Kept; of: Session; since: Session[] } | null {
  if (!s.after) return null;
  const turns = thread(root, s.id).filter((t) => t.id !== s.id);
  for (let i = turns.length - 1; i >= 0; i--) {
    let talk: Kept;
    try { talk = JSON.parse(fs.readFileSync(fileOf(root, turns[i]!.id, kind), "utf8")); } catch { continue; }
    if (kind === "code" && talk.app !== s.app) continue;
    if (talk.model !== model || talk.base !== baseOf(talk.start)) return null;
    talk.messages = closed(talk.messages);
    if (weigh(talk.messages) > HEAVY) {
      lighten(talk.messages);
      if (weigh(talk.messages) > HEAVY) return null;
      // Among what was left out there may be topics, and files.
      talk.topics = talk.start;
      talk.files = {};
    }
    return { talk, of: turns[i]!, since: turns.slice(i + 1) };
  }
  return null;
}

/** Those of `files` that aren't as they were seen. */
export function moved(root: string, files: Record<string, string>, draft: Change[]) {
  return Object.entries(files).filter(([f, hash]) => {
    const text = draft.find((c) => c.path === f)?.after ?? (() => { try { return fs.readFileSync(path.join(root, f), "utf8"); } catch { return null; } })();
    return text === null || hashOf(text) !== hash;
  }).map(([f]) => f);
}
