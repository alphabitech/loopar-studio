/**
 * Loopar itself: a new one on this machine, and bringing one up to date.
 * With git and Bun, as by hand; an update that doesn't work goes back.
 */
import fs from "node:fs";
import path from "node:path";
import { isLoopar, noteInstance } from "../loopar/instances.ts";
import { git, repoInfo } from "./git.ts";
import { about, answers, BUN, bunHere, call, knowsUs, lastWords, power, run, runtime, serverRun, serverStatus } from "./loopar.ts";
import type { Work } from "./tasks.ts";

/** Bun's own installer. */
const BUN_FROM = process.env.BUN_INSTALLER || "https://bun.sh/install";
export const SOURCE = process.env.LOOPAR_SOURCE || "https://github.com/alphabitech/loopar-framework.git";

/** Runs it, showing its last line beside the step; throws with its end when it fails. */
async function doing(w: Work, command: string, args: string[], { cwd, env, signal = w.signal, timeoutMs = 20 * 60_000 }: { cwd: string; env?: Record<string, string>; signal?: AbortSignal; timeoutMs?: number }) {
  let told = 0;
  const { code, out } = await run(command, args, { cwd, env, signal, timeoutMs, onLine: (line) => {
    const last = w.s.steps.at(-1);
    if (!last || Date.now() - told < 400) return;
    told = Date.now();
    last.note = line.slice(0, 120);
    w.save();
  } });
  const step = w.s.steps.at(-1);
  if (step) step.note = "";
  if (code) throw new Error(out.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "").trim().split(/[\r\n]+/).filter(Boolean).slice(-8).join("\n") || `${path.basename(command)} ${args[0]} failed (${code})`);
  return out;
}

// ─── a new one ───────────────────────────────────────────────────────────────

async function install(w: Work) {
  const { dir, port } = w.s.given as { dir: string; port: number };
  w.step("Seeing that Bun and git are here");
  await run("git", ["--version"], { cwd: "/", timeoutMs: 10_000 }).catch(() => { throw new Error("git isn't installed, and it is what brings Loopar."); });
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new Error(`${dir} has something inside. Choose a new folder.`);
  let bun = bunHere();
  if (!bun || bun.old) {
    // The window said so before (askInstall). Not `bun upgrade`: it doesn't work for every way of having installed it.
    w.step(bun ? `Bringing Bun up to date: ${bun.version} is here, and Loopar needs ${BUN}` : "Installing Bun");
    await doing(w, "bash", ["-c", `set -o pipefail; curl -fsSL '${BUN_FROM}' | bash`], { cwd: "/" });
    bun = bunHere();
    if (!bun || bun.old) throw new Error("Bun's installer ended, but there is no newer Bun here. See https://bun.sh");
  }
  fs.mkdirSync(path.dirname(dir), { recursive: true });
  try { await bringOne(w, bun.file); }
  // Nothing was in that folder: half of a Loopar would only be in the way of trying again.
  catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
  noteInstance(dir);

  w.step("Starting its server");
  await power(dir, "start", w.signal);
  if (!await answers(dir, w.signal)) throw new Error("It is installed, but its server doesn't answer yet. Choose it on the left to see its log (l).");
  w.settle("ok", "it answers");
  const url = (await about(dir)).sites[0]?.url ?? `http://dev.localhost:${port}`;
  w.s.answer = `Loopar is installed in ${dir}. Open ${url} in the browser to finish its setup: the database, and your user.`;
}

async function bringOne(w: Work, bun: string) {
  const { dir, port, edge } = w.s.given as { dir: string; port: number; edge: boolean };
  w.step("Bringing Loopar");
  await doing(w, "git", ["clone", "--progress", SOURCE, dir], { cwd: path.dirname(dir), env: { GIT_TERMINAL_PROMPT: "0" } });
  if (!isLoopar(dir)) throw new Error(`What came from ${SOURCE} isn't a Loopar.`);
  w.step("Installing what it uses");
  // Its first site and its port are made here (bin/setup/ensure-site.ts).
  await doing(w, bun, ["install"], { cwd: dir, env: { PORT: String(port) } });
  if (knowsUs(dir)) await call(dir, "configure", { port, edge });
  else {
    const file = path.join(dir, "config/core.json");
    let now = {};
    try { now = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* not there yet */ }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ ...now, port, edge: { enabled: edge } }, null, 2)}\n`);
  }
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
  const { root } = w;
  const to = String(w.s.given?.to || "");
  // From here on it isn't stopped halfway: it ends, or it goes back.
  const signal = new AbortController().signal;
  const here = { cwd: root, signal };
  const { changed, ahead, lock } = await standing(w);
  if (changed || ahead || !to) throw new Error("Its code changed since you looked. Ask for the update again (/update).");
  const old = await sha(root, "HEAD");
  const production = (await about(root)).mode === "production";
  const wasUp = await serverStatus(root) === "online";
  const before = await serverRun(root);
  const bun = runtime();

  w.step("Backing up its sites");
  try { await doing(w, bun, ["bin/cli/index.js", "backup", "create", "--all", "--local"], here); w.settle("ok"); }
  catch (e: any) {
    // A site that isn't set up yet has nothing to keep; in production, nothing goes on without it.
    if (production) throw new Error(`The backup failed, so nothing was changed.\n${e.message}`);
    w.settle("warn", "not all of them could be");
  }

  let deps = false, built = false;
  try {
    w.step("Bringing the new code");
    if (lock) await git(root, ["checkout", "HEAD", "--", "bun.lock"], REMOTE);
    await git(root, ["merge", "--ff-only", "--quiet", to], REMOTE);
    deps = /^(package\.json|bun\.lock|packages\/[^/]+\/package\.json)$/m.test(await git(root, ["diff", "--name-only", old, to]));
    if (deps) { w.step("Installing what it uses"); await doing(w, bun, ["install"], here); }
    w.step("Seeing that your apps load with it");
    await doing(w, bun, ["bin/cli/index.js", "verify"], here);
    // Building makes the release live and moves the server to it.
    if (production) { w.step("Building the release"); await doing(w, bun, ["run", "build"], { ...here, timeoutMs: 40 * 60_000 }); built = true; }
    if (wasUp) {
      w.step("Restarting its server");
      if (!production) await power(root, "restart", signal);
      // In production the one from before goes on serving when the new one can't start: that isn't updated.
      if (!await answers(root, signal) || await serverStatus(root) !== "online" || await serverRun(root) === before) throw new Error(`The server doesn't start with the new code.\n${lastWords(root)}`);
      w.settle("ok", "it answers");
    }
  } catch (e: any) {
    w.settle("fail");
    w.step("Going back to how it was");
    try {
      await git(root, ["reset", "--keep", old], REMOTE);
      if (deps) await doing(w, bun, ["install"], here);
      if (built) await doing(w, bun, ["run", "build"], { ...here, timeoutMs: 40 * 60_000 });
      if (wasUp) { await power(root, "restart", signal); if (!await answers(root, signal)) throw new Error("the server doesn't answer"); }
      w.settle("ok");
    } catch (back: any) {
      w.settle("fail");
      throw new Error(`The update failed, and going back did too: ${back.message}\nIts code was at ${old.slice(0, 10)}. What failed first:\n${e.message}`);
    }
    throw new Error(`The update didn't work, and everything is as it was. What failed:\n${e.message}`);
  }
  const { version } = await about(root);
  w.s.answer = `It is up to date: Loopar ${version}.${wasUp ? "" : " Its server was off, and stays off."} If App Manager shows an update for a site, do it there.`;
}

export const TASKS = { install, update, "update-now": updateNow };
