/** A site inside the window, for whoever is signed in there (../lib/site-door.ts). */
import { openDoor, type Target } from "../lib/site-door.ts";
import { lastPorts, onPort } from "./where.ts";

/**
 * The site tells the window which of its pages is seen, and nothing else: the
 * window can't look by itself. And there are no tabs here: a link of the site
 * that asks for another one goes on in this, and with ⌘ (or Ctrl) any of them
 * is opened in the browser, by its own address.
 */
const WHERE = "/__studio/where.js";
const script = `(to, real) => {
  const tell = (how, at = location.pathname + location.search) => parent.postMessage({ studio: "at", at, how }, to);
  for (const [k, how] of [["pushState", "on"], ["replaceState", "same"]]) { const was = history[k]; history[k] = function () { const r = was.apply(this, arguments); tell(how); return r; }; }
  addEventListener("popstate", () => tell("back"));
  tell("on");
  const opens = window.open, inside = (u) => { try { const x = new URL(u, document.baseURI); return /^https?:$/.test(x.protocol) && (x.origin === location.origin || (real && x.hostname === new URL(real).hostname)) ? x.pathname + x.search + x.hash : ""; } catch { return ""; } };
  const go = (at) => { tell("on", at.split("#")[0]); location.assign(at); };
  addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || e.defaultPrevented || e.button || a.hasAttribute("download") || typeof a.href !== "string") return;
    const at = inside(a.href), away = a.target && !["_self", "_top", "_parent"].includes(a.target);
    if (!at) return;
    if ((e.metaKey || e.ctrlKey) && real) { e.preventDefault(); opens.call(window, real + at, "_blank"); }
    // By its own address it wouldn't let itself be shown here.
    else if (away || new URL(a.href).origin !== location.origin) { e.preventDefault(); go(at); }
  });
  // One with a size of its own is a small window, and not a page: it is left.
  window.open = function (u, name, how) { const at = u && !how ? inside(u) : ""; if (!at) return opens.apply(window, arguments); go(at); return window; };
}`;

export function startPreview(framedBy: () => string) {
  let real = "";
  const door = onPort(lastPorts().site, (port) => openDoor({
    port,
    own: { [WHERE]: () => new Response(`(${script})(${JSON.stringify(framedBy())}, ${JSON.stringify(real)})`, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" } }) },
    first: WHERE, page: (asked) => asked.get("sec-fetch-dest") === "iframe", framedBy, down: DOWN,
  }));
  return { ...door, /** `url`: where it is seen in a browser. */ show(t: (Target & { url: string }) | null) { try { real = t ? new URL(t.url).origin : ""; } catch { real = ""; } door.show(t); } };
}

const DOWN = `<!doctype html><meta charset="utf-8"><title>Down</title><body style="font:15px system-ui;display:grid;place-items:center;height:100vh;margin:0;color:#6c6680"><p>The server doesn't answer. It is shown here as soon as it does.</p><script>setTimeout(() => location.reload(), 3000)</script>`;
