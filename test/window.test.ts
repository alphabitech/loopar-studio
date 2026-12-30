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

test("only the files of an app of the list are read and kept", async () => {
  const q = (o: Record<string, string>) => `/api/file?${new URLSearchParams({ root: p.ROOT, app: "shop", ...o })}`;
  const all = await (await get(`/api/files?${new URLSearchParams({ root: p.ROOT, app: "shop" })}`)).json();
  expect([all.files.includes(FILE), all.files.every((f: string) => f.startsWith("apps/shop/"))]).toEqual([true, true]);
  const f = await (await get(q({ path: FILE }))).json();
  expect(f.content).toBe("export const total = 1;\n");
  for (const no of [{ path: "sites/dev/.env" }, { path: `apps/shop/../../sites/dev/.env` }, { path: "/etc/passwd" }, { root: "/etc", path: FILE }, { app: "loopar", path: "package.json" }]) expect((await get(q(no as any))).ok).toBe(false);
  const save = (o: any) => post("save", { root: p.ROOT, app: "shop", path: FILE, content: "export const total = 2;\n", hash: f.hash, ...o });
  const wrong = await save({ content: "export const total = ;\n" });
  expect([wrong.ok, (await wrong.json()).code]).toEqual([false, "WRONG"]);
  expect((await save({ path: "package.json" })).ok).toBe(false);
  const kept = await (await save({})).json();
  expect(fs.readFileSync(path.join(p.ROOT, FILE), "utf8")).toBe("export const total = 2;\n");
  // Somebody else wrote it meanwhile.
  const moved = await save({});
  expect([moved.ok, (await moved.json()).code]).toEqual([false, "MOVED"]);
  expect((await save({ hash: kept.hash, content: "export const total = 3;\n" })).ok).toBe(true);
});

test("a text is found in the files of an app, or of all of them, and of nothing else", async () => {
  p.put("apps/desk/installer.json", "{}"); p.put("apps/desk/notes.md", `${"x".repeat(300)} TOTAL here\n`);
  p.put("apps/shop/many.ts", "const total = 0;\n".repeat(30)); p.put("apps/shop/node_modules/x/index.js", "total");
  const search = async (o: Record<string, string>) => (await get(`/api/search?${new URLSearchParams({ root: p.ROOT, ...o })}`)).json();
  const one = await search({ app: "shop", text: "Total =" });
  expect(one.found.map((f: any) => [f.file, f.count, f.hits.length])).toEqual([["apps/shop/many.ts", 30, 20], [FILE, 1, 1]]);
  expect(one.found[1].hits[0]).toEqual({ line: 1, column: 14, at: 13, text: "export const total = 3;" });
  const all = await search({ text: "total" });
  expect(all.found.map((f: any) => f.file)).toEqual(["apps/desk/notes.md", "apps/shop/many.ts", FILE]);
  const far = all.found[0].hits[0];
  expect([far.column, far.text.slice(far.at, far.at + 5)]).toEqual([302, "TOTAL"]);
  expect((await search({ app: "shop", text: "SECRET" })).found).toEqual([]);
  expect((await get(`/api/search?${new URLSearchParams({ root: "/etc", text: "root" })}`)).status).toBe(404);
});

test("a conversation is taken out only by its id, of a Loopar of the list", async () => {
  expect((await post("remove", { root: "/etc", id: "x" })).status).toBe(404);
  expect(await (await post("remove", { root: p.ROOT, id: "../../sites/dev/config" })).json()).toBe(false);
});

test("the key of the model isn't told", async () => {
  const said = await (await get("/api/model")).text();
  expect(said).toContain("\"has\":[\"other\"]");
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
    shown.show({ port: site.port!, domain: "dev.test" });
    const r = await fetch(`${own}/desk`, { headers: { cookie: `${cookie}; sid=1`, origin: own, referer: `${own}/x`, "sec-fetch-dest": "iframe" } });
    expect(await r.text()).toContain("<head><script src=\"/__studio/where.js\"></script></head>");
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
