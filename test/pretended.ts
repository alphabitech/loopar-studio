/** A Loopar that isn't one, a model that says what it is told, and a piece of work run in this process. */
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";

/** `apart`: what it proposes is tried in a closed copy; else what it proposes is shown as it comes. */
export async function pretend(name: string, { apart = false } = {}) {
  if (apart) delete process.env.STUDIO_APART; else process.env.STUDIO_APART = "off";
  const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `studio-${name}-`)));
  process.env.LOOPAR_HOME = path.join(ROOT, "home");
  const { writeConfig } = await import("../studio/engine/settings.ts");
  const sessions = await import("../studio/engine/session.ts");
  const { work } = await import("../studio/engine/run.ts");

  const put = (file: string, text: string) => { fs.mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true }); fs.writeFileSync(path.join(ROOT, file), text); };
  /** Its answers, by op, as the code of an object where `a` is what it is given. It notes what it is asked. */
  const agent = (replies: string) => put("packages/loopar/bin/agent.ts", `
import fs from "node:fs";
const op = process.argv[2], a = JSON.parse(await Bun.stdin.text());
fs.appendFileSync("asked.jsonl", JSON.stringify([op, a]) + "\\n");
const about = { contract: 1, version: "9", mode: "development", locked: false, port: ${model.port}, edge: null, sites: [{ name: "dev", url: "http://dev" }] };
const r = { about, ${replies} }[op];
console.log("\\n" + JSON.stringify({ agent: 1, ok: true, result: r }));
`);
  const askedOf = (op: string) => fs.readFileSync(path.join(ROOT, "asked.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter(([o]) => o === op).map(([, a]) => a);

  const it = { says: [] as any[], heard: [] as any[], up: true };
  const model = Bun.serve({ port: 0, async fetch(req) {
    if (req.method === "GET") return new Response("the site");
    it.heard.push(await req.json());
    const line = (x: any) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", ...x })}\n\n`;
    return new Response(`${line({ choices: [{ index: 0, delta: { role: "assistant", ...(it.says.shift() ?? { content: "Done." }) } }] })}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
  } });
  const uses = (tool: string, args: any) => ({ tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: tool, arguments: JSON.stringify(args) } }] });
  const supervisor = net.createServer((s) => s.on("data", () => s.write(`${JSON.stringify({ id: 1, ok: true, result: { processes: [{ name: "loopar-core", status: it.up ? "online" : "stopped", pid: 1 }] } })}\n`)).on("error", () => {}));

  put("package.json", "{}"); put("packages/loopar/package.json", "{}"); put("asked.jsonl", "");
  fs.mkdirSync(path.join(ROOT, ".loopar"), { recursive: true });
  await new Promise<void>((done) => supervisor.listen(path.join(ROOT, ".loopar/supervisor.sock"), done));
  writeConfig({ use: "other", monthly: 100, perTask: 10, keys: { other: "a-key" }, other: { label: "Fake", provider: "Fake", key: "other", model: "fake", baseURL: `http://127.0.0.1:${model.port}/v1`, price: { input: 1, cached: 1, output: 1 } } });

  const run = async (task: any, app: string, text = "", more = {}) => {
    it.heard = [];
    const s = sessions.create(ROOT, { app, task, text, ...more });
    s.pid = process.pid;
    await work(ROOT, s, new AbortController().signal);
    return sessions.read(ROOT, s.id)!;
  };
  const close = () => { void model.stop(true); supervisor.close(); fs.rmSync(ROOT, { recursive: true, force: true }); };
  const last = (n: number) => { const m = it.heard[n]?.messages.at(-1); assert.ok(m, `turn ${n}`); return String(m.content); };
  return { ROOT, put, agent, askedOf, it, uses, run, close, last, sessions };
}
