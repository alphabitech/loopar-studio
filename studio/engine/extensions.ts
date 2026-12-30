/**
 * What Studio is given besides what it brings: folders of texts, in
 * ~/.loopar/extensions, of a private repository or of a folder of yours.
 *
 *   extension.json   { "name", "description", "framework": true? }
 *   guide/*.md       topics for the model, as the guide of a Loopar (guide.ts)
 *   commands/*.md    "# /name" and "> what it does" first; the rest is what is
 *                    asked, with $ARGS where what follows the command goes
 *
 * Only texts: nothing of an extension is ever run. `framework` opens working
 * on Loopar itself, besides its apps.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { home } from "../loopar/instances.ts";
import { cleanEnv } from "./loopar.ts";

export interface Command { name: string; what: string; text: string; extension: string; /** It is of working on Loopar itself, whatever is chosen. */ framework: boolean }
export interface Extension { name: string; description: string; framework: boolean; dir: string; /** A folder of yours, not a copy. */ linked: boolean; commands: Command[] }

const base = () => path.join(home(), "extensions");
/** A link could point to anything of this machine: only files that are there. */
const texts = (dir: string) => { try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.endsWith(".md") && e.name !== "README.md").map((e) => path.join(dir, e.name)).sort(); } catch { return []; } };

function readOne(dir: string): Extension {
  let said: any;
  try { said = JSON.parse(fs.readFileSync(path.join(dir, "extension.json"), "utf8")); }
  catch (e: any) { throw new Error(e?.code === "ENOENT" ? "It isn't an extension of Studio: it has no extension.json." : `Its extension.json can't be read: ${e.message}`); }
  if (!/^[a-z0-9][a-z0-9-]{0,40}$/.test(String(said?.name))) throw new Error('Its extension.json needs a "name" in lowercase letters, numbers and dashes.');
  const commands = texts(path.join(dir, "commands")).flatMap((file): Command[] => {
    const text = fs.readFileSync(file, "utf8").slice(0, 20_000);
    const m = /^# (\/[a-z][a-z0-9-]*)\n+> (.+)\n+([\s\S]+)/.exec(text);
    return m ? [{ name: m[1]!, what: m[2]!.trim(), text: m[3]!.trim(), extension: said.name, framework: said.framework === true }] : [];
  });
  return { name: said.name, description: String(said.description || ""), framework: said.framework === true, dir, linked: false, commands };
}

export function extensions(): Extension[] {
  let names: string[] = [];
  try { names = fs.readdirSync(base()).filter((n) => !n.startsWith(".")).sort(); } catch { return []; }
  return names.flatMap((n) => {
    const dir = path.join(base(), n);
    try { return [{ ...readOne(dir), linked: fs.lstatSync(dir).isSymbolicLink() }]; } catch { return []; }
  });
}

/** Working on the framework itself is open. */
export const frameworkOpen = () => extensions().some((e) => e.framework);
export const commands = (): Command[] => extensions().flatMap((e) => e.commands);
/** The folders with topics for what is worked on: of the framework, or of apps. */
export const guidesFor = (framework: boolean) => extensions().filter((e) => e.framework === framework).map((e) => path.join(e.dir, "guide"));

/** What a command asks, with what was written after it. */
export const asked = (c: Command, rest: string) => (c.text.includes("$ARGS") ? c.text.replaceAll("$ARGS", rest) : [c.text, rest].filter(Boolean).join("\n\n"));

// ─── adding and taking away ──────────────────────────────────────────────────

const git = (args: string[], cwd: string) => Bun.spawnSync(["git", ...args], { cwd, env: cleanEnv(), stdio: ["inherit", "ignore", "pipe"] });

function put(name: string, make: (to: string) => void) {
  const to = path.join(base(), name);
  // The one there was, of a folder or of a repository, gives way.
  if (fs.lstatSync(to, { throwIfNoEntry: false })) remove(name);
  make(to);
}

/** `from`: owner/repo of GitHub, the address of a repository, or a folder. Again: brought up to date. */
export function extend(from: string): Extension {
  fs.mkdirSync(base(), { recursive: true, mode: 0o700 });
  const folder = path.resolve(from.replace(/^~(?=\/|$)/, os.homedir()));
  if (fs.existsSync(folder) && fs.statSync(folder).isDirectory()) {
    const it = readOne(folder);
    put(it.name, (to) => fs.symlinkSync(fs.realpathSync(folder), to));
    return { ...it, linked: true };
  }
  const short = /^[\w.-]+\/[\w.-]+$/.test(from);
  if (!short && !/^(https:\/\/|ssh:\/\/|git@)/.test(from)) throw new Error(`"${from}" is neither a folder, nor owner/repo, nor the address of a repository.`);
  const tmp = fs.mkdtempSync(path.join(base(), ".new-"));
  try {
    // A private one: with the accounts git has here, by https or by ssh.
    const ways = short ? [`https://github.com/${from}.git`, `git@github.com:${from}.git`] : [from];
    let why = "";
    const got = ways.some((url) => {
      const r = git(["clone", "--quiet", "--depth", "1", "--", url, "it"], tmp);
      if (r.exitCode) why ||= r.stderr.toString().trim();
      return !r.exitCode;
    });
    if (!got) throw new Error(`It can't be brought: ${why}`);
    const it = readOne(path.join(tmp, "it"));
    put(it.name, (to) => fs.renameSync(path.join(tmp, "it"), to));
    return { ...it, dir: path.join(base(), it.name) };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

export function remove(name: string) {
  const dir = path.join(base(), path.basename(name));
  const there = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!there) throw new Error(`There is no extension "${name}".`);
  // Of a folder of yours only the link goes.
  if (there.isSymbolicLink()) fs.unlinkSync(dir); else fs.rmSync(dir, { recursive: true });
}
