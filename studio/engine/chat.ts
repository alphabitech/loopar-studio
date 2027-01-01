/**
 * Studio's conversation with its model: it looks with tools, edits a
 * draft, and ends with words or by calling a tool that ends it. Every turn is
 * counted before the next one: at the limit it stops.
 */
import fs from "node:fs";
import { readChat, dropped } from "../lib/read-chat.ts";
import { readResponses, speaksResponses } from "../lib/read-responses.ts";
import { lighten } from "./kept.ts";
import type { Did } from "./session.ts";
import { chosen, costOf, money, noteSpend, readConfig, spentThisMonth, type Chosen } from "./settings.ts";

const MAX_TURNS = 40;
/** All it may read in one task, about 120,000 tokens. */
const MAX_READ = 480_000;
const MAX_RESULT = 40_000;

/** In what a tool gives: a picture for the model to see, by its file. It isn't told in words. */
export const PICTURE = Symbol("picture");
/** Kept by its file, that is what the conversation weighs; sent whole. One that is gone leaves its words. */
export const pictured = (file: string, words: string) => ({ role: "user", content: words, picture: file });
const sent = (messages: any[]) => messages.map((m) => {
  if (!m.picture && !m.file) return m;
  let data = "";
  try { data = fs.readFileSync(m.picture ?? m.file).toString("base64"); } catch { /* taken away, with the old ones */ }
  const url = `data:${m.type ?? "image/jpeg"};base64,${data}`;
  return { role: m.role, content: data ? [{ type: "text", text: m.content }, m.picture ? { type: "image_url", image_url: { url } } : { type: "file", file: { filename: m.name, file_data: url } }] : m.content };
});

export interface Tool {
  spec: { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } };
  /** What it is doing, for the list of steps (null: not worth a line). */
  step?: (a: any) => string | null;
  /** The same, for when it is done. */
  did?: (a: any) => Did;
  run: (a: any) => unknown;
  /** Calling it ends the work, unless it throws. */
  ends?: boolean | (() => boolean);
}

export const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[], rest: Omit<Tool, "spec">): Tool =>
  ({ spec: { type: "function", function: { name, description, parameters: { type: "object", properties, required } } }, ...rest });

/** It didn't know how to end it: of the model, not of its provider nor of a limit. */
export class GaveUp extends Error {}

/** The model to work with; says what is missing. */
export function model(app = "", use = ""): Chosen {
  const m = chosen(readConfig(), app, use);
  if (!m) throw new Error("Choose a model and give its key first: in Settings, or with  loopar studio model.");
  return m;
}

/** Whether it answers, and uses what it is given: without that it can't work here. */
export async function tryModel(id: string) {
  const m = model("", id);
  if (m.id !== id) throw new Error("It has no key yet.");
  let cost = 0;
  const hello = tool("ready", "Say that you are ready.", { word: { type: "string" } }, ["word"], { run: async () => "" }), signal = AbortSignal.timeout(60_000);
  try {
    const said = await (speaksResponses(m.baseURL) ? readResponses : readChat)(m, {
      messages: [{ role: "user", content: "Call the tool ready with the word yes. Write nothing else." }], tools: [hello.spec], signal, counted: true,
      onUsage: (usage) => { cost += costOf(m.price, usage); noteSpend({ app: "", task: "try", model: m.model, usage, cost: costOf(m.price, usage) }); },
    });
    if (!said.tool_calls?.length) throw new Error(`${m.label} answers, but it doesn't use the tools it is given: it can't work here.`);
  } catch (e: any) {
    if (e?.status === 401 || e?.status === 403) throw new Error(`${m.provider} doesn't accept the key.`);
    if (e?.status === 404) throw new Error(`${m.provider} has no model ${m.model}, or your account can't use it.`);
    throw e;
  }
  return { said: `${m.label} answers, and uses the tools (${money(cost)})` };
}

export async function converse({ app, use = "", task, messages, tools, signal, onStep, onCost, onTurn, spent = 0 }: {
  app: string; use?: string; task: string; messages: any[]; tools: Tool[]; signal?: AbortSignal;
  onStep: (label: string, did?: Did) => void; onCost: (dollars: number) => void; /** `messages` grew: to keep them. */ onTurn?: () => void; spent?: number;
}): Promise<string> {
  const m = model(app, use);
  const ask = speaksResponses(m.baseURL) ? readResponses : readChat;
  const config = readConfig();
  let read = 0;
  let counted = true;
  let nudged = false;
  let lighter = false;
  const guard = () => {
    const month = spentThisMonth();
    if (month >= config.monthly) throw new Error(`The limit of this month is reached (${money(month)} of ${money(config.monthly)}). Change it in Settings, or with  loopar studio model.`);
    if (spent >= config.perTask) throw new Error(`This task reached its limit (${money(config.perTask)}). What it found so far is above; ask for something smaller, or change the limit in Settings.`);
  };
  const turn = async () => {
    for (let attempt = 1; ; attempt++) {
      guard();
      try {
        return await ask(m, {
          messages: sent(messages), tools: tools.map((t) => t.spec), signal, counted,
          onUsage: (usage) => { const cost = costOf(m.price, usage); spent += cost; noteSpend({ app, task, model: m.model, usage, cost }); onCost(cost); },
        });
      } catch (e: any) {
        signal?.throwIfAborted();
        if (counted && e?.status === 400 && /stream_options|include_usage/i.test(String(e?.message))) { counted = false; continue; }
        if (attempt < 3 && dropped(e)) continue;
        if (e?.status >= 400 && e.status < 500 && messages.some((x) => x.picture || x.file) && /image|vision|modal|unknown variant|\bfile|content.{0,20}(type|string)/i.test(String(e?.message))) throw new Error(`${m.label} doesn't take ${messages.some((x) => x.file) ? "this kind of file" : "pictures"}. Choose one that does in Settings, or start a new conversation without it.\nIt said: ${String(e.message).slice(0, 300)}`);
        // More than this model takes: what it read first goes.
        if (!lighter && (e?.status === 400 || e?.status === 413) && /context.{0,30}(length|window|limit)|too (long|large|many tokens)|maximum.{0,30}tokens/i.test(String(e?.message)) && lighten(messages, 40_000)) { lighter = true; continue; }
        if (e?.status === 401 || e?.status === 403) throw new Error(`${m.provider} doesn't accept the key. Give it again in Settings, or with  loopar studio model.`);
        if (e?.status === 402 || /insufficient.{0,20}(balance|quota)/i.test(String(e?.message))) throw new Error(`Your account at ${m.provider} has no credit left.`);
        throw e;
      }
    }
  };

  for (let n = 1; n <= MAX_TURNS; n++) {
    const message = await turn();
    messages.push(message);
    if (!message.tool_calls?.length) {
      onTurn?.();
      const words = String(message.content || "").trim();
      // Some models say they are going to do it, and stop there.
      if (!nudged && n < 3 && words.length < 400 && /\b(let me|i'll|i will|voy a|déjame)\b/i.test(words)) { nudged = true; messages.push({ role: "user", content: "[Note of the application: go on. Use the tools, or answer.]" }); continue; }
      return words;
    }
    const pictures: any[] = [];
    for (const call of message.tool_calls as any[]) {
      const t = tools.find((x) => x.spec.function.name === call.function?.name);
      let result: unknown;
      let ended = false;
      try {
        if (!t) throw new Error(`There is no tool "${call.function?.name}".`);
        let args: any;
        try { args = JSON.parse(call.function.arguments || "{}"); } catch { throw new Error("The arguments aren't valid JSON: call it again."); }
        const label = t.step?.(args);
        if (label) onStep(label, t.did?.(args));
        if (read > MAX_READ && !t.ends) throw new Error("You have read enough: end now with what you know.");
        result = await t.run(args);
        ended = typeof t.ends === "function" ? t.ends() : !!t.ends;
      } catch (e: any) {
        signal?.throwIfAborted();
        result = { error: String(e?.message || e) };
      }
      if (ended) { messages.push({ role: "tool", tool_call_id: call.id, content: "Shown to the user." }); onTurn?.(); return ""; }
      const picture = (result as any)?.[PICTURE];
      if (picture) pictures.push(picture);
      let text = JSON.stringify(result ?? null);
      if (text.length > MAX_RESULT) text = `${text.slice(0, MAX_RESULT)}… [cut: ${text.length - MAX_RESULT} characters more that you have not seen]`;
      read += text.length;
      messages.push({ role: "tool", tool_call_id: call.id, content: text });
    }
    // After all the results: nothing may go between them.
    messages.push(...pictures);
    onTurn?.();
    if (n === MAX_TURNS - 4) messages.push({ role: "user", content: "[Note of the application: a few turns are left. End now with what you have.]" });
  }
  throw new GaveUp("It went around too much without an answer. Ask for something smaller.");
}
