/**
 * Studio's conversation with its model: it looks with tools, edits a
 * draft, and ends with words or by calling a tool that ends it. Every turn is
 * counted before the next one: at the limit it stops.
 */
import { readChat, dropped } from "../lib/read-chat.ts";
import { readResponses, speaksResponses } from "../lib/read-responses.ts";
import { lighten } from "./kept.ts";
import type { Did } from "./session.ts";
import { chosen, costOf, money, noteSpend, readConfig, spentThisMonth, type Chosen } from "./settings.ts";

const MAX_TURNS = 40;
/** All it may read in one task, about 120,000 tokens. */
const MAX_READ = 480_000;
const MAX_RESULT = 40_000;

export interface Tool {
  spec: { type: "function"; function: { name: string; description: string; parameters: Record<string, unknown> } };
  /** What it is doing, for the list of steps (null: not worth a line). */
  step?: (a: any) => string | null;
  /** The same, for when it is done. */
  did?: (a: any) => Did;
  run: (a: any) => unknown;
  /** Calling it ends the work, unless it throws. */
  ends?: boolean;
}

export const tool = (name: string, description: string, properties: Record<string, unknown>, required: string[], rest: Omit<Tool, "spec">): Tool =>
  ({ spec: { type: "function", function: { name, description, parameters: { type: "object", properties, required } } }, ...rest });

/** The model to work with; says what is missing. */
export function model(app = ""): Chosen {
  const m = chosen(readConfig(), app);
  if (!m) throw new Error("Choose a model and give its key first: in Model, or with  loopar studio model.");
  return m;
}

export async function converse({ app, task, messages, tools, signal, onStep, onCost, onTurn, spent = 0 }: {
  app: string; task: string; messages: any[]; tools: Tool[]; signal?: AbortSignal;
  onStep: (label: string, did?: Did) => void; onCost: (dollars: number) => void; /** `messages` grew: to keep them. */ onTurn?: () => void; spent?: number;
}): Promise<string> {
  const m = model(app);
  const ask = speaksResponses(m.baseURL) ? readResponses : readChat;
  const config = readConfig();
  let read = 0;
  let counted = true;
  let nudged = false;
  let lighter = false;
  const guard = () => {
    const month = spentThisMonth();
    if (month >= config.monthly) throw new Error(`The limit of this month is reached (${money(month)} of ${money(config.monthly)}). Change it in Model, or with  loopar studio model.`);
    if (spent >= config.perTask) throw new Error(`This task reached its limit (${money(config.perTask)}). What it found so far is above; ask for something smaller, or change the limit in Model.`);
  };
  const turn = async () => {
    for (let attempt = 1; ; attempt++) {
      guard();
      try {
        return await ask(m, {
          messages, tools: tools.map((t) => t.spec), signal, counted,
          onUsage: (usage) => { const cost = costOf(m.price, usage); spent += cost; noteSpend({ app, task, model: m.model, usage, cost }); onCost(cost); },
        });
      } catch (e: any) {
        signal?.throwIfAborted();
        if (counted && e?.status === 400 && /stream_options|include_usage/i.test(String(e?.message))) { counted = false; continue; }
        if (attempt < 3 && dropped(e)) continue;
        // More than this model takes: what it read first goes.
        if (!lighter && (e?.status === 400 || e?.status === 413) && /context.{0,30}(length|window|limit)|too (long|large|many tokens)|maximum.{0,30}tokens/i.test(String(e?.message)) && lighten(messages, 40_000)) { lighter = true; continue; }
        if (e?.status === 401 || e?.status === 403) throw new Error(`${m.provider} doesn't accept the key. Give it again in Model, or with  loopar studio model.`);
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
        ended = !!t.ends;
      } catch (e: any) {
        signal?.throwIfAborted();
        result = { error: String(e?.message || e) };
      }
      if (ended) { messages.push({ role: "tool", tool_call_id: call.id, content: "Shown to the user." }); onTurn?.(); return ""; }
      let text = JSON.stringify(result ?? null);
      if (text.length > MAX_RESULT) text = `${text.slice(0, MAX_RESULT)}… [cut: ${text.length - MAX_RESULT} characters more that you have not seen]`;
      read += text.length;
      messages.push({ role: "tool", tool_call_id: call.id, content: text });
    }
    onTurn?.();
    if (n === MAX_TURNS - 4) messages.push({ role: "user", content: "[Note of the application: a few turns are left. End now with what you have.]" });
  }
  throw new Error("It went around too much without an answer. Ask for something smaller.");
}
