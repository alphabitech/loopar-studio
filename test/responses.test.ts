/** OpenAI's own API: what it is sent, and what comes back. Needs no Loopar. */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import OpenAI from "openai";
import { readResponses, speaksResponses } from "../studio/lib/read-responses.ts";
import { costOf, PRESETS } from "../studio/engine/settings.ts";

let asked: any[] = [], answers: ((body: any) => Response)[] = [];
const server = Bun.serve({ port: 0, async fetch(req) { const body = await req.json(); asked.push({ path: new URL(req.url).pathname, ...body as any }); return answers.shift()!(body); } });
before(() => { asked = []; });
after(() => { void server.stop(true); });
const events = (...list: any[]) => () => new Response(list.map((e, n) => `event: ${e.type}\ndata: ${JSON.stringify({ sequence_number: n, ...e })}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
const ended = (output: any[], more = {}) => ({ type: "response.completed", response: { status: "completed", output, usage: { input_tokens: 1000, output_tokens: 50, input_tokens_details: { cached_tokens: 600, cache_write_tokens: 300 } }, ...more } });
const thought = { type: "reasoning", id: "rs_1", summary: [], encrypted_content: "sealed" };
const callOf = { type: "function_call", id: "fc_1", call_id: "call_1", name: "read_file", arguments: "{\"path\":\"a.ts\"}", status: "completed" };
const words = { type: "message", id: "m_1", role: "assistant", status: "completed", content: [{ type: "output_text", text: "It is fine.", annotations: [] }] };
const settings = () => ({ model: "gpt-6-luna", apiKey: "k", baseURL: `http://127.0.0.1:${server.port}/v1` });
const tools = [{ type: "function", function: { name: "read_file", description: "Reads", parameters: { type: "object", properties: {}, required: [] } } }];

test("only OpenAI itself is asked this way", () => {
  assert.deepEqual([PRESETS.luna.baseURL, PRESETS.pro.baseURL, "https://api.openai.com.evil.io/v1", ""].map(speaksResponses), [true, false, false, false]);
});

test("it calls tools, and what it reasoned goes with the next turn", async () => {
  const messages: any[] = [{ role: "system", content: "You build." }, { role: "user", content: "Is a.ts right?" }];
  answers = [events({ type: "response.created", response: {} }, ended([thought, callOf])), events({ type: "response.output_text.delta", delta: "It is" }, { type: "response.output_text.delta", delta: " fine." }, ended([words]))];
  let usage: any; const seen: string[] = [];
  const first = await readResponses(settings(), { messages, tools, onUsage: (u) => { usage = u; } });
  assert.deepEqual(first.tool_calls, [{ id: "call_1", type: "function", function: { name: "read_file", arguments: "{\"path\":\"a.ts\"}" } }]);
  assert.deepEqual(usage, { input: 1000, output: 50, cached: 600, written: 300 });
  messages.push(first, { role: "tool", tool_call_id: "call_1", content: "export const a = 1;" });
  const last = await readResponses(settings(), { messages, tools, onText: (t) => seen.push(t) });
  assert.deepEqual([last.content, seen.at(-1)], ["It is fine.", "It is fine."]);

  const [a, b] = asked;
  assert.deepEqual([a.path, a.input[0], a.store, a.include, a.tools[0].name, a.tools[0].strict], ["/v1/responses", { role: "developer", content: "You build." }, false, ["reasoning.encrypted_content"], "read_file", false]);
  assert.deepEqual(b.input.map((i: any) => i.type ?? i.role), ["developer", "user", "reasoning", "function_call", "function_call_output"]);
  assert.equal(b.input[2].encrypted_content, "sealed");
});

test("a model that doesn't reason is asked again without that; what fails says why", async () => {
  const bad = (message: string) => () => Response.json({ error: { message } }, { status: 400 });
  asked = [];
  answers = [bad("Encrypted content is not supported with this model."), events(ended([words]))];
  assert.equal((await readResponses(settings(), { messages: [{ role: "user", content: "x" }] })).content, "It is fine.");
  assert.equal(asked[1].include, undefined);
  answers = [events({ type: "response.failed", response: { status: "failed", error: { message: "Too busy." }, output: [] } })];
  await assert.rejects(readResponses(settings(), { messages: [{ role: "user", content: "x" }] }), /Too busy/);
  answers = [() => Response.json({ error: { message: "Bad key" } }, { status: 401 })];
  await assert.rejects(readResponses(settings(), { messages: [{ role: "user", content: "x" }] }), (e: any) => e instanceof OpenAI.APIError && e.status === 401);
});

test("what is kept in the cache costs its own price", () => {
  assert.equal(costOf(PRESETS.luna.price, { input: 1e6, cached: 6e5, written: 3e5, output: 1e6 }).toFixed(4), (0.01 + 0.0375 + 0.006 + 0.5).toFixed(4));
  assert.equal(costOf({ input: 1, cached: 0.1, output: 2 }, { input: 1e6, cached: 0, written: 1e6, output: 0 }), 1);
});
