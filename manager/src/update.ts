/**
 * `loopar update`: a Loopar up to date, with the Bun its new code asks for.
 * Its sites are backed up first; if anything fails, the code and the Bun go
 * back to how they were. The apps aren't touched: each has its own repository.
 */
import fs from "node:fs";
import path from "node:path";
import { bring, bunOf, wanted } from "./bun.ts";
import { No, short } from "./home.ts";
import { about, answers, bootService, forgetServer, lastWords, run, runCli, server, hand } from "./loopar.ts";
import { agrees, paint, say, step, tell, TOLD, warn } from "./say.ts";

const git = async (root: string, args: string[]) => (await run("git", args, { cwd: root, more: { GIT_TERMINAL_PROMPT: "0" } })).trim();

/** How its code is against its repository's. */
async function standing(root: string) {
  if (!fs.existsSync(path.join(root, ".git"))) throw new No("It wasn't installed with git: there is nothing to bring its changes from.");
  if (!await git(root, ["symbolic-ref", "-q", "HEAD"]).catch(() => "")) throw new No("Its code is at a fixed version, not on a branch: go back to the branch first (git switch master).");
  if (!await git(root, ["rev-parse", "--abbrev-ref", "@{u}"]).catch(() => "")) throw new No("Its branch follows none of a remote repository: there is nothing to bring its changes from.");
  const changed = (await git(root, ["status", "--porcelain", "--untracked-files=no"])).split("\n").filter(Boolean).map((l) => l.trim().replace(/^\S+\s+/, ""));
  const [ahead, behind] = (await git(root, ["rev-list", "--left-right", "--count", "HEAD...@{u}"])).split(/\s+/).map(Number) as [number, number];
  // bun.lock alone is what Bun wrote when installing: it writes it again.
  return { changed: changed.filter((f) => f !== "bun.lock").length, lock: changed.includes("bun.lock"), ahead, behind };
}

export async function update(root: string, { yes = false } = {}) {
  await standing(root);
  await step("Asking what is new", () => git(root, ["fetch", "--quiet"]).catch((e) => { throw new No(`Its repository can't be reached: ${e.message}`); }));
  const { changed, lock, ahead, behind } = await standing(root);
  if (!behind) { say(`\nIt is up to date: Loopar ${about(root).version}.${ahead ? ` It has ${ahead} commit${ahead > 1 ? "s" : ""} of yours that aren't pushed.` : ""}`); return; }
  if (changed) throw new No(`There is something new, but ${changed} file${changed > 1 ? "s" : ""} of the framework changed here and ${changed > 1 ? "aren't" : "isn't"} committed: bringing it over them could lose your work. Commit or set them aside first.`);
  if (ahead) throw new No(`There is something new, but this Loopar has ${ahead} commit${ahead > 1 ? "s" : ""} that its repository doesn't: join them by hand (git pull).`);

  const to = await git(root, ["rev-parse", "@{u}"]), old = await git(root, ["rev-parse", "HEAD"]);
  const { production } = about(root);
  const oldBun = await bunOf(root), was = wanted(root);
  const news = (await git(root, ["log", "--no-merges", "-15", "--format=%s", `HEAD..${to}`])).split("\n").filter(Boolean);
  // Who sees it in a screen was told already: it asks there, and comes again with the yes.
  if (!TOLD || !yes) say(`\n${behind} new commit${behind > 1 ? "s" : ""} for ${short(root)}:\n${news.map((n) => `  · ${n.slice(0, 100)}`).join("\n")}${behind > news.length ? `\n  … and ${behind - news.length} more` : ""}\n`);
  const question = production ? "It is in production: it goes on serving while the new release is built. Bring them?" : "Bring them?";
  if (TOLD && !yes) return tell({ news: question });
  if (!agrees(question, yes)) {
    if (!process.stdin.isTTY) say("Bring them with:  loopar update --yes");
    return;
  }

  const before = await server(root), up = before?.status === "online";
  let kept = true;
  await step("Backing up its sites", (note) => runCli(root, oldBun, ["backup", "create", "--all", "--local"], note).catch((e) => {
    // A site that isn't set up yet has nothing to keep; in production, nothing goes on without it.
    if (production) throw new Error(`The backup failed, so nothing was changed.\n${e.message}`);
    kept = false;
  }));
  if (!kept) warn("Not all of them could be: one that isn't set up yet has nothing to keep.");

  // From here on it isn't stopped halfway: it ends, or it goes back.
  const stay = () => say("\nIt is halfway: it ends by itself, or goes back.");
  process.on("SIGINT", stay);
  let bun = oldBun, deps = false, built = false;
  const build = (b: string) => (note: (l: string) => void) => run(b, ["run", "build"], { cwd: root, bun: b, onLine: note });
  try {
    await step("The new code", async () => {
      if (lock) await git(root, ["checkout", "HEAD", "--", "bun.lock"]);
      await git(root, ["merge", "--ff-only", "--quiet", to]);
      deps = /^(package\.json|bun\.lock|packages\/[^/]+\/package\.json)$/m.test(await git(root, ["diff", "--name-only", old, to]));
    });
    const now = wanted(root);
    if (now !== was) bun = await step(`Bun ${now}, in place of ${was}`, (note) => bring(now!, note));
    if (deps) await step("What it uses", (note) => run(bun, ["install"], { cwd: root, bun, onLine: note }));
    await step("Do your apps load with it?", (note) => runCli(root, bun, ["verify"], note));
    // Building makes the release live and moves the server to it.
    if (production) { await step("The release", build(bun)); built = true; }
    if (up) await step(production ? "Does it answer?" : "Restarting it", async (note) => {
      if (!production) await runCli(root, bun, ["restart"], note).catch((e) => { throw new Error(`The server doesn't start with the new code.\n${lastWords(root) || e.message}`); });
      // In production the one from before goes on serving when the new one can't start: that isn't updated.
      const after = await answers(root) ? await server(root) : null;
      if (after?.status !== "online" || after.pid === before!.pid) throw new Error(`The server doesn't start with the new code.\n${lastWords(root)}`);
    });
  } catch (e: any) {
    try {
      await step("Going back to how it was", async (note) => {
        await git(root, ["reset", "--keep", old]);
        if (deps) await run(oldBun, ["install"], { cwd: root, bun: oldBun, onLine: note });
        if (built) await build(oldBun)(note);
        if (up) { if (bun !== oldBun) await forgetServer(root); await runCli(root, oldBun, ["serve"], note); if (!await answers(root)) throw new Error("the server doesn't answer"); }
      });
    } catch (back: any) { throw new Error(`The update failed, and going back did too: ${back.message}\nIts code was at ${old.slice(0, 10)}. What failed first:\n${e.message}`, { cause: e }); }
    throw new Error(`The update didn't work, and everything is as it was. What failed:\n${e.message}`, { cause: e });
  } finally { process.off("SIGINT", stay); }

  // What starts it with the machine has the way to its Bun written in it.
  if (bun !== oldBun && bootService(root)) {
    say("\nIt starts with the machine: telling that service about its new Bun.");
    if (await hand(bun, ["bin/cli/index.js", "supervisor", "install"], { cwd: root })) warn(`It couldn't be told. Until then it starts with the Bun of before. Run, in ${short(root)}:  loopar supervisor install`);
  }
  say(`\n${paint("green", "✓")} Loopar ${about(root).version}.${up ? "" : " Its server was off, and stays off."} If App Manager shows an update for a site, do it there.`);
}
