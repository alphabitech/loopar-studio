/** A site inside the window, for whoever is signed in there (../lib/site-door.ts). */
import { openDoor } from "../lib/site-door.ts";
import { lastPorts, onPort } from "./where.ts";

/** The site tells the window which of its pages is seen, and nothing else: the window can't look by itself. */
const WHERE = "/__studio/where.js";
const tellsWhere = `(to) => {
  const tell = () => parent.postMessage({ studio: "at", at: location.pathname + location.search }, to);
  for (const k of ["pushState", "replaceState"]) { const was = history[k]; history[k] = function () { const r = was.apply(this, arguments); tell(); return r; }; }
  addEventListener("popstate", tell);
  tell();
}`;

export const startPreview = (framedBy: () => string) => onPort(lastPorts().site, (port) => openDoor({
  port,
  own: { [WHERE]: () => new Response(`(${tellsWhere})(${JSON.stringify(framedBy())})`, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" } }) },
  first: WHERE, page: (asked) => asked.get("sec-fetch-dest") === "iframe", framedBy, down: DOWN,
}));

const DOWN = `<!doctype html><meta charset="utf-8"><title>Down</title><body style="font:15px system-ui;display:grid;place-items:center;height:100vh;margin:0;color:#6c6680"><p>The server doesn't answer. It is shown here as soon as it does.</p><script>setTimeout(() => location.reload(), 3000)</script>`;
