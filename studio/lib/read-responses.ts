/**
 * One turn of an OpenAI model through its Responses API, asked and answered
 * as readChat does it: who converses doesn't notice. Its newer models only
 * reason and use tools together here. Nothing is stored there: what it
 * reasoned comes back sealed, and goes with the next turn (`items`).
 */
import OpenAI from "openai";
import { NoAnswer, type ChatTurn, type Usage } from "./read-chat.ts";

const SILENCE = 300_000;

export const speaksResponses = (baseURL: unknown) => { try { return new URL(String(baseURL)).hostname === "api.openai.com"; } catch { return false; } };

/** The conversation as this API takes it. What it answered before goes back as it came. */
export function toInput(messages: any[]) {
  return messages.flatMap((m): any[] => {
    // Not as `instructions`: its newest models put those after the conversation, out of their cache.
    if (m.role === "system") return [{ role: "developer", content: m.content }];
    if (m.role === "tool") return [{ type: "function_call_output", call_id: m.tool_call_id, output: String(m.content ?? "") }];
    if (m.items) return m.items;
    // With a picture, in the words of this API.
    if (Array.isArray(m.content)) return [{ role: m.role, content: m.content.map((c: any) => (c.type === "file" ? { type: "input_file", filename: c.file.filename, file_data: c.file.file_data } : c.type === "image_url" ? { type: "input_image", image_url: c.image_url.url, detail: "auto" } : { type: "input_text", text: c.text })) }];
    return [
      ...(m.content ? [{ role: m.role, content: m.content }] : []),
      ...(m.tool_calls ?? []).map((c: any) => ({ type: "function_call", call_id: c.id, name: c.function.name, arguments: c.function.arguments })),
    ];
  });
}

export async function readResponses({ model, apiKey, baseURL, params = {} }: Record<string, any>, { messages, tools, signal, onText, onUsage }: ChatTurn) {
  const silence = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => silence.abort(), SILENCE); };
  const client = new OpenAI({ apiKey, baseURL, timeout: SILENCE, maxRetries: 1 });
  const ask = (sealed: boolean) => client.responses.create({
    model, input: toInput(messages), store: false, ...(sealed ? { include: ["reasoning.encrypted_content"] } : {}), ...params,
    // strict would need every property to be required.
    ...(tools?.length ? { tools: tools.map((t) => ({ type: "function", ...t.function, strict: false })) } : {}), stream: true,
  } as OpenAI.Responses.ResponseCreateParamsStreaming, { signal: AbortSignal.any([silence.signal, ...(signal ? [signal] : [])]) });

  let done: OpenAI.Responses.Response | null = null;
  let text = "";
  let answering = false;
  alive();
  try {
    // A model that doesn't reason has nothing to seal, and refuses to be asked.
    const stream = await ask(true).catch((e: any) => { if (e?.status === 400 && /encrypted/i.test(String(e.message))) return ask(false); throw e; });
    answering = true;
    for await (const event of stream) {
      alive();
      if (event.type === "response.output_text.delta") { text += event.delta; onText?.(text); }
      else if (event.type === "error") throw new Error(event.message || `${model} failed.`);
      else if (event.type === "response.completed" || event.type === "response.incomplete" || event.type === "response.failed") done = event.response;
    }
  } catch (e) {
    if (silence.signal.aborted) throw new NoAnswer(model, true);
    throw e;
  } finally {
    clearTimeout(timer);
    const u = done?.usage;
    // Stopped before it was told: about four characters per token.
    const usage: Usage = u
      ? { input: u.input_tokens, output: u.output_tokens, cached: u.input_tokens_details?.cached_tokens ?? 0, written: u.input_tokens_details?.cache_write_tokens ?? 0 }
      : { input: Math.ceil(JSON.stringify([messages, tools]).replace(/data:[\w.+-]+\/[^"]+/g, "x".repeat(4000)).length / 4), output: Math.ceil(text.length / 4) };
    if (answering) onUsage?.(usage);
  }
  signal?.throwIfAborted();
  if (silence.signal.aborted) throw new NoAnswer(model, true);
  if (done?.status === "failed") throw new Error(done.error?.message || `${model} failed. Try again.`);
  const items = done?.output ?? [];
  const tool_calls = items.filter((i) => i.type === "function_call").map((i) => ({ id: i.call_id, type: "function" as const, function: { name: i.name, arguments: i.arguments } }));
  const content = items.flatMap((i) => (i.type === "message" ? i.content.map((c) => (c.type === "output_text" ? c.text : c.refusal)) : [])).join("");
  if (!content && !tool_calls.length) throw new NoAnswer(model, false);
  return { role: "assistant" as const, content: content || null, ...(tool_calls.length ? { tool_calls } : {}), items };
}
