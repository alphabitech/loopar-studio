import fs from "node:fs";
import path from "node:path";
import { COMPILED } from "../engine/loopar.ts";
import { home } from "../loopar/instances.ts";
import pkg from "../../package.json" with { type: "json" };

/** Where the window's server says how to reach it: only this user can read it. */
export const windowFile = () => path.join(home(), "window.json");

/** What a browser keeps of a page (widths, what was open, a site's sign-in) is of its port: the ones of the last time, if they are free. */
const portsFile = () => path.join(home(), "window-ports.json");
export const lastPorts = (): { page?: number; site?: number } => { try { return JSON.parse(fs.readFileSync(portsFile(), "utf8")); } catch { return {}; } };
export const keepPorts = (ports: { page: number; site: number }) => { try { fs.writeFileSync(portsFile(), JSON.stringify(ports), { mode: 0o600 }); } catch { /* the next time, others */ } };
/** With that port or, when somebody has it, with any. */
export function onPort<T>(port: number | undefined, open: (port: number) => T): T {
  if (Number.isInteger(port) && port! > 1024 && port! < 65536) try { return open(port!); } catch { /* taken */ }
  return open(0);
}

/** Which program it is: one made again isn't the one that was running. From its source, each time is another. */
export const build = () => (COMPILED ? `${pkg.version} ${fs.statSync(process.execPath).mtimeMs}` : String(process.pid));
