/** The Loopars of this machine among themselves: what they are called, what they can't share, and where another one fits. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { About } from "../loopar/contract.ts";
import { portFree } from "./loopar.ts";

export const folder = (v: string) => path.resolve(v.trim().replace(/^~(?=\/|$)/, os.homedir()));
export const short = (dir: string) => (dir.startsWith(`${os.homedir()}/`) ? `~${dir.slice(os.homedir().length)}` : dir);

/** Its folder's name, with the one above when two are called the same. */
export const nameIn = (paths: string[], p: string) => (paths.filter((x) => path.basename(x) === path.basename(p)).length > 1 ? path.join(path.basename(path.dirname(p)), path.basename(p)) : path.basename(p));

interface One { name: string; about: About | null; up: boolean }

/** Two servers can't have the same port, nor two the front door of the machine. */
export function clashing(l: One, others: One[]): string[] {
  const out: string[] = [];
  if (!l.about) return out;
  for (const o of others) {
    if (!o.about || !o.up) continue;
    if (o.about.port === l.about.port) out.push(`${o.name} is using port ${l.about.port}: this one needs another ("port" in config/core.json).`);
    else if (l.about.edge && o.about.edge?.http === l.about.edge.http) out.push(`${o.name} has the machine's port ${l.about.edge.http}: this one answers only on ${l.about.port}.`);
  }
  return out;
}

export function freePort(taken: (number | undefined)[]) {
  // In development each one uses the next too.
  const used = new Set(taken.flatMap((p) => (p ? [p, p + 1] : [])));
  const free = (p: number) => !used.has(p) && portFree(p);
  let port = 3000;
  while (!free(port) || !free(port + 1)) port++;
  return port;
}

export function newFolder() {
  let n = 1;
  const at = () => path.join(os.homedir(), n === 1 ? "loopar" : `loopar-${n}`);
  while (fs.existsSync(at())) n++;
  return at();
}

/** "" when a Loopar can be installed there, else why not. */
export const badFolder = (v: string) => { const d = folder(v); return v.trim() && (!fs.existsSync(d) || !fs.readdirSync(d).length) ? "" : "That folder has something inside"; };
export function badPort(v: unknown, taken: Map<number, string>) {
  const p = Number(v);
  if (!Number.isInteger(p) || p < 1024 || p > 65535) return "From 1024 to 65535";
  return taken.has(p) ? `${taken.get(p)} has that one` : portFree(p) ? "" : "Another program is using that one";
}
