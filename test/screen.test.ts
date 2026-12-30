/** What the manager sees of a Loopar, what it says of it, and its screen: with a supervisor that says what it is told. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { displayWidth, stripAnsi } from "../manager/ui/term.ts";
import { frame, type One, type Talk, type View } from "../manager/ui/frame.ts";

const HOME = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "loopar-screen-")), ROOT = path.join(HOME, "shop");
process.env.LOOPAR_HOME = HOME;
const { diagnose, appIn } = await import("../manager/src/diagnose.ts");
const { look } = await import("../manager/src/look.ts");
const { log, lastWords, siteUrl } = await import("../manager/src/loopar.ts");

const put = (file: string, text: string) => { const f = path.join(ROOT, file); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
let core: any = null, verify = "", socket: net.Server, web: ReturnType<typeof Bun.serve>;
const cli = () => put("bin/cli/index.js", `if (process.argv[2] === "verify" && ${JSON.stringify(verify)}) { console.error(${JSON.stringify(verify)}); process.exit(1); }`);

beforeAll(async () => {
  web = Bun.serve({ port: 0, fetch: () => new Response("the site") });
  put("package.json", JSON.stringify({ version: "8.1.0", dependencies: { react: "19" }, packageManager: `bun@${Bun.version}` })); put("packages/loopar/package.json", "{}"); put("node_modules/react/package.json", "{}");
  put("sites/dev/config.json", JSON.stringify({ status: "active", domain: "dev.localhost" })); put("sites/main/config.json", JSON.stringify({ status: "active", domain: "shop.test", controlPlane: true }));
  put("config/core.json", JSON.stringify({ port: web.port })); cli();
  fs.mkdirSync(path.join(HOME, "bun", Bun.version), { recursive: true }); fs.symlinkSync(process.execPath, path.join(HOME, "bun", Bun.version, "bun"));
  fs.mkdirSync(path.join(ROOT, ".loopar"));
  socket = net.createServer((s) => { s.on("data", () => s.write(`${JSON.stringify({ id: 1, ok: true, result: { processes: core ? [{ name: "loopar-core", ...core }] : [] } })}\n`)); s.on("error", () => {}); });
  await new Promise<void>((done) => socket.listen(path.join(ROOT, ".loopar/supervisor.sock"), done));
});
afterAll(() => { socket.close(); web.stop(true); fs.rmSync(HOME, { recursive: true, force: true }); });

const at = (s: number) => `2026-12-27 10:00:0${s}.000: `;
const said = (out: string[], err: string[]) => { put(".loopar/logs/loopar-core-out.log", `${out.join("\n")}\n`); put(".loopar/logs/loopar-core-error.log", `${err.join("\n")}\n`); };
const fell = (crashes: number, status = "errored", signal: string | null = null) => ({ status, pid: null, crashes, lastCrash: { at: Date.now() - 1000, code: 1, signal } });

test("both logs in the order things happened, each detail after its line; and why it fell, once", () => {
  said([`${at(1)}[supervisor] started (pid 1)`, `${at(4)}end`], [`${at(2)}Error: x`, "    at y", `${at(3)}Error: x`]);
  expect(log(ROOT).map((l) => [l.text, l.err])).toEqual([["[supervisor] started (pid 1)", false], ["Error: x", true], ["    at y", true], ["Error: x", true], ["end", false]]);
  expect(lastWords(ROOT)).toBe("Error: x");
});

test("its state, and where to go in", async () => {
  const state = async () => (await look(ROOT)).state;
  for (const [s, is] of [[{ status: "online", pid: 1 }, "on"], [{ status: "launching" }, "starting"], [fell(2, "launching"), "falling"], [fell(15), "fallen"], [{ status: "stopped" }, "off"]]) { core = s; expect(await state()).toBe(is as any); }
  expect(siteUrl(ROOT)).toBe("https://shop.test");
});

test("what can be told without an AI: it is off, it lacks something, its code, a moment, the memory", async () => {
  said([`${at(1)}[supervisor] started (pid 1)`], []);
  core = { status: "online", pid: 1, startedAt: Date.now() };
  expect(await diagnose(ROOT)).toMatchObject({ what: expect.stringContaining("Nothing is broken"), remedy: null, code: false });

  // It goes on running without what was taken from it: nothing in its log tells.
  put("packages/db/package.json", JSON.stringify({ dependencies: { knex: "3", react: "19" } }));
  expect(await diagnose(ROOT)).toMatchObject({ what: expect.stringContaining("It uses knex, and it isn't installed"), remedy: { label: "Install what is missing and restart it" }, code: false });
  put("packages/db/package.json", "{}");

  put("config/core.json", JSON.stringify({ port: 3999 }));
  core = { status: "stopped" };
  expect(await diagnose(ROOT)).toMatchObject({ what: expect.stringContaining("was stopped"), remedy: { label: "Start it" }, code: false });

  core = fell(3);
  said([`${at(1)}[supervisor] started (pid 1)`], [`${at(2)}error: Cannot find package 'zod' from '/x/apps/shop/a.ts'`]);
  expect(await diagnose(ROOT)).toMatchObject({ what: 'It uses "zod", and it isn\'t installed.', remedy: { label: "Install what is missing and start it" } });

  // The same each time: starting it again would be for nothing.
  said([`${at(1)}[supervisor] started (pid 1)`], [`${at(2)}TypeError: undefined is not an object`, "    at render (/x/packages/loopar/core/a.ts:3:1)", "    at total (/x/apps/shop/modules/sales/total.ts:12:5)"]);
  expect(await diagnose(ROOT)).toMatchObject({ code: true, app: "shop", remedy: null });
  expect((await diagnose(ROOT)).words).toContain("total.ts:12".replace("total.ts:12", "at packages/loopar/core/a.ts:3"));

  said([`${at(1)}[supervisor] started (pid 1)`], [`${at(2)}Error: connect ECONNREFUSED 127.0.0.1:3306`]);
  expect(await diagnose(ROOT)).toMatchObject({ what: expect.stringContaining("database"), remedy: { label: "Try again" }, code: false });

  core = fell(1, "errored", "SIGKILL"); said([`${at(1)}[supervisor] started (pid 1)`], []);
  expect((await diagnose(ROOT)).what).toContain("memory");

  verify = "❌ Installed apps that don't work with the code on disk:\n   shop: apps/shop/modules/a.ts — Cannot find module './b.ts'\n   Bring the matching version of those apps."; cli();
  const d = await diagnose(ROOT);
  expect(d).toMatchObject({ code: true, app: "shop", what: "Its code has an error, in the app shop." });
  expect(d.words).toBe("shop: apps/shop/modules/a.ts — Cannot find module './b.ts'");
  verify = ""; cli();
});

test("a port that something else has is told with who, and another is offered where it is developed", async () => {
  put("config/core.json", JSON.stringify({ port: web.port }));
  core = fell(1); said([], []);
  const d = await diagnose(ROOT);
  expect(d.what).toStartWith(`Port ${web.port} is taken by `);
  expect(d.remedy?.label).toMatch(/^Give it port \d+/);
  put("config/core.json", JSON.stringify({ port: web.port, nodeEnv: "production" }));
  expect((await diagnose(ROOT)).remedy).toBeNull();
});

test("the app of an error is the one that is named first, and the framework is none", () => {
  expect(appIn("at x (/r/apps/loopar/a.ts:1)\nat y (/r/apps/shop/b.ts:2)\nat z (/r/apps/meet/c.ts)")).toBe("shop");
  expect(appIn("at x (/r/packages/loopar/a.ts:1)")).toBeNull();
});

test("the screen: in any size nothing is wider nor taller than it, and what can be done is what makes sense", () => {
  const one = (name: string, more: Partial<One> = {}): One => ({ path: `/x/${name}`, name, state: "off", version: "8.0.0", production: false, port: 3000, fronts: [80], bun: "1.5.0", boot: false, server: null, url: `http://${name}.localhost:3000`, busy: "", asks: false, news: false, words: "", ...more });
  const some = [one("a-name-that-is-really-long-for-a-folder", { state: "on", production: true, news: true, server: { status: "online", pid: 1, startedAt: Date.now() - 90_000, rss: 300 * 1024 ** 2 } }), one("fallen", { state: "fallen", asks: true, words: "TypeError: x\nat y", server: { ...fell(15), pid: null } }), one("gone", { state: "gone" })];
  const all = [...some, ...Array.from({ length: 30 }, (_, i) => one(`n${i}`))];
  const part = { used: 19 * 1024 ** 3, total: 32 * 1024 ** 3 }, shared: View["shared"] = { is: { name: "h".repeat(60), what: "macOS · arm64", uptime: 1e9, cpu: 28, cpus: 10, load: 1.2, mem: part, swap: part }, disk: { used: 95, total: 100 }, fronts: [{ port: 80, loopars: ["a", "b"], others: [], hidden: false }, { port: 443, loopars: [], others: [], hidden: true }], clashes: [{ now: true, text: "a and b ".repeat(30) }, { now: false, text: "c and d ".repeat(20) }] };
  const v = (more: Partial<View> = {}): View => ({ all, shared, at: 0, tab: "log", inside: false, talk: null, log: Array.from({ length: 100 }, (_, i) => ({ at: "2026-12-27 10:00:00.000", err: false, text: `\x1b[31mline ${i}\x1b[2J ${"y".repeat(200)}` })), up: 0, ask: null, input: null, form: null, keys: false, message: null, pressed: "", ...more });
  const talk = (more: Partial<Talk>): Partial<View> => ({ tab: "repair", inside: true, talk: { title: "Repair", items: [{ kind: "check", name: "its server", ok: true, text: "x ".repeat(90) }, { kind: "text", as: "what", text: "y ".repeat(90) }, { kind: "diff", file: "f".repeat(90), added: 1, removed: 1, created: false, lines: Array.from({ length: 60 }, () => ({ t: "+", s: "z".repeat(150) })) }], question: null, at: 0, input: "", stops: true, over: false, up: null, from: 2, ...more } });
  const asks = { options: [{ key: "y", label: "Write it, and start the server" }, { key: "q", label: "Leave it here" }], write: "Ask it something, or say how to do it another way" };
  const ai = { ready: "A model", use: "a", has: ["x"], monthly: 15, spent: 3, presets: [{ id: "a", label: "A model", provider: "One", key: "x", price: { input: 1, output: 2 } }] };
  const form = { title: "The model", at: 0, note: "n ".repeat(120), error: "", busy: false, fields: [{ id: "use", label: "Model ".repeat(9), value: "a", options: ["a", "b", "other"].map((id) => ({ id, label: `Model ${id}`, more: "m ".repeat(40) })) }, ...["Name", "Address", "Its id", "$ it reads", "$ it writes", "API key", "$ a month"].map((label) => ({ id: label, label, value: label === "API key" ? "sk-secret" : "", secret: label === "API key", hint: "h ".repeat(50) }))] };
  const views: Partial<View>[] = [{}, { at: -1 }, { at: -1, all: some }, { at: -1, all: [], shared: { is: null, disk: null, fronts: [], clashes: [] } }, { all: some }, { at: 1 }, { at: 2 }, { at: 32 }, { inside: true, up: 7 }, { keys: true }, { ask: { title: "Stop it?", text: "Stop it? ".repeat(20) } }, { input: { title: "Add", label: "Its folder:", value: "z".repeat(200) } }, { message: { text: "a\nb".repeat(60), bad: true } }, { all: [] }, { form }, { form: { ...form, at: 7, error: "What? ".repeat(30) } }, { at: -1, shared: { ...shared, ai } }, { at: -1, shared: { ...shared, ai: null } },
    talk({}), talk({ over: true, up: 5 }), talk({ question: asks }), talk({ question: { ...asks, secret: true, text: "What? ".repeat(20) }, input: "w".repeat(200) })];
  for (const [w, h] of [[140, 44], [120, 34], [80, 24], [60, 20], [44, 14]] as const) for (const more of views) {
    const { rows, regions } = frame(v(more), w, h);
    expect([w, h, Object.keys(more), regions.filter((r) => r.x2 > w || r.y2 > h), rows.length <= h, rows.every((r) => displayWidth(stripAnsi(r)) <= w), regions.every((r) => r.x2 <= w && r.y2 <= h), rows.join("").includes("\x1b[2J")]).toEqual([w, h, Object.keys(more), [], true, true, true, false]);
  }
  const plain = (more: Partial<View>) => frame(v(more), 120, 40).rows.map(stripAnsi);
  // What is long is seen from its beginning, and what was fine is told together.
  expect(plain(talk({ question: asks })).some((r) => r.includes("ffff"))).toBe(true);
  expect(plain(talk({ up: 1e6 })).join("\n")).toContain("✓ Fine: its server");
  expect(plain(talk({ question: { options: [], write: "Its key", secret: true }, input: "sk-1234" })).join("")).not.toContain("sk-1234");
  expect(plain({ form }).join("")).not.toContain("sk-secret");
  // With room, the assistant is beside the log; without it, in its place.
  const beside = (w: number) => { const f = frame(v(talk({ question: asks })), w, 40); return [f.side > 0, f.rows.some((r) => stripAnsi(r).includes("line 99")), f.rows.some((r) => stripAnsi(r).includes("ffff"))]; };
  expect([beside(140), beside(90)]).toEqual([[true, true, true], [false, false, true]]);
  const does = (at: number) => frame(v({ at, all: some }), 120, 40).regions.map((r) => r.action).filter((a) => !a.startsWith("one-"));
  expect(does(-1)).toEqual(["install", "keys", "quit", "all", "none", "model"]);
  expect(does(0)).toEqual(expect.arrayContaining(["console", "power", "restart", "open", "update", "repair", "install", "quit"]));
  expect(does(1)).not.toContain("open");
  expect(does(2)).toEqual(["install", "keys", "quit", "forget"]);
  // Each one, where it is pressed.
  const { rows, regions } = frame(v({ all: some }), 120, 40);
  for (const [action, says] of [["restart", "Restart"], ["one-1", "FALLEN"], ["studio", "Studio"]]) { const r = regions.find((x) => x.action === action)!; expect(rows.slice(r.y1 - 1, r.y2).map((l) => stripAnsi(l).slice(r.x1 - 1, r.x2)).join("\n")).toContain(says!); }
});

test("the machine: two in the port of the domains are told, and who listens in one", async () => {
  const { clashes, fronts } = await import("../manager/src/machine.ts");
  const l = (name: string, port: number, more = {}) => ({ path: `/x/${name}`, name, state: "on", version: "8.0.0", production: false, port, fronts: [80], bun: null, boot: false, server: null, ...more }) as any;
  expect(clashes([l("a", 3000), l("b", 3001, { fronts: [] }), l("c", 3002, { state: "off" })])).toEqual([]);
  expect(clashes([l("a", 3000, { fronts: [80, 443] }), l("b", 3001), l("c", 3000, { state: "off" })]).map((c) => [c.now, c.text])).toEqual([[true, expect.stringContaining("port 80")], [false, expect.stringContaining("a and c have the same port, 3000")]]);
  const { port } = web;
  expect(await fronts([port!], [l("shop", 1, { server: { status: "online", pid: process.pid, pids: [process.pid] } })])).toEqual([{ port, loopars: ["shop"], others: [], hidden: false }]);
  expect((await fronts([port!], []))[0]!.others[0]).toContain(`pid ${process.pid}`);
});
