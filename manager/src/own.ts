/** The manager's own things: its launcher, bringing itself up to date, and Loopar Studio, its plugin. */
import fs from "node:fs";
import path from "node:path";
import { APART, bring, wanted } from "./bun.ts";
import { home, No, readJson, short, studioDir } from "./home.ts";
import { hand, run } from "./loopar.ts";
import { doing, plugin, saysYes, terminal, type Face } from "./face.ts";
import { paint, step } from "./say.ts";

/** Its code: ~/.loopar/manager/manager, or a checkout of its repository while it is worked on. */
export const CODE = path.join(import.meta.dirname, "..");
export const version = () => String(readJson(path.join(CODE, "../package.json")).version);
const bin = (name: string) => path.join(home(), "bin", name);

/** What `loopar` is in the terminal. install.sh writes the same. */
function launch(bun: string, code: string) {
  const next = `${bin("loopar")}.new`;
  fs.writeFileSync(next, `#!/bin/sh\n# Loopar's manager. \`loopar help\` tells what it does; \`loopar upgrade\` writes this again.\nexec "${bun}" ${APART.join(" ")} "${path.join(code, "loopar.ts")}" "$@"\n`, { mode: 0o755 });
  fs.renameSync(next, bin("loopar"));
}

export async function upgrade() {
  const repo = path.join(home(), "manager");
  if (!CODE.startsWith(repo + path.sep)) throw new No(`This one runs from ${short(CODE)}: bring that up to date with git.`);
  const git = (...args: string[]) => run("git", ["-C", repo, ...args], { cwd: home(), more: { GIT_TERMINAL_PROMPT: "0" } });
  const had = version(), old = (await git("rev-parse", "HEAD")).trim();
  try {
    await step("Asking what is new", () => git("fetch", "--quiet", "--depth", "1", "origin", "HEAD"));
    await git("reset", "--quiet", "--hard", "FETCH_HEAD");
    const bun = await bring(wanted(repo) ?? Bun.version, (what) => console.log(what));
    await run(bun, [...APART, path.join(CODE, "loopar.ts"), "--version"], { cwd: home() });
    launch(bun, CODE);
  } catch (e: any) {
    await git("reset", "--quiet", "--hard", old).catch(() => {});
    throw new Error(`It couldn't be brought up to date, and it is as it was.\n${e.message}`, { cause: e });
  }
  if (studioHere()) await step("Loopar Studio too", () => bringStudio(true));
  console.log(had === version() ? `loopar ${had} is the last one.` : `${paint("green", "✓")} loopar ${version()} (it was ${had})`);
}

// ─── Loopar Studio ───────────────────────────────────────────────────────────

const STUDIO = process.env.LOOPAR_DOWNLOAD || "https://github.com/alphabitech/loopar-studio/releases/latest/download";
export const studioHere = () => fs.existsSync(path.join(studioDir(), "index.js"));

/** Put a folder with it in its place: it was tried before, and whoever has the one from before open keeps it. */
export async function putStudio(dir: string) {
  const bun = await bring(wanted(dir) ?? Bun.version);
  fs.mkdirSync(path.dirname(studioDir()), { recursive: true });
  await run(bun, [...APART, path.join(dir, "index.js"), "--version"], { cwd: dir });
  const old = `${dir}.old`;
  if (fs.existsSync(studioDir())) fs.renameSync(studioDir(), old);
  fs.renameSync(dir, studioDir());
  fs.rmSync(old, { recursive: true, force: true });
  // Until it was a plugin it was a program of its own, with a Bun inside.
  fs.rmSync(bin("loopar-studio"), { force: true });
}

/** `newer`: only if what is published is another version. */
export async function bringStudio(newer = false) {
  const name = "loopar-studio.tar.gz";
  const ask = async (file: string) => {
    const r = await fetch(`${STUDIO}/${file}`, { signal: AbortSignal.timeout(10 * 60_000) }).catch((e) => { throw new No(`Loopar Studio can't be reached: ${e.message}`); });
    if (!r.ok) throw new No(r.status === 404 ? "There is no Loopar Studio published for this version of `loopar` yet." : `${STUDIO} answers ${r.status}.`);
    return r;
  };
  if (newer && (await ask("version.txt").then((r) => r.text())).trim() === readJson(path.join(studioDir(), "package.json")).version) return;
  const dir = fs.mkdtempSync(path.join(home(), ".studio-"));
  try {
    const [sums, packed] = await Promise.all([ask("SHA256SUMS").then((r) => r.text()), ask(name).then((r) => r.bytes())]);
    if (sums.split("\n").find((l) => l.endsWith(` ${name}`))?.split(/\s+/)[0] !== new Bun.CryptoHasher("sha256").update(packed).digest("hex")) throw new No("What came isn't what was published. Nothing was changed.");
    fs.writeFileSync(`${dir}.tgz`, packed);
    await run("tar", ["-xzf", `${dir}.tgz`, "-C", dir], { cwd: dir });
    await putStudio(dir);
  } finally { for (const f of [dir, `${dir}.tgz`]) fs.rmSync(f, { recursive: true, force: true }); }
}

/** True when it is here, or it is now. */
export async function withStudio(face: Face, why: string) {
  if (studioHere()) return true;
  face.tell({ kind: "text", as: "said", text: `${why}\nIt is experimental, and it isn't needed: everything of Loopar works without it.` });
  if (face.alone || !await saysYes(face, "Install it?", [{ key: "y", label: "Yes, install it (3 MB)" }, { key: "n", label: "No" }])) return false;
  await doing(face, "Bringing Loopar Studio", () => bringStudio());
  return true;
}

/** `loopar studio …`. */
export async function studio(args: string[]) {
  if (args[0] === "upgrade" && studioHere()) { await step("Bringing Loopar Studio", () => bringStudio()); return 0; }
  // Its app of the Mac asks for an address, and there is nobody to answer.
  if (args[0] === "--url" && !studioHere()) throw new No("Loopar Studio isn't installed here:  loopar studio");
  const face = terminal();
  if (!await withStudio(face, "Loopar Studio is a window to make and change your apps: an editor, your site and an AI assistant.")) return 1;
  if (args[0] === "upgrade") return 0;
  if (args[0] === "model") return plugin(face, args);
  return hand(await bring(wanted(studioDir()) ?? Bun.version), [...APART, path.join(studioDir(), "index.js"), ...(["extend", "help", "--help", "--version"].includes(args[0] ?? "") ? args : ["open", ...args])], { cwd: process.cwd() });
}
