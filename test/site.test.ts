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
