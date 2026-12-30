/**
 * What the manager keeps, in ~/.loopar:
 *
 *   bin/loopar        its launcher
 *   manager/          its own code (install.sh brings it, `loopar upgrade` renews it)
 *   plugins/studio/   Loopar Studio, if it is installed (own.ts)
 *   bun/<version>/    each Bun that some Loopar needs, once
 *   instances.json    where the Loopars are; each one writes it too when it
 *                     starts (packages/loopar/bin/agent/instances.ts)
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const home = () => process.env.LOOPAR_HOME || path.join(os.homedir(), ".loopar");
/** Loopar Studio: its code and its page, without a Bun, since it runs on one of those that are here. */
export const studioDir = () => path.join(home(), "plugins/studio");
/** As it is typed: ~/ for what is yours. */
export const short = (file: string) => (file === os.homedir() || file.startsWith(os.homedir() + path.sep) ? `~${file.slice(os.homedir().length)}` : file);
export const readJson = (file: string): any => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; } };

/** Something the user can put right: told without a trace. */
export class No extends Error {}

export interface Instance { path: string; seenAt: number }
const file = () => path.join(home(), "instances.json");

export const isLoopar = (dir: string) => fs.existsSync(path.join(dir, "packages/loopar/package.json")) && fs.existsSync(path.join(dir, "package.json"));

/** The Loopar this folder is in, or null. */
export function rootOf(dir: string): string | null {
  for (let at = path.resolve(dir); ; at = path.dirname(at)) {
    if (isLoopar(at)) return fs.realpathSync(at);
    if (at === path.dirname(at)) return null;
  }
}

/** Those that are written down, also the ones whose folder is gone. */
export function readInstances(): Instance[] {
  const list = readJson(file());
  return Array.isArray(list) ? list.filter((i) => typeof i?.path === "string") : [];
}
export const loopars = () => readInstances().map((i) => i.path).filter(isLoopar);

function writeInstances(list: Instance[]) {
  fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  const tmp = `${file()}.${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(list, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file());
}

export function noteInstance(dir: string) {
  const at = fs.realpathSync(dir);
  writeInstances([...readInstances().filter((i) => i.path !== at), { path: at, seenAt: Date.now() }].sort((a, b) => a.path.localeCompare(b.path)));
}

/** False when it wasn't there. */
export function forgetInstance(dir: string) {
  const all = readInstances(), left = all.filter((i) => i.path !== dir);
  if (left.length < all.length) writeInstances(left);
  return left.length < all.length;
}
