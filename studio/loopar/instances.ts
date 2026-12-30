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

/** The folder Studio is made from, with its repository: where it is worked on as one more thing of the list (../engine/itself.ts). */
export const isStudio = (dir: string) => fs.existsSync(path.join(dir, "studio/index.ts")) && fs.existsSync(path.join(dir, "manager/loopar.ts"));
const sourceFile = () => path.join(home(), "studio-source.json");
export function studioSource(): string | null {
  try { const dir = JSON.parse(fs.readFileSync(sourceFile(), "utf8")).path; return typeof dir === "string" && isStudio(dir) ? dir : null; } catch { return null; }
}
/** null: it isn't on the list any more. */
export function noteStudio(dir: string | null) {
  if (!dir) return fs.rmSync(sourceFile(), { force: true });
  fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  fs.writeFileSync(sourceFile(), JSON.stringify({ path: fs.realpathSync(dir) }), { mode: 0o600 });
}
