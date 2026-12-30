/** Looking at a page of the site with a browser, and what the window tells of the work. Without a browser here, only the second. */
import { afterAll, beforeAll, expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { look, pathOf } from "../studio/engine/site.ts";
import { activityOf } from "../studio/lib/activity.ts";
import { groupsOf, shortOf } from "../studio/window/page/tabs.tsx";
import { fileOf } from "../studio/window/page/words.tsx";
import { pretend } from "./pretended.ts";

const BROWSER = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"].some((b) => Bun.which(b)) || process.platform === "darwin";
let p: Awaited<ReturnType<typeof pretend>>, site: Bun.Server<undefined>, asked: { path: string; host: string; cookie: string }[] = [], broken = true;

const page = (body: string) => new Response(`<html><head></head><body>${body}</body></html>`, { headers: { "content-type": "text/html" } });
beforeAll(async () => {
  p = await pretend("site");
  site = Bun.serve({ port: 0, fetch(req) {
    const at = new URL(req.url).pathname;
    asked.push({ path: at, host: req.headers.get("host")!, cookie: req.headers.get("cookie") ?? "" });
    if (at === "/desk/Order/list") return page(`<label>Customer</label><table><tr><th>Total</th></tr><tr><td><button>Ana Secret</button> 900</td></tr></table>${broken ? "<script>fetch('/api/no'); console.error('It broke in %s', 'Order'); null.x</script><div style=\"width:3000px\" id=\"wide\">x</div>" : ""}`);
    if (at === "/away") return new Response(null, { status: 302, headers: { location: "http://dev.test/" } });
    if (at === "/") return page("<h1>Fresh apples</h1>");
    return new Response("no", { status: 404 });
  } });
  p.agent(`about: { ...about, port: ${site.port}, sites: [{ name: "web", domain: "web.test", on: true }, { name: "dev", domain: "dev.test", on: true, controlPlane: true }] }, visit: { cookies: { token: "for " + a.site }, until: 1 }, check: { name: a.what, ok: true, note: "", problems: [] }`);
});
afterAll(() => { void site.stop(true); p.close(); });

test("only a path of the site", () => {
  expect([pathOf("desk/Night Shift/list"), pathOf("/a?b=1")]).toEqual(["/desk/Night%20Shift/list", "/a?b=1"]);
  for (const no of ["//evil.test/x", "/__studio/listens.js"]) expect(() => pathOf(no)).toThrow(/Give the path/);
});

test.if(BROWSER)("a page of the desk tells its errors and labels, and not its records; one of the website, what it says", async () => {
  const shot = path.join(p.ROOT, "shots/a.jpg");
  const desk = await look(p.ROOT, { path: "/desk/Order/list" }, { shot });
  expect([desk.site, desk.at, desk.status, desk.labels, desk.text]).toEqual(["dev", "/desk/Order/list", 200, ["Customer", "Total"], undefined]);
  const wrong = desk.wrong.join("\n");
  for (const it of ["The server answers 404 to GET /api/no", "Console: It broke in Order", "Console: TypeError", "wider than the window, because of div#wide"]) expect(wrong).toContain(it);
  expect(JSON.stringify(desk)).not.toContain("Ana");
  expect(asked.find((a) => a.path === "/desk/Order/list")).toMatchObject({ host: "dev.test", cookie: expect.stringContaining("token=for%20dev") });
  expect(fs.readFileSync(shot).subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
  asked = [];
  const web = await look(p.ROOT, { path: "/away", phone: true }, { shot });
  expect([web.at, web.text, web.labels, web.wrong]).toEqual(["/", "Fresh apples", undefined, []]);
  expect(asked[0]!.cookie).toBe("");
  await expect(look(p.ROOT, { path: "/", site: "none" }, { shot })).rejects.toThrow(/no site "none".*web, dev/);
}, 60_000);

test("the pages of an app are seen only in a site that has it, and by the domain that shows its website", async () => {
  const { homesOf } = await import("../studio/engine/loopar.ts"), had = "sites/web/config/installed-apps.json", dev = "sites/dev/config/installed-apps.json";
  const shot = path.join(p.ROOT, "shots/h.jpg"), app = (name: string, web: number) => p.put(`apps/${name}/installer.json`, JSON.stringify({ documents: { [`App:${name}`]: { has_website: web } } }));
  p.put(had, '{"loopar":true,"Blog":"1"}'); app("blog", 1); app("other", 1); app("shop", 0);
  expect([homesOf(p.ROOT, "blog")!.homes, homesOf(p.ROOT, "shop")!.homes]).toEqual([[{ site: "web", domain: "", sure: true }], []]);
  await expect(look(p.ROOT, { path: "/", app: "shop" }, { shot })).rejects.toThrow(/shop isn't installed in any site that is on/);
  await expect(look(p.ROOT, { path: "/", app: "blog", site: "dev" }, { shot })).rejects.toThrow(/no site "dev" that is on with blog/);
  // Two websites in the same site: which one is seen isn't known, until it has a domain.
  fs.rmSync(path.join(p.ROOT, had)); p.put(dev, '{"loopar":true,"blog":"1","other":"1"}');
  if (BROWSER) {
    expect((await look(p.ROOT, { path: "/", app: "blog" }, { shot })).note).toMatch(/may be of another one/);
    await expect(look(p.ROOT, { path: "/posts", app: "blog" }, { shot })).rejects.toThrow(/another app: nothing is known/);
    p.put("sites/dev/config.json", '{"sites":{"blog.test":"blog"}}'); asked = [];
    expect(await look(p.ROOT, { path: "/", app: "blog" }, { shot })).toMatchObject({ site: "dev, by blog.test.localhost", text: "Fresh apples" });
    expect(asked[0]!.host).toBe("blog.test.localhost");
    fs.rmSync(path.join(p.ROOT, "sites/dev/config.json"));
  }
  fs.rmSync(path.join(p.ROOT, dev));
  expect(homesOf(p.ROOT, "blog")).toBeNull();
}, 60_000);

test.if(BROWSER)("what is written is looked at in its page: what fails since then is a check that fails, what failed before isn't", async () => {
  const cwd = process.cwd(), FILE = "apps/shop/modules/shop/client/x.tsx";
  p.put("apps/shop/installer.json", "{}"); p.put(FILE, "export const a = 1;\n");
  process.chdir(p.ROOT);
  try {
    const { approved, correcting } = await import("../studio/engine/flow.ts");
    const change = (to: string) => { p.it.says = [p.uses("edit_file", { path: FILE, old_text: "a = ", new_text: `a = ${to} + ` }), p.uses("propose", { explanation: "x", summary: "x", see: "/desk/Order/list" })]; return p.run("change", "shop", "x"); };
    broken = true;
    const same = await change("1"), next = approved(same)!;
    expect(same.see).toBe("/desk/Order/list");
    const kept = await p.run(next.task, next.app, next.text, next.more);
    expect([kept.checks!.at(-1)!.name, kept.checks!.at(-1)!.ok, kept.looked.length]).toEqual(["page", true, 2]);
    expect(kept.looked.map((l) => !!l.before)).toEqual([true, false]);
    broken = false;
    const other = approved(await change("2"))!, write = fs.watch(path.join(p.ROOT, FILE), () => { broken = true; });
    const bad = await p.run(other.task, other.app, other.text, other.more);
    write.close();
    expect(bad.answer).toMatch(/list fails since then/);
    expect(correcting(bad)!.text).toContain("Console: It broke in Order");
  } finally { process.chdir(cwd); }
}, 90_000);

test.if(BROWSER)("the model gets the picture of the website when it takes them, never one of the desk; an address it made up shows nothing", async () => {
  const { readConfig, writeConfig } = await import("../studio/engine/settings.ts"), config = readConfig(), cwd = process.cwd();
  p.put("apps/shop/installer.json", "{}"); process.chdir(p.ROOT); broken = false;
  const sees = async (path: string) => { p.it.says = [p.uses("see_page", { path }), { content: "Seen." }]; const s = await p.run("change", "shop", "How is it?"); return { s, last: p.it.heard[1].messages.at(-1) }; };
  try {
    expect((await sees("/")).last.role).toBe("tool");
    writeConfig({ ...config, other: { ...config.other!, sees: true } });
    const web = await sees("/");
    expect(web.last.content.map((c: any) => c.type)).toEqual(["text", "image_url"]);
    expect(web.last.content[1].image_url.url).toStartWith("data:image/jpeg;base64,/9j/");
    expect([web.last.picture, web.s.looked[0]!.sent]).toEqual([undefined, true]);
    // Kept by its file, not whole.
    expect(fs.readFileSync(path.join(p.ROOT, `.loopar/studio/talks/${web.s.id}.code`), "utf8")).not.toContain("base64");
    // Written, it sees how it was and how it is, and says what got worse.
    const { approved, correcting } = await import("../studio/engine/flow.ts"), FILE = "apps/shop/modules/shop/client/y.tsx";
    const written = async (of: string, says: string) => {
      p.put(FILE, "export const a = 1;\n");
      p.it.says = [p.uses("edit_file", { path: FILE, old_text: "a = 1", new_text: "a = 2" }), p.uses("propose", { explanation: "x", summary: "x", see: of })];
      const n = approved(await p.run("change", "shop", "Quita el titulo"))!;
      p.it.heard = []; p.it.says = [{ content: says }];
      return p.run(n.task, n.app, n.text, n.more);
    };
    const worse = await written("/", "Queda un hueco arriba.");
    expect([worse.applied, worse.doubt, worse.answer.endsWith("Queda un hueco arriba."), correcting(worse)?.more.title]).toEqual([true, "Queda un hueco arriba.", true, "Correct how it looks"]);
    expect(p.it.heard[0].messages.filter((m: any) => Array.isArray(m.content)).length).toBe(2);
    expect(JSON.stringify(p.it.heard[0].messages)).toContain("Quita el titulo");
    const well = await written("/", "FINE");
    expect([well.doubt, correcting(well)]).toEqual([undefined, null]);
    // One of the desk isn't compared by it: it has records.
    await written("/desk/Order/list", "FINE");
    expect(p.it.heard).toEqual([]);
    const desk = await sees("/desk/Order/list");
    expect([desk.last.role, desk.s.looked[0]!.desk, desk.s.looked[0]!.sent]).toEqual(["tool", true, undefined]);
    const ghost = await sees("/made/up");
    expect([ghost.s.looked, JSON.parse(ghost.last.content).note]).toEqual([[], expect.stringMatching(/If you guessed it/)]);
    // Asked for, with one that isn't given them by itself.
    writeConfig(config);
    p.it.says = [{ content: "It looks well." }];
    await p.run("change", "shop", "How does / look?", { after: web.s.id, picture: web.s.looked[0]!.shot });
    expect(p.it.heard[0].messages.at(-1).content[1].type).toBe("image_url");
  } finally { process.chdir(cwd); writeConfig(config); }
}, 90_000);

test("what it did is told in a line, and nothing when it only answered", () => {
  const step = (kind: any, of = "", more = {}) => ({ label: `${kind} ${of}`, state: "ok" as const, at: 0, did: { kind, of }, ...more });
  expect(activityOf([step("think")])).toBe("");
  expect(activityOf([step("think"), step("compare", "a/home.def.ts")])).toBe("Saw what changed in home.def.ts");
  expect(activityOf([step("read", "a/x.ts"), step("search", "total"), step("read", "a/y.ts"), step("edit", "a/x.ts")])).toBe("Read x.ts and y.ts, looked for \"total\"");
  expect(activityOf([step("check"), step("check", "", { state: "fail" })])).toBe("Ran the checks, 1 failed");
  // Of before each step said what it was.
  expect(activityOf([{ label: "Thinking about it", state: "ok", at: 0 }, { label: "Reading a.ts", state: "ok", at: 0 }, { label: "Reading b.ts", state: "ok", at: 0 }])).toBe("Reading a.ts and 1 more");
});

test("the open files go by their entity; a name in what it says is the file it knows", () => {
  const E = "apps/erp/modules/accounting/entities/journal-entry", B = "apps/erp/modules/billing", all = [`${E}/journal-entry.ts`, "apps/erp/jobs.ts", `${E}/journal-entry.def.ts`, `${E}/client/journal-entry-form.tsx`, `${B}/invoices.ts`, "apps/erp/badges.ts", `${B}/fiscal.ts`];
  expect(groupsOf(all).map((g) => [g.name, g.files.length])).toEqual([["journal-entry", 3], ["erp", 2], ["billing", 2]]);
  // Loose ones, by the folder they are in: the app, a module.
  expect(groupsOf(["a/core/auth/x.ts", "a/core/auth/y.ts", "a/modules/auth/x.ts", "a/modules/auth/y.ts"]).map((g) => g.name)).toEqual(["core/auth", "modules/auth"]);
  expect([...all, `${E}/totals.ts`].filter((f) => f.startsWith(E)).map((f) => shortOf(f, "journal-entry"))).toEqual([".ts", ".def.ts", "form.tsx", "totals.ts"]);
  expect(fileOf("journal-entry.def.ts:19", all)).toEqual({ file: all[2]!, line: 19 });
  expect([fileOf("other.ts", all), fileOf("min_height", all), fileOf("x/index.ts", ["a/x/index.ts", "b/x/index.ts"])]).toEqual([null, null, null]);
});
