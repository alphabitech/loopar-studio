/** The window's server: who is let in, what it lets touch, and the site it shows. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { startPreview } from "../studio/window/preview.ts";
import { pretend } from "./pretended.ts";

let p: Awaited<ReturnType<typeof pretend>>, at = "", cookie = "", secret = "";
const FILE = "apps/shop/modules/shop/entities/order/order.ts";
const get = (what: string, h: Record<string, string> = {}) => fetch(`${at}${what}`, { redirect: "manual", headers: { cookie, ...h } });
const post = (what: string, body: unknown, h: Record<string, string> = {}) => fetch(`${at}/api/${what}`, { method: "POST", headers: { cookie, "content-type": "application/json", "x-studio": "1", origin: at, ...h }, body: JSON.stringify(body) });

beforeAll(async () => {
  p = await pretend("window");
  p.agent("");
  p.put(FILE, "export const total = 1;\n"); p.put("apps/shop/installer.json", "{}"); p.put("sites/dev/.env", "SECRET=1");
  (await import("../studio/loopar/instances.ts")).noteInstance(p.ROOT);
  const it = (await import("../studio/window/server.ts")).serve();
  at = `http://127.0.0.1:${it.port}`; secret = it.secret;
});
afterAll(() => p.close());

test("the next time it is on the same ports, or on others when they are taken", async () => {
  const { lastPorts, onPort } = await import("../studio/window/where.ts");
  expect(lastPorts().page).toBe(Number(new URL(at).port));
  const again = onPort(lastPorts().page, (port) => Bun.serve({ hostname: "127.0.0.1", port, fetch: () => new Response("") }));
  expect(again.port).not.toBe(lastPorts().page);
  void again.stop(true);
});

test("a key opens it once; without its cookie, nothing", async () => {
  expect((await get("/")).status).toBe(403);
  expect((await get("/api/state")).status).toBe(403);
  expect((await get("/key", { "x-studio-secret": "not it" })).status).toBe(403);
  const { key } = await (await get("/key", { "x-studio-secret": secret })).json();
  const r = await get(`/?key=${key}`);
  expect(r.status).toBe(303);
  expect(r.headers.get("set-cookie")).toMatch(/HttpOnly; SameSite=Strict/);
  expect((await get(`/?key=${key}`)).status).toBe(403);
  cookie = r.headers.get("set-cookie")!.split(";")[0]!;
  expect((await (await get("/api/state")).json()).loopars[0].path).toBe(p.ROOT);
});

test("another page can't ask for anything, even with the cookie", async () => {
  expect((await get("/api/state", { host: `evil.test:${new URL(at).port}` })).status).toBe(421);
  expect((await get("/api/state", { "sec-fetch-site": "cross-site" })).status).toBe(403);
  expect((await get("/api/state", { "sec-fetch-site": "same-site" })).status).toBe(403);
  expect((await post("power", { root: p.ROOT, what: "stop" }, { origin: "http://127.0.0.1:1" })).status).toBe(403);
  expect((await post("power", { root: p.ROOT, what: "stop" }, { "x-studio": "" })).status).toBe(403);
});

test("a file is attached only from here, to a Loopar of the list, and only its picture is shown", async () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 1]);
  const up = (root: string, name: string, body: Uint8Array, h: Record<string, string> = {}) => fetch(`${at}/api/attach?${new URLSearchParams({ root, name })}`, { method: "POST", headers: { cookie, "x-studio": "1", origin: at, ...h }, body: body as any });
  const png = await (await up(p.ROOT, "a.png", PNG)).json(), txt = await (await up(p.ROOT, "a.html", new TextEncoder().encode("<script>1</script>"))).json();
  expect([png.kind, txt.kind]).toEqual(["image", "text"]);
  expect((await up("/etc", "a.png", PNG)).ok).toBe(false);
  expect((await up(p.ROOT, "a.png", PNG, { "x-studio": "" })).status).toBe(403);
  expect((await up(p.ROOT, "a.png", PNG, { origin: "http://127.0.0.1:1" })).status).toBe(403);
  const see = (root: string, id: string) => get(`/api/given?${new URLSearchParams({ root, id })}`);
  const seen = await see(p.ROOT, png.id);
  expect([seen.status, seen.headers.get("content-type"), seen.headers.get("x-content-type-options")]).toEqual([200, "image/png", "nosniff"]);
  for (const [r, id] of [[p.ROOT, txt.id], ["/etc", png.id], [p.ROOT, "../../../sites/dev/.env"]] as const) expect((await see(r, id)).status).toBe(404);
  expect((await post("ask", { root: p.ROOT, app: "shop", text: "x", attached: ["nothing"] })).ok).toBe(false);
});

test("only what is in the folder of a Loopar of the list is read and kept", async () => {
  const q = (o: Record<string, string>) => `/api/file?${new URLSearchParams({ root: p.ROOT, ...o })}`;
  const all = await (await get(`/api/files?${new URLSearchParams({ root: p.ROOT })}`)).json();
  expect([all.files.includes(FILE), all.files.includes("sites/dev/.env"), all.files.some((f: string) => f.startsWith(".loopar"))]).toEqual([true, true, false]);
  const f = await (await get(q({ path: FILE }))).json();
  expect(f.content).toBe("export const total = 1;\n");
  for (const no of [{ path: "../../etc/passwd" }, { path: "/etc/passwd" }, { root: "/etc", path: FILE }, { path: "apps" }]) expect((await get(q(no as any))).ok).toBe(false);
  const save = (o: any) => post("save", { root: p.ROOT, path: FILE, content: "export const total = 2;\n", hash: f.hash, ...o });
  const wrong = await save({ content: "export const total = ;\n" });
  expect([wrong.ok, (await wrong.json()).code]).toEqual([false, "WRONG"]);
  expect((await save({ path: "../out.ts" })).ok).toBe(false);
  const kept = await (await save({})).json();
  expect(fs.readFileSync(path.join(p.ROOT, FILE), "utf8")).toBe("export const total = 2;\n");
  // Somebody else wrote it meanwhile.
  const moved = await save({});
  expect([moved.ok, (await moved.json()).code]).toEqual([false, "MOVED"]);
  expect((await save({ hash: kept.hash, content: "export const total = 3;\n" })).ok).toBe(true);
});

test("a text is found in an app, or in all the project, and not in what programs make", async () => {
  p.put("apps/desk/installer.json", "{}"); p.put("apps/desk/notes.md", `${"x".repeat(300)} TOTAL here\n`);
  p.put("apps/shop/many.ts", "const total = 0;\n".repeat(30)); p.put("apps/shop/node_modules/x/index.js", "total");
  const search = async (o: Record<string, string>) => (await get(`/api/search?${new URLSearchParams({ root: p.ROOT, ...o })}`)).json();
  const one = await search({ under: "apps/shop", text: "Total =" });
  expect(one.found.map((f: any) => [f.file, f.count, f.hits.length])).toEqual([["apps/shop/many.ts", 30, 20], [FILE, 1, 1]]);
  expect(one.found[1].hits[0]).toEqual({ line: 1, column: 14, at: 13, text: "export const total = 3;" });
  const all = await search({ text: "total" });
  expect(all.found.map((f: any) => f.file)).toEqual(["apps/desk/notes.md", "apps/shop/many.ts", FILE]);
  const far = all.found[0].hits[0];
  expect([far.column, far.text.slice(far.at, far.at + 5)]).toEqual([302, "TOTAL"]);
  expect((await search({ under: "apps/shop", text: "SECRET" })).found).toEqual([]);
  expect((await get(`/api/search?${new URLSearchParams({ root: "/etc", text: "root" })}`)).status).toBe(404);
});

test("what is made, moved and taken away stays in that Loopar, and can come back", async () => {
  const does = async (what: string, o: any) => { const r = await post(what, { root: p.ROOT, ...o }); return [r.ok, await r.json()] as const; };
  expect((await does("make", { path: "apps/shop/docs/a.md" }))[1].path).toBe("apps/shop/docs/a.md");
  expect((await does("move", { from: "apps/shop/docs", to: "apps/shop/notes" }))[1].to).toBe("apps/shop/notes");
  const [, { kept }] = await does("take-away", { path: "apps/shop/notes" });
  expect(fs.existsSync(path.join(p.ROOT, "apps/shop/notes"))).toBe(false);
  expect((await (await get(`/api/trash?${new URLSearchParams({ root: p.ROOT })}`)).json())[0].path).toBe("apps/shop/notes");
  await does("put-back", { id: kept.id });
  expect(fs.existsSync(path.join(p.ROOT, "apps/shop/notes/a.md"))).toBe(true);
  for (const [what, o] of [["make", { path: "../x.ts" }], ["make", { path: "apps/new", dir: true }], ["make", { path: FILE }], ["move", { from: FILE, to: "../x.ts" }], ["move", { from: "apps/shop", to: "apps/other" }], ["take-away", { path: "apps/shop" }], ["take-away", { path: "sites" }], ["take-away", { path: ".loopar" }], ["put-back", { id: "../../x" }]] as const) expect([what, (await does(what, o))[0]]).toEqual([what, false]);
  expect((await does("take-away", { root: "/etc", path: "hosts" }))[0]).toBe(false);
});

test("a conversation is taken out only by its id, of a Loopar of the list", async () => {
  expect((await post("remove", { root: "/etc", id: "x" })).status).toBe(404);
  expect(await (await post("remove", { root: p.ROOT, id: "../../sites/dev/config" })).json()).toBe(false);
});

test("the key of the model isn't told", async () => {
  const said = await (await get("/api/model")).text();
  expect(said).toContain("\"has\":[\"local\"]");
  expect(said).not.toContain("a-key");
});

test("a site is shown as itself, and without what is of the window", async () => {
  let heard: Headers | null = null;
  const site = Bun.serve({ port: 0, fetch(req, self) {
    if (req.headers.get("upgrade")) return self.upgrade(req) ? undefined : new Response("", { status: 400 });
    heard = req.headers;
    if (new URL(req.url).pathname === "/go") return new Response(null, { status: 302, headers: { location: "http://dev.test/there" } });
    return new Response("<html><head></head><body>hello</body></html>", { headers: { "content-type": "text/html", "x-frame-options": "SAMEORIGIN", "content-security-policy": "frame-ancestors 'self'; object-src 'none'" } });
  }, websocket: { message(ws, m) { ws.send(`echo ${m}`); } } });
  const shown = startPreview(() => at), own = `http://127.0.0.1:${shown.port}`;
  try {
    expect((await fetch(own)).status).toBe(404);
    shown.show({ port: site.port!, domain: "dev.test", url: "http://dev.test:8080/x" });
    const r = await fetch(`${own}/desk`, { headers: { cookie: `${cookie}; sid=1`, origin: own, referer: `${own}/x`, "sec-fetch-dest": "iframe" } });
    expect(await r.text()).toContain("<head><script src=\"/__studio/where.js\"></script></head>");
    // Its script knows who to tell, and where the site is seen in a browser.
    expect(await (await fetch(`${own}/__studio/where.js`)).text()).toEndWith(`(${JSON.stringify(at)}, "http://dev.test:8080")`);
    expect(r.headers.get("x-frame-options")).toBeNull();
    expect(r.headers.get("content-security-policy")).toBe(`frame-ancestors ${at}; object-src 'none'`);
    expect(["host", "cookie", "origin", "referer"].map((k) => heard!.get(k))).toEqual(["dev.test", "sid=1", "http://dev.test", "http://dev.test/x"]);
    expect((await fetch(`${own}/go`, { redirect: "manual" })).headers.get("location")).toBe(`${own}/there`);
    expect((await fetch(own, { headers: { host: "evil.test" } })).status).toBe(421);
    const ws = new WebSocket(own.replace("http", "ws"));
    expect(await new Promise((ok, no) => { ws.onopen = () => ws.send("hi"); ws.onmessage = (e) => ok(e.data); ws.onerror = no; })).toBe("echo hi");
    ws.close();
  } finally { shown.stop(); void site.stop(true); }
});

test("the page is made of what it brings: nothing comes from the internet", async () => {
  const { buildPage } = await import("../bin/page.ts");
  const page = await buildPage();
  expect(Object.keys(page)).toEqual(expect.arrayContaining(["/", "/app.js", "/app.css", "/worker-ts.js", "/worker-editor.js"]));
  const css = Buffer.from(page["/app.css"]!.body).toString();
  expect([...css.matchAll(/url\(["']?(https?:)?\/\/[^)]*/g)].map((m) => m[0])).toEqual([]);
});

test("a terminal is where the app is, with the Bun of its Loopar first, and goes on with nobody looking", async () => {
  const dir = path.dirname(process.execPath);
  const socket = (id: string, h: Record<string, string> = {}) => new WebSocket(`${at.replace("http", "ws")}/api/terminal?id=${id}`, { headers: { cookie, origin: at, ...h } } as any);
  const until = async (is: () => boolean) => { for (let i = 0; i < 100 && !is(); i++) await Bun.sleep(50); expect(is()).toBe(true); };
  const watch = (id: string) => { const ws = socket(id), it = { ws, said: "", ended: null as number | null }; ws.binaryType = "arraybuffer"; ws.onmessage = (e) => { if (typeof e.data === "string") it.ended = JSON.parse(e.data).ended; else it.said += new TextDecoder().decode(e.data as ArrayBuffer); }; return it; };
  for (const sh of ["bash", "zsh"].map((s) => Bun.which(s)).filter(Boolean)) {
    process.env.SHELL = sh!;
    const t = await (await post("terminal", { root: p.ROOT, app: "shop", kind: "shell" })).json(), one = watch(t.id);
    await until(() => one.ws.readyState === 1);
    one.ws.send(JSON.stringify({ size: [90, 20] }));
    one.ws.send(new TextEncoder().encode("echo \"[$PWD] [${PATH%%:*}] [$(stty size)] [$ZDOTDIR]\"\r"));
    await until(() => one.said.includes(`[${path.join(p.ROOT, "apps/shop")}] [${dir}] [20 90] []`));
    one.ws.send(JSON.stringify({ size: [70, 15] }));
    one.ws.send(new TextEncoder().encode("stty size; sleep 30\r"));
    await until(() => one.said.includes("15 70"));
    one.ws.close();
    expect((await (await get(`/api/terminals?${new URLSearchParams({ root: p.ROOT })}`)).json()).map((x: any) => x.id)).toEqual([t.id]);
    // Back to it: what it said is there; Ctrl+C is for what runs, and `exit` ends it.
    const again = watch(t.id);
    await until(() => again.said.includes("15 70"));
    again.ws.send(new TextEncoder().encode("\x03"));
    again.ws.send(new TextEncoder().encode("exit 0\r"));
    await until(() => again.ended !== null);
  }
  const t = await (await post("terminal", { root: p.ROOT, app: "", kind: "shell" })).json();
  // Neither another page, nor without the cookie, nor where there is none.
  for (const [id, h] of [[t.id, { origin: "http://evil.test" }], [t.id, { cookie: "" }], ["none", {}]] as const) { const ws = socket(id, h); let open = false; ws.onopen = () => { open = true; }; await new Promise((done) => { ws.onclose = done; }); expect(open).toBe(false); }
  expect((await post("terminal", { root: "/etc", kind: "shell" })).ok).toBe(false);
  await post("terminal-close", { id: t.id });
  for (let i = 0; i < 60 && (await (await get(`/api/terminals?${new URLSearchParams({ root: p.ROOT })}`)).json()).length; i++) await Bun.sleep(50);
  expect(await (await get(`/api/terminals?${new URLSearchParams({ root: p.ROOT })}`)).json()).toEqual([]);
}, 30_000);

test("a command that was asked for runs only when you say so, in a terminal, and what it said is kept", async () => {
  const sessions = await import("../studio/engine/session.ts"), { commandFrom } = await import("../studio/engine/command.ts");
  const make = (command: string) => { const s = sessions.create(p.ROOT, { app: "shop", task: "change", text: "See", status: "done", command: commandFrom({ command, why: "To see." }) }); return s.id; };
  const now = (id: string) => sessions.read(p.ROOT, id)!, until = async (is: () => boolean) => { for (let i = 0; i < 160 && !is(); i++) await Bun.sleep(50); expect(is()).toBe(true); };
  const id = make("echo \"$PWD 'one'\"; echo pass''word=hush; exit 3");
  const t = await (await post("run", { root: p.ROOT, id })).json();
  expect([t.kind, now(id).command!.state]).toEqual(["run", "running"]);
  // Twice, no; and nothing that isn't waiting.
  expect((await post("run", { root: p.ROOT, id })).ok).toBe(false);
  await until(() => now(id).command!.state === "done");
  expect(now(id).command).toMatchObject({ code: 3, stopped: false, said: `${path.join(p.ROOT, "apps/shop")} 'one'\npassword=[redacted]` });
  const thread = await (await get(`/api/thread?${new URLSearchParams({ root: p.ROOT, id })}`)).json();
  expect(thread.at(-1).command.said).toBeUndefined();
  // Stopped by closing it; and one that was skipped isn't run.
  const long = make("sleep 30"), its = await (await post("run", { root: p.ROOT, id: long })).json();
  await Bun.sleep(1800);
  await post("terminal-close", { id: its.id });
  await until(() => now(long).command!.state === "done");
  expect(now(long).command!.stopped).toBe(true);
  const no = make("echo no");
  expect((await post("discard", { root: p.ROOT, id: no })).ok).toBe(true);
  expect((await post("run", { root: p.ROOT, id: no })).ok).toBe(false);
}, 40_000);
