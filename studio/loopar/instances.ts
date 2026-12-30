/**
 * The Loopars of this machine, and where things are: it is of the manager,
 * that Studio is a plugin of (../../manager/src). Each Loopar also writes
 * that it is here when its supervisor starts.
 */
import fs from "node:fs";
import path from "node:path";
import { bunFile, wanted } from "../../manager/src/bun.ts";
import { forgetInstance, home, isLoopar, noteInstance as note, readInstances } from "../../manager/src/home.ts";

export { forgetInstance, home, isLoopar, readInstances };
export const noteInstance = (dir: string) => { if (isLoopar(dir)) note(dir); };

/** The command `loopar`, or null. */
export const managerFile = () => { const file = path.join(home(), "bin/loopar"); return fs.existsSync(file) ? file : null; };

/** The Bun that is kept for a Loopar: the version it asks for. */
export function keptBun(root: string) {
  const version = wanted(root), file = version && bunFile(version);
  return file && fs.existsSync(file) ? file : null;
}
