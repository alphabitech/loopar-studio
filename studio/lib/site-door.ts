/**
 * A site of a Loopar, through a port of this machine that only passes what
 * is asked, as the site itself. A site doesn't let itself be put in another
 * page (X-Frame-Options), and it shouldn't; here it comes without that, and
 * with a script first that tells how its pages go. One site at a time.
 */
export interface Target { /** Of its core. */ port: number; domain: string }

const HOP = ["connection", "keep-alive", "transfer-encoding", "upgrade", "content-encoding", "content-length"];

export interface DoorOptions {
  port?: number;
  /** Answered here, and not by the site: by path. */
  own: Record<string, () => Response>;
  /** Of those, the script that goes first in each page. */
  first: string;
  /** What each page is asked as: what isn't a page is passed as it is. */
  page: (asked: Headers) => boolean;
  /** Who puts it in a page. */
  framedBy?: () => string;
  down?: string;
  /** What the site answered to each thing. */
  onAnswer?: (a: { method: string; path: string; status: number; page: boolean }) => void;
}

export function openDoor({ port = 0, own: mine, first, page: isPage, framedBy, down = "", onAnswer }: DoorOptions) {
  let target: Target | null = null, busy = 0;
  const own = () => `http://127.0.0.1:${server.port}`;
  const theirs = () => `http://${target!.domain}`;

  /** As its browser would send it to the site: its name, and without the window's own cookie. */
  const headersFor = (from: Headers) => {
    const h = new Headers(from);
    h.set("host", target!.domain);
    h.delete("accept-encoding");
    const cookie = (h.get("cookie") || "").split(/;\s*/).filter((c) => c && !c.startsWith("studio_")).join("; ");
    if (cookie) h.set("cookie", cookie); else h.delete("cookie");
    if (h.get("origin") === own()) h.set("origin", theirs());
    const referer = h.get("referer");
    if (referer?.startsWith(own())) h.set("referer", theirs() + referer.slice(own().length));
    return h;
  };

  const server = Bun.serve<{ url: string; headers: Headers; to?: WebSocket; waiting: (string | Buffer)[] }, never>({
    hostname: "127.0.0.1", port, idleTimeout: 120, maxRequestBodySize: 200 * 1024 * 1024,
    async fetch(req, self) {
      // By its number only: a name that leads here is somebody else's page.
      if (req.headers.get("host") !== `127.0.0.1:${self.port}`) return new Response("Not here", { status: 421 });
      if (!target) return new Response("Choose a site.", { status: 404 });
      const url = new URL(req.url), at = `127.0.0.1:${target.port}${url.pathname}${url.search}`;
      if (req.headers.get("upgrade")?.toLowerCase() === "websocket") {
        const protocol = req.headers.get("sec-websocket-protocol");
        return self.upgrade(req, { data: { url: `ws://${at}`, headers: headersFor(req.headers), waiting: [] }, ...(protocol ? { headers: { "sec-websocket-protocol": protocol.split(",")[0]!.trim() } } : {}) }) ? undefined : new Response("", { status: 400 });
      }
      if (Object.hasOwn(mine, url.pathname)) return mine[url.pathname]!();
      const page = isPage(req.headers), told = (status: number) => onAnswer?.({ method: req.method, path: url.pathname, status, page });
      let r: Response;
      busy++;
      try { r = await fetch(`http://${at}`, { method: req.method, headers: headersFor(req.headers), body: req.body, redirect: "manual", signal: req.signal }); }
      catch { told(502); return new Response(down, { status: 502, headers: { "content-type": "text/html; charset=utf-8" } }); }
      finally { busy--; }
      told(r.status);
      const h = new Headers(r.headers);
      for (const k of [...HOP, "x-frame-options", "strict-transport-security"]) h.delete(k);
      const csp = h.get("content-security-policy");
      if (csp && framedBy) h.set("content-security-policy", csp.replace(/frame-ancestors[^;]*/, `frame-ancestors ${framedBy()}`));
      const location = h.get("location");
      if (location) h.set("location", location.replace(new RegExp(`^https?://${target.domain.replaceAll(".", "\\.")}(:\\d+)?(?=/|$)`), own()));
      const out = new Response(r.body, { status: r.status, headers: h });
      return page && h.get("content-type")?.startsWith("text/html") ? new HTMLRewriter().on("head", { element(e) { e.prepend(`<script src="${first}"></script>`, { html: true }); } }).transform(out) : out;
    },
    websocket: {
      idleTimeout: 120,
      open(ws) {
        const { url, headers, waiting } = ws.data;
        const keep: Record<string, string> = {};
        for (const k of ["host", "cookie", "origin", "user-agent", "sec-websocket-protocol"]) { const v = headers.get(k); if (v) keep[k] = v; }
        const to = new WebSocket(url, { headers: keep } as any);
        to.binaryType = "arraybuffer";
        ws.data.to = to;
        to.onopen = () => { for (const m of waiting.splice(0)) to.send(m as any); };
        to.onmessage = (e) => { ws.send(e.data as any); };
        to.onclose = () => ws.close();
        to.onerror = () => ws.close();
      },
      message(ws, m) { const { to, waiting } = ws.data; if (to?.readyState === WebSocket.OPEN) to.send(m as any); else waiting.push(m); },
      close(ws) { ws.data.to?.close(); },
    },
  });
  return { port: server.port!, /** How much is being asked now. */ busy: () => busy, show: (t: Target | null) => { target = t; }, stop: () => server.stop(true) };
}
