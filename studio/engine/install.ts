/**
 * Loopar itself: a new one on this machine, and bringing one up to date. That
 * is work of Loopar's own command (its manager/), which also brings the Bun
 * each one asks for; here its steps are shown.
 */
import fs from "node:fs";
import path from "node:path";
import { managerFile } from "../loopar/instances.ts";
import { git, repoInfo } from "./git.ts";
import { about, run } from "./loopar.ts";
import type { Work } from "./tasks.ts";

/** Run it, each of its steps as one of this work (its src/say.ts). What it warned of, and the address it gave. */
async function manager(w: Work, args: string[], signal: AbortSignal) {
  const command = managerFile();
  if (!command) throw new Error("This is done by Loopar's own command, `loopar`, and it isn't here. Install it, and ask again:\n\n  curl -fsSL https://loopar.build/install | sh");
  let url = "", saved = 0;
  const warnings: string[] = [], said: string[] = [];
  const { code } = await run(command, args, { cwd: "/", env: { LOOPAR_STEPS: "1" }, signal, timeoutMs: 60 * 60_000, onLine: (line) => {
    let it: Record<string, string>;
    try { it = JSON.parse(line); } catch { said.push(line); return; }
    const last = w.s.steps.at(-1);
    if (it.step) w.step(it.step);
    else if (it.ended) { if (last) last.note = ""; w.settle(it.ended === "ok" ? "ok" : "fail"); }
    else if (it.note && last && Date.now() - saved > 400) { saved = Date.now(); last.note = it.note.slice(0, 120); w.save(); }
    else if (it.warning) warnings.push(it.warning);
    else if (it.url) url = it.url;
  } });
  if (code) throw new Error(said.join("\n").trim() || `loopar ${args[0]} failed (${code})`);
  return { url, warnings };
}

async function install(w: Work) {
  const { dir, port } = w.s.given as { dir: string; port: number };
  const { url } = await manager(w, ["install", dir, "--port", String(port)], w.signal);
  w.s.answer = `Loopar is installed in ${dir}. Open ${url} in the browser to finish its setup: the database, and your user.`;
}

// ─── bringing one up to date ─────────────────────────────────────────────────

const REMOTE = { timeout: 120_000, env: { GIT_OPTIONAL_LOCKS: "1" } };
const sha = async (root: string, ref: string) => (await git(root, ["rev-parse", ref])).trim();

async function standing(w: Work) {
  const { root } = w;
  if (!fs.existsSync(path.join(root, ".git"))) throw new Error("It wasn't installed with git: there is nothing to bring its changes from.");
  if (!(await git(root, ["symbolic-ref", "-q", "HEAD"]).catch(() => ""))) throw new Error("Its code is at a fixed version, not on a branch: go back to the branch first (git switch main).");
  if (!(await git(root, ["rev-parse", "--abbrev-ref", "@{u}"]).catch(() => ""))) throw new Error("Its branch follows none of a remote repository: there is nothing to bring its changes from.");
  const now = await repoInfo(root, { tracked: true });
  // bun.lock alone is what Bun wrote when installing: it writes it again.
  const lock = now.changed === 1 && (await git(root, ["diff", "--name-only", "HEAD"])).trim() === "bun.lock";
  return { ...now, changed: lock ? 0 : now.changed, lock };
}

/** What is coming, before anything changes. */
async function update(w: Work) {
  const { root } = w;
  w.step("Asking its repository what is new");
  await standing(w);
  await git(root, ["fetch", "--quiet"], REMOTE).catch((e) => { throw new Error(`Its repository can't be reached: ${e.message}`); });
  const { changed, ahead, behind } = await standing(w);
  w.settle("ok", behind ? `${behind} new commit${behind > 1 ? "s" : ""}` : "nothing");
  if (!behind) { w.s.answer = ahead ? `It is up to date, with ${ahead} commit${ahead > 1 ? "s" : ""} of yours not pushed.` : "It is up to date."; return; }
  w.s.list = (await git(root, ["log", "--no-merges", "-60", "--format=%s", "HEAD..@{u}"])).trim().split("\n").filter(Boolean);
  if (changed) { w.s.answer = `There is something new, but ${changed} file${changed > 1 ? "s" : ""} of the framework changed here and aren't committed: bringing it over them could lose your work. Commit or set them aside first.`; return; }
  if (ahead) { w.s.answer = `There is something new, but this Loopar has ${ahead} commit${ahead > 1 ? "s" : ""} of its own that the repository doesn't: join them by hand (git pull).`; return; }
  const { mode, contract } = await about(root);
  w.s.given = { to: await sha(root, "@{u}") };
  w.s.answer = `${mode === "production" ? "It is in production: its sites are backed up, the new release is built while this one serves, and then it takes over." : "Its sites are backed up first and its server restarts at the end."} If something fails, the code goes back to how it was. Your apps aren't touched: each has its own repository.${contract ? "" : " After it, Studio can work with this Loopar."}`;
}

async function updateNow(w: Work) {
  // From here on it isn't stopped halfway: it ends, or it goes back.
  const { warnings } = await manager(w, ["update", w.root, "--yes"], new AbortController().signal);
  const { version } = await about(w.root);
  w.s.answer = [`It is up to date: Loopar ${version}. If App Manager shows an update for a site, do it there.`, ...warnings].join("\n\n");
}

export const TASKS = { install, update, "update-now": updateNow };
