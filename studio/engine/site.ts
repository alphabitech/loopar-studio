/**
 * Looking at a page of a site, with a browser that nobody sees: how it comes,
 * what fails in it and what the server refuses. A page of the desk is seen as
 * the Administrator for a moment, which Loopar only gives in development
 * (`visit`), and nothing is pressed in it. What it has is of the business: the
 * picture is for the user, and the model is told its errors and its labels,
 * never its records.
 */
import fs from "node:fs";
import path from "node:path";
import { scrubText } from "../lib/redact.ts";
import { openDoor } from "../lib/site-door.ts";
import type { Site } from "../loopar/contract.ts";
import { about, call, homesOf, serverStatus, type Homes } from "./loopar.ts";

export interface Seen {
  site: string;
  note?: string;
  /** Where it ended: it may send somewhere else. */
  at: string;
  status: number;
  seconds: number;
  /** What is wrong in it, each in a line. */
  wrong: string[];
  /** The labels, buttons and columns of the desk. */
  labels?: string[];
  /** What a page of the website says: anybody reads it. */
  text?: string;
  /** Where its links go, inside the site. */
  links?: string[];
  /** The picture, for the user. */
  shot: string;
}

const LISTENS = "/__studio/listens.js";
const listens = `(() => {
  const errors = [], add = (x) => { const t = String(x || "").replace(/https?:\\/\\/127\\.0\\.0\\.1:\\d+/g, "").slice(0, 400).trim(); if (t && errors.length < 40 && !errors.includes(t)) errors.push(t); };
  window.__studioErrors = errors;
  addEventListener("error", (e) => add(e.error ? (e.error.stack || e.error.message || e.error) : e.message || (e.target && (e.target.src || e.target.href) ? "It doesn't load: " + (e.target.src || e.target.href) : "")), true);
  addEventListener("unhandledrejection", (e) => add("Unhandled: " + ((e.reason && (e.reason.stack || e.reason.message)) || e.reason)));
  const was = console.error;
  // As it is written in the console: "%s" is what comes next.
  console.error = function (first, ...rest) { let text = String((first && first.message) || first); if (typeof first === "string") text = first.replace(/%[sdifoOc]/g, () => String(rest.shift() ?? "")); add(text); return was.apply(this, [first, ...rest]); };
})()`;

const LOOK = `(() => {
  const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden"; };
  const words = (e) => (e.innerText || e.getAttribute("aria-label") || "").trim().replace(/\\s+/g, " ").slice(0, 60);
  const name = (e) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + [...e.classList].slice(0, 4).map((c) => "." + c).join("");
  const over = document.documentElement.scrollWidth - innerWidth;
  const wide = over > 4 ? [...document.body.querySelectorAll("*")].find((e) => e.getBoundingClientRect().right > innerWidth + 4 && seen(e)) : null;
  return JSON.stringify({
    at: location.pathname, errors: window.__studioErrors || [], over, wide: wide ? name(wide) : "",
    broken: [...document.images].filter((i) => i.src && i.complete && !i.naturalWidth).map((i) => i.getAttribute("src").slice(0, 160)).slice(0, 10),
    alerts: [...document.querySelectorAll('[role="alert"]')].filter(seen).map((e) => e.innerText.trim().slice(0, 300)).filter(Boolean).slice(0, 5),
    labels: [...new Set([...document.querySelectorAll("label, th, button, [role=tab]")].filter((e) => seen(e) && !e.closest("td, nav, aside")).map(words).filter(Boolean))].slice(0, 80),
    links: [...new Set([...document.querySelectorAll("a[href]")].filter((a) => a.host === location.host && !a.getAttribute("href").startsWith("#")).map((a) => a.pathname + a.search))].slice(0, 60),
    text: (document.body.innerText || "").trim(),
  });
})()`;

const OF_DESK = /^\/desk(\/|$)/;

/** A Chrome of its own, without touching the one that is open; on a Mac without one, what the Mac brings. */
function browser(width: number, height: number) {
  const chrome = { type: "chrome" as const, url: false as const, argv: ["--hide-scrollbars", "--disable-background-networking", "--disable-component-update", ...(process.getuid?.() === 0 ? ["--no-sandbox"] : [])] };
  const open = (backend: any) => new Bun.WebView({ width, height, backend });
  try { return open(chrome); } catch (e) {
    if (process.platform === "darwin") return open("webkit");
    throw new Error("Looking at a page needs a browser on this machine: Chrome, Edge, Brave or Chromium.", { cause: e });
  }
}

const within = <T>(work: Promise<T>, ms: number, what: string) => Promise.race([work, Bun.sleep(ms).then(() => { throw new Error(what); })]);

/**
 * The site where apps are made or, without one, the first that is on. Of an
 * app, only where it is installed, and for its website, by the domain that
 * shows it: a site may have several, one for each app.
 */
function siteOf(all: Site[], name: unknown, app: string, its: Homes | null, desk: boolean) {
  const home = (s: Site) => its?.homes.find((h) => h.site === s.name), up = all.filter((s) => s.on), on = its ? up.filter(home) : up;
  if (its && !on.length) throw new Error(`${app} isn't installed in any site that is on, so its pages can't be seen${its.homes.length ? `: it is in ${its.homes.map((h) => h.site).join(", ")}, that ${its.homes.length > 1 ? "are" : "is"} off` : ""}. Other sites have nothing of it: go on without looking, and say so.`);
  const best = !desk && its?.website ? on.filter((s) => home(s)!.sure) : [], from = best.length ? best : on;
  const one = name ? on.find((s) => s.name === name || s.domain === name || home(s)?.domain === name) : from.find((s) => s.controlPlane) ?? from[0];
  if (!one) throw new Error(name ? `There is no site "${name}" that is on${its ? ` with ${app}` : ""}. There are: ${on.map((s) => s.name).join(", ") || "none"}` : "No site is on here.");
  const h = home(one);
  return { site: one, // By its local name: the public one may send to https, or out of this machine.
    domain: !desk && h?.domain ? (/(^|\.)localhost$/.test(h.domain) ? h.domain : `${h.domain}.localhost`) : one.domain, /** What is seen may be the website of another app. */ other: !desk && !!its?.website && !h?.sure };
}

/** A path of a site, and nothing else: it isn't for going around the internet. */
export function pathOf(given: unknown) {
  const text = String(given ?? "").trim(), url = new URL(text.startsWith("/") ? text : `/${text}`, "http://site");
  if (url.host !== "site" || url.pathname.startsWith("/__studio")) throw new Error("Give the path of a page of the site, as /desk/Night Shift/list.");
  return url.pathname + url.search;
}

/** As it is read. */
export const readable = (at: string) => { try { return decodeURI(at); } catch { return at; } };

export async function look(root: string, given: { path: unknown; site?: unknown; phone?: boolean; /** The app it is of. */ app?: string }, { signal, shot }: { signal?: AbortSignal; /** Where its picture is kept. */ shot: string }): Promise<Seen> {
  const where = pathOf(given.path);
  if (await serverStatus(root).catch(() => "stopped") !== "online") throw new Error("The server is down: nothing can be seen.");
  const desk = OF_DESK.test(where), { sites, port, locked } = await about(root), { site, domain, other } = siteOf(sites, given.site, given.app ?? "", given.app ? homesOf(root, given.app) : null, desk);
  if (desk && locked) throw new Error("This server is in production: its desk isn't looked at from here.");
  const cookies = desk ? (await call(root, "visit", { site: site.name }, { signal })).cookies : {};
  const refused = new Map<string, number>(), started = Date.now(), enter = `/__studio/${crypto.randomUUID()}`;
  let status = 0;
  const door = openDoor({
    own: {
      [LISTENS]: () => new Response(listens, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" } }),
      // It goes in with what lets it in, and only this browser knows by where.
      [enter]: () => new Response(null, { status: 302, headers: [["location", where], ...Object.entries(cookies).map(([k, v]): [string, string] => ["set-cookie", `${k}=${encodeURIComponent(v)}; Path=/; SameSite=Lax`])] }),
    },
    first: LISTENS, page: (asked) => { const to = asked.get("sec-fetch-dest"); return to ? to === "document" : !!asked.get("accept")?.includes("text/html"); },
    onAnswer: (a) => {
      if (a.page) { if (a.status < 300 || a.status >= 400) status = a.status; }
      // The browser asks for that one by itself.
      else if (a.status >= 400 && a.path !== "/favicon.ico") refused.set(`${a.method} ${readable(a.path)}`, a.status);
    },
  });
  door.show({ port, domain });
  let view: Bun.WebView | null = null;
  try {
    view = browser(given.phone ? 390 : 1360, given.phone ? 844 : 850);
    // The first time in development its code is prepared, and that takes a while.
    await within(view.navigate(`http://127.0.0.1:${door.port}${enter}`), 60_000, "The page doesn't end loading.");
    // Until it asks for nothing more: it shows itself, and then it brings what it has.
    for (let quiet = 0, end = Date.now() + 20_000; quiet < 4 && Date.now() < end;) { signal?.throwIfAborted(); await Bun.sleep(250); quiet = door.busy() ? 0 : quiet + 1; }
    const it = JSON.parse(String(await within(view.evaluate(LOOK), 10_000, "The page doesn't answer.")));
    if (other && status === 404) throw new Error(`${where} isn't in the website that ${site.name} shows, which is of another app: nothing is known of how it is in ${given.app}. Don't look at more pages of its website, and don't report it as a problem: say that to see it, ${given.app} has to be the Active web app of a site (System Settings), or have a domain of its own (Tenant Manager).`);
    const png = await within(view.screenshot({ format: "jpeg", quality: 80 } as any), 15_000, "No picture could be taken.");
    fs.mkdirSync(path.dirname(shot), { recursive: true, mode: 0o700 });
    fs.writeFileSync(shot, Buffer.from(await new Response(png as any).arrayBuffer()), { mode: 0o600 });
    const wrong = [
      ...(status >= 400 ? [`The page answers ${status}`] : []),
      ...[...refused].slice(0, 15).map(([p, s]) => `The server answers ${s} to ${p}`),
      ...it.errors.map((e: string) => `Console: ${scrubText(e)}`),
      ...it.alerts.map((a: string) => `It shows an alert: ${scrubText(a)}`),
      ...it.broken.map((b: string) => `A picture doesn't load: ${b}`),
      ...(it.over > 4 ? [`It is ${it.over} pixels wider than the ${given.phone ? "phone" : "window"}${it.wide ? `, because of ${it.wide}` : ""}`] : []),
      ...(it.text.length < 2 ? ["It is blank"] : []),
    ];
    return { site: domain === site.domain ? site.name : `${site.name}, by ${domain}`, ...(other ? { note: `${site.name} has the website of several apps: this may be of another one, not of ${given.app}.` } : {}), at: readable(it.at), status, seconds: Math.round((Date.now() - started) / 100) / 10, wrong, ...(OF_DESK.test(it.at) ? { labels: it.labels } : { text: it.text.slice(0, 5000), links: it.links.map(readable) }), shot: path.basename(shot) };
  } finally { view?.close(); door.stop(); }
}
