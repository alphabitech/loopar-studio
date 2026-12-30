/** Opening the window: the server that shows it (server.ts) is one for this user, started when it isn't there. */
import fs from "node:fs";
import { spawn } from "node:child_process";
import { cleanEnv, self } from "../engine/loopar.ts";
import { openUrl } from "../../manager/ui/open-url.ts";
import { build, windowFile } from "./where.ts";

interface There { port: number; secret: string; pid: number }
const read = (): There | null => { try { return JSON.parse(fs.readFileSync(windowFile(), "utf8")); } catch { return null; } };

async function ask(t: There, what: string): Promise<any> {
  try {
    const r = await fetch(`http://127.0.0.1:${t.port}${what}`, { headers: { "x-studio-secret": t.secret }, signal: AbortSignal.timeout(2000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

async function running(): Promise<There> {
  const t = read(), said = t && await ask(t, "/ping");
  if (t && said?.build === build()) return t;
  // Another program: that page is told to be opened again.
  if (t && said) await ask(t, "/quit");
  const [command, args] = self(["__window"]);
  const child = spawn(command, args, { env: cleanEnv(), detached: true, stdio: "ignore" });
  child.unref();
  for (const end = Date.now() + 30_000; Date.now() < end;) {
    await Bun.sleep(100);
    const now = read();
    if (now && now.pid === child.pid && await ask(now, "/ping")) return now;
    if (child.exitCode !== null) break;
  }
  throw new Error("The window doesn't start.");
}

/** Its address, for one use and for a minute. */
export async function address(at = "") {
  const t = await running(), { key } = await ask(t, "/key");
  return `http://127.0.0.1:${t.port}/?key=${key}${at ? `&at=${encodeURIComponent(at)}` : ""}`;
}

const MAC = ["Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium"];
const LINUX = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"];

/** A window of its own where there is a browser that gives one, else a tab. */
export async function show(url: string) {
  const start = (command: string, args: string[]) => { spawn(command, args, { detached: true, stdio: "ignore" }).unref(); return true; };
  if (process.platform === "darwin" && !process.env.SSH_CONNECTION) {
    const app = MAC.find((a) => fs.existsSync(`/Applications/${a}.app`));
    if (app) return start("open", ["-na", app, "--args", `--app=${url}`, "--window-size=1500,950"]);
  } else if (process.platform === "linux" && (process.env.DISPLAY || process.env.WAYLAND_DISPLAY)) {
    const bin = LINUX.map((b) => Bun.which(b)).find(Boolean);
    if (bin) return start(bin, [`--app=${url}`, "--window-size=1500,950"]);
  }
  return openUrl(url);
}
