/**
 * A conversation: the pieces of work that follow one another. What it knows
 * of each file, and what the next piece is told of the ones before.
 */
import fs from "node:fs";
import path from "node:path";
import { kindOf } from "../lib/kinds.ts";
import { withoutKeys } from "../lib/redact.ts";
import { part } from "../lib/source-reader.ts";
import { toldCommand } from "./command.ts";
import { thread, type Session } from "./session.ts";

/** What a conversation did with a file, the least first. */
const USES = ["asked", "read", "proposed", "changed"] as const;
export type Use = (typeof USES)[number];

/** The files it knew at some point, each with the most it did with it. */
export function knew(turns: Session[]) {
  const all: Record<string, Use> = {};
  const note = (file: string, use: Use) => { if (!all[file] || USES.indexOf(use) > USES.indexOf(all[file])) all[file] = use; };
  for (const s of turns) {
    if (s.look) note(s.look.file, "asked");
    for (const f of s.seen ?? []) note(f, "read");
    for (const f of s.findings ?? []) if (f.file) note(f.file, "read");
    for (const d of s.diffs ?? []) note(d.path, s.applied ? "changed" : "proposed");
  }
  return all;
}

const short = (text: string, max: number) => { const t = text.trim().replace(/\s+/g, " "); return t.length > max ? `${t.slice(0, max)}…` : t; };
const wordsOf = (s: Session) => s.title || s.text || { apply: "Write it", build: "Make it", analyze: "Review it", repair: "Repair it" }[s.task as string] || s.task;
const wrote = (s: Session) => (s.diffs?.length ? ` You proposed a change of ${s.diffs.map((d) => d.path).join(", ")}, ${s.applied ? "and it was written" : "and it was not written"}.` : "");

/** The last one whole, those before in a line each, and the files it knows. */
export function before(root: string, s: Session) {
  if (!s.after) return "";
  const turns = thread(root, s.id).filter((t) => t.id !== s.id), last = turns.at(-1);
  if (!last) return "";
  const old = turns.slice(0, -1).filter((t) => t.task !== "apply").slice(-12)
    .map((t) => `- ${t.app !== s.app ? "(in another part) " : ""}The user: "${short(wordsOf(t), 300)}". You: ${short(t.answer || t.error, 500)}${wrote(t)}`);
  const files = Object.entries(knew(turns)).slice(-60).map(([f, use]) => `${f} (${use})`);
  return `[Note of the application, what came before in this conversation.
${old.length ? `Earlier:\n${old.join("\n").slice(-9000)}\n` : ""}Last: the user asked "${last.text || wordsOf(last)}". You answered: ${[last.answer, ...(last.findings || []).map((f, i) => `${i + 1}. ${f.title} (${f.file}:${f.line}) ${f.why}`)].join("\n").slice(0, 6000)}${wrote(last)}${files.length ? `\nFiles of this conversation: ${files.join(", ")}. They may have changed since: read again what you need.` : ""}]`;
}

/** For who has the conversation whole: what happened after it, which it wasn't there for. */
export function since(of: Session, turns: Session[], app: string) {
  const one = (t: Session) => {
    if (t.task === "apply" && t.app === app) return t.applied ? `- What you proposed was written. ${short(t.answer || t.error, 500)}` : `- What you proposed could not be written: ${short(t.error, 500)}`;
    if (t.task === "build") return `- It was made: ${(t.list ?? []).join(", ")}. ${short(t.answer || t.error, 500)}`;
    if (t.command) return `- ${t.discarded || t.command.state === "waiting" ? `You asked the user to run \`${t.command.line}\`, and they didn't.` : t.command.state === "running" ? `\`${t.command.line}\` is still running.` : toldCommand(t.command)}`;
    if (t.discarded) return `- The user: "${short(wordsOf(t), 300)}". What you proposed for it was discarded: the user doesn't want it.`;
    return `- ${t.app !== app ? "(In another part) " : ""}The user: "${short(wordsOf(t), 300)}". Answered: ${short(t.answer || t.error, 1500)}${wrote(t)}`;
  };
  return [
    ...(of.status === "stopped" ? ["- The user stopped you before you ended."] : of.status === "failed" ? [`- You were cut before you ended: ${short(of.error, 400)}`] : []),
    ...turns.slice(-12).map(one),
  ];
}

/** What the user has in front while asking: a file, and what is selected of it. `known`: it read the file already, and it is the same. */
export function inFront(root: string, look: Session["look"], known = false) {
  if (!look) return "";
  let text = "";
  try { text = fs.readFileSync(path.join(root, look.file), "utf8"); } catch { return ""; }
  const kind = kindOf(look.file), { from, to, unsaved } = look;
  // Of where keys are, only that it is open: neither what is selected nor what the editor says of it.
  if (kind !== "code" && kind !== "config") return `[Note of the application: the user has ${look.file} open. What it has isn't told to you.]`;
  const clean = (t: string) => (kind === "config" ? withoutKeys(t) : t), selected = kind === "config" ? "(part of a setting: it may be a key, and isn't told to you)" : look.text, errors = look.errors && clean(look.errors);
  text = clean(text);
  const seen = part(text, from > 80 ? from - 40 : 1);
  return `[Note of the application: the user has ${look.file} open${from ? `, with this of it selected (line${to > from ? `s ${from} to ${to}` : ` ${from}`}):\n<selected>\n${selected}\n</selected>\n` : ". "}"This", "here" or "the file" is that. If what is asked isn't about it, leave it aside.${unsaved ? ` It has changes that aren't saved: ${known ? "what you read" : "below"} is what is saved.` : ""}${errors ? ` The editor refused to save it, and this is what the user sees:\n<errors>\n${errors}\n</errors>\nIt checks with the types the file reaches: if the code is right, say so.\n` : ""}${known ? " You read it already, and it is the same]" : `
<file path="${look.file}">
${JSON.stringify(seen)}
</file>]`}`;
}
