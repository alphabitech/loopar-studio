/**
 * What was taken away from the folder of a Loopar, and how a setting was
 * before it was changed: kept with the rest of what Studio keeps of it, out of
 * its git, for a month. Its own, and not that of the machine: a server has none.
 */
import fs from "node:fs";
import path from "node:path";
import { madeAgain } from "../lib/kinds.ts";
import { studioDir, writable } from "./files.ts";

/** `before`: it is still there, and this is how it was. */
export interface Gone { id: string; path: string; at: number; dir: boolean; why: "deleted" | "before" }
const DAYS = 30, KEPT_BEFORE = 100;
const ID = /^[0-9a-z]{9}-[0-9a-f]{6}$/;
const dirOf = (root: string) => path.join(studioDir(root), "trash");
const at = (root: string, id: string) => { if (!ID.test(id)) throw new Error("It isn't in the trash."); return path.join(dirOf(root), id); };

/** To another disk, a move is a copy. */
function carry(from: string, to: string) {
  try { fs.renameSync(from, to); }
  catch (e: any) { if (e.code !== "EXDEV") throw e; fs.cpSync(from, to, { recursive: true, verbatimSymlinks: true }); fs.rmSync(from, { recursive: true, force: true }); }
}

export function trashed(root: string): Gone[] {
  let names: string[] = [];
  try { names = fs.readdirSync(dirOf(root)).filter((n) => ID.test(n)); } catch { return []; }
  return names.sort().reverse().flatMap((id) => { try { return [{ id, ...JSON.parse(fs.readFileSync(path.join(at(root, id), "about.json"), "utf8")) }]; } catch { return []; } });
}

function clean(root: string) {
  const all = trashed(root), old = Date.now() - DAYS * 86_400_000;
  for (const g of [...all.filter((x) => x.at < old), ...all.filter((x) => x.why === "before").slice(KEPT_BEFORE)]) fs.rmSync(at(root, g.id), { recursive: true, force: true });
}

/** null: it isn't kept, a program makes it again. */
export function putAside(root: string, rel: string, why: Gone["why"]): Gone | null {
  const from = path.join(root, rel), dir = fs.lstatSync(from).isDirectory();
  if (why === "deleted" && madeAgain(rel)) { fs.rmSync(from, { recursive: true, force: true }); return null; }
  const id = `${Date.now().toString(36).padStart(9, "0")}-${Buffer.from(crypto.getRandomValues(new Uint8Array(3))).toString("hex")}`, to = at(root, id), gone = { path: rel, at: Date.now(), dir, why };
  fs.mkdirSync(to, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(to, "about.json"), JSON.stringify(gone), { mode: 0o600 });
  if (why === "before") fs.copyFileSync(from, path.join(to, "it")); else carry(from, path.join(to, "it"));
  clean(root);
  return { id, ...gone };
}

/** Where it was. How a setting was takes the place of how it is, that is kept in turn. */
export function putBack(root: string, id: string) {
  const g = trashed(root).find((x) => x.id === id);
  if (!g) throw new Error("It isn't in the trash any more.");
  writable(root, g.dir ? `${g.path}/x.ts` : g.path, { hand: true });
  const to = path.join(root, g.path);
  if (fs.existsSync(to)) { if (g.why === "deleted") throw new Error(`There is another ${g.path} now: move it, and then put this one back.`); putAside(root, g.path, "before"); }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (g.why === "before") fs.copyFileSync(path.join(at(root, id), "it"), to); else carry(path.join(at(root, id), "it"), to);
  fs.rmSync(at(root, id), { recursive: true, force: true });
  return g;
}

export function empty(root: string, id?: string) { for (const g of trashed(root)) if (!id || g.id === id) fs.rmSync(at(root, g.id), { recursive: true, force: true }); }
