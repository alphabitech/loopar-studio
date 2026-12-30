/**
 * Why a Loopar doesn't work, without any AI: what its files, its log and the
 * machine tell. Most falls are explained here: something that isn't
 * installed, a port that another one has, a full disk, the machine that went
 * off. What only its code explains is said so, for the assistant (repair.ts).
 */
import fs from "node:fs";
import path from "node:path";
import { bunOf, stored, wanted } from "./bun.ts";
import { loopars, readJson, short } from "./home.ts";
import { fmtBytes, fmtDur } from "../ui/draw.ts";
import { about, lastRun, lastWords, portFree, power, run, runCli, server, siteUrl, stays } from "./loopar.ts";
import { freePort } from "./install.ts";
import { broken, look, type Seen } from "./look.ts";

/** What was looked at. `ok` null: it is only told. `name`: in a word, for when all that is fine is told together. */
export interface Check { name: string; ok: boolean | null; text: string; more?: string }
/** What puts it right, in the words it is asked with. */
export interface Remedy { label: string; run: (note: (line: string) => void) => Promise<void> }
export interface Diagnosis {
  seen: Seen;
  /** What happens, in a sentence. */
  what: string;
  /** What it said when it fell. */
  words: string;
  remedy: Remedy | null;
  /** Its code has to be read to know more. */
  code: boolean;
  /** The app where it breaks, when that can be told. */
  app: string | null;
  checks: Check[];
}

const git = (cwd: string, ...args: string[]) => run("git", args, { cwd }).then((s) => s.trim(), () => "");

/** Which program listens there, when the system tells. */
async function whoHas(port: number) {
  const out = await run("sh", ["-c", `lsof -nP -iTCP:${port} -sTCP:LISTEN -Fpc 2>/dev/null || ss -Hltnp "sport = :${port}"`], { cwd: "/" }).catch(() => "");
  const pid = /^p(\d+)/m.exec(out)?.[1] ?? /pid=(\d+)/.exec(out)?.[1], name = /^c(.+)/m.exec(out)?.[1] ?? /\(\("([^"]+)"/.exec(out)?.[1];
  return pid ? `${name || "a program"} (${pid})` : "another program";
}

/** What it and its packages say they use, and isn't there. */
function notInstalled(root: string) {
  const out = new Set<string>();
  for (const f of ["package.json", ...fs.globSync("packages/*/package.json", { cwd: root })]) {
    const at = [root, path.join(root, path.dirname(f))];
    for (const name of Object.keys(readJson(path.join(root, f)).dependencies ?? {})) if (!at.some((d) => fs.existsSync(path.join(d, "node_modules", name)))) out.add(name);
  }
  return [...out].sort();
}

/** What changed in the last day: a fall is almost always of what was touched last. */
async function changedLately(root: string) {
  const day = 24 * 3600_000, now = Date.now();
  let apps: string[] = [];
  try { apps = fs.readdirSync(path.join(root, "apps")).filter((a) => fs.existsSync(path.join(root, "apps", a, ".git"))); } catch { /* none */ }
  const all = await Promise.all(["", ...apps.map((a) => `apps/${a}`)].map(async (where) => {
    const dir = path.join(root, where);
    const [last, status] = await Promise.all([git(dir, "log", "-1", "--format=%ct %s"), git(dir, "status", "--porcelain")]);
    const files = status.split("\n").filter(Boolean).map((l) => l.replace(/^\s*\S+\s+/, "")).filter((f) => !/^"?(apps|sites|config|bun\.lock)/.test(f) || where);
    const touched = Math.max(0, ...files.map((f) => { try { return fs.statSync(path.join(dir, f)).mtimeMs; } catch { return 0; } }));
    const [, at, title] = /^(\d+) (.*)/.exec(last) ?? [];
    const name = where || "Loopar itself";
    if (touched > now - day) return { at: touched, where, text: `${name}: ${files.length} file${files.length > 1 ? "s" : ""} changed ${fmtDur(now - touched)} ago, not committed` };
    if (Number(at) * 1000 > now - day) return { at: Number(at) * 1000, where, text: `${name}: "${title!.slice(0, 60)}", ${fmtDur(now - Number(at) * 1000)} ago` };
    return null;
  }));
  return all.filter((x) => !!x).sort((a, b) => b.at - a.at);
}

/** The app of the first of its files that is named: the ones of the framework come after, in what was calling. */
export const appIn = (text: string) => [...text.matchAll(/\bapps\/([\w-]+)\//g)].map((m) => m[1]!).find((a) => a !== "loopar") ?? null;

export async function diagnose(root: string, told: (c: Check) => void = () => {}): Promise<Diagnosis> {
  const checks: Check[] = [], tell = (name: string, ok: boolean | null, text: string, more = "") => { const c = { name, ok, text, ...(more ? { more } : {}) }; checks.push(c); told(c); };
  const seen = await look(root), { state, port, production } = seen;
  const end = (what: string, rest: Partial<Diagnosis> = {}): Diagnosis => ({ seen, what, words: "", remedy: null, code: false, app: null, checks, ...rest });
  if (state === "gone") { tell("the folder", false, `There is no Loopar in ${short(root)}`); return end(`Its folder isn't there any more. If it was moved:  loopar add <folder>.  If it was deleted:  loopar forget ${short(root)}`); }
  const s = seen.server, ago = (at?: number | null) => (at ? ` ${fmtDur(Date.now() - at)} ago` : "");

  const down = broken(state);

  // ─── its server
  if (state === "on") tell("its server", true, `Its server runs${s?.startedAt ? `, for ${fmtDur(Date.now() - s.startedAt)}` : ""}`);
  else if (state === "fallen") tell("its server", false, `Its server fell${ago(s?.lastCrash?.at)}, and after ${s?.crashes} tries nobody starts it again`);
  else if (state === "falling") tell("its server", false, `Its server falls as soon as it starts: ${s?.crashes} time${s?.crashes === 1 ? "" : "s"}, the last${ago(s?.lastCrash?.at)}`);
  else if (state === "cut") tell("its server", false, "Its server was running when the machine went off, or something ended it by force");
  else if (state === "starting") tell("its server", null, "Its server is starting");
  else tell("its server", null, "Its server is off: it was stopped, it didn't fall");

  let page = 0;
  if (state === "on") {
    page = await fetch(`http://127.0.0.1:${port}/`, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { host: new URL(siteUrl(root) ?? "http://localhost").host }, proxy: "" } as RequestInit).then((r) => r.status, () => -1);
    tell("what it answers", page > 0 && page < 500, page < 0 ? "It doesn't answer" : page < 500 ? "It answers" : `It answers with an error (${page})`);
  }

  // ─── the machine
  const bun = wanted(root);
  if (!bun) { tell("its Bun", false, "It is from before Loopar ran on Bun"); return end("It is too old for this command. Bring it up to date by hand (git pull), and come back."); }
  tell("its Bun", true, stored().includes(bun) ? `Its Bun, ${bun}` : `Its Bun, ${bun}: it is brought when it starts`);
  const disk = fs.statfsSync(root), room = disk.bavail * disk.bsize;
  tell("the disk", room > 300 * 1024 ** 2, `Room in the disk: ${fmtBytes(room)}`);
  const running = state === "on" || state === "starting" || state === "stopping";
  let busy = "";
  // One that falls and is started again has it for a moment, each time: then it is only said if that is what it says.
  if (!running && (state !== "falling" || /EADDRINUSE|in use/i.test(lastWords(root))) && !portFree(port)) {
    const ups = await Promise.all(loopars().filter((o) => o !== root && about(o).port === port).map(async (o) => ((await server(o))?.status === "online" ? o : "")));
    const other = ups.find(Boolean);
    busy = other ? `the Loopar of ${short(other)}` : await whoHas(port);
    tell("its port", false, `Its port, ${port}, is taken by ${busy}`);
  } else tell("its port", true, `Its port, ${port}`);
  const missing = notInstalled(root), some = missing.slice(0, 5).join(", ") + (missing.length > 5 ? ` and ${missing.length - 5} more` : "");
  tell("what it uses", !missing.length, missing.length ? `Not all it uses is installed: ${some}` : "What it uses is installed");

  // ─── what it said
  const spoke = state === "off" ? [] : lastRun(root, state === "on" ? 1 : 2), words = state === "off" ? "" : lastWords(root), all = spoke.map((l) => l.text).join("\n");
  const start = (label = "Start it", first?: Remedy["run"]): Remedy => ({ label, run: async (note) => {
    const b = await bunOf(root, note);
    await first?.(note);
    await power(root, b, state === "on" || state === "falling" ? "restart" : "start", note);
    if (!await stays(root)) throw new Error(lastWords(root) || "It started, but it doesn't answer.");
  } });

  if (room < 100 * 1024 ** 2 || /ENOSPC/.test(words)) return end("The disk is full: it can write neither its log nor its data. Make room and start it again.", { words });
  if (busy) {
    // In production something in front of it, or a firewall, may count on that number.
    const other = production ? 0 : freePort();
    return end(`Port ${port} is taken by ${busy}, and two can't have the same. ${production ? 'Stop that one, or give this one another: "port" in config/core.json.' : "Stop that one, or give this one another."}`, { words, remedy: other ? start(`Give it port ${other}, that is free, and start it`, async () => {
      const file = path.join(root, "config/core.json");
      fs.writeFileSync(file, `${JSON.stringify({ ...readJson(file), port: other }, null, 2)}\n`);
    }) : null });
  }
  const install = () => start(state === "on" ? "Install what is missing and restart it" : "Install what is missing and start it", async (note) => { const b = await bunOf(root, note); await run(b, ["install"], { cwd: root, bun: b, onLine: note }); });
  const lacks = (text: string) => /Cannot find (?:package|module) ['"](?!apps\/)([^'".\/][^'"]*)['"]/.exec(text)?.[1];
  if (missing.length) return end(`It uses ${some}, and ${missing.length > 1 ? "they aren't" : "it isn't"} installed.${state === "on" ? " It runs with what it had loaded: what needs it fails." : ""}`, { words: lacks(words) ? words : "", remedy: install() });
  const denied = /EACCES[^\n]*?['"]([^'"]+)['"]/.exec(words)?.[1];
  if (denied) return end(`It may not write in ${short(denied)}. It happens when it was once started with sudo. Make it yours again:  sudo chown -R $(whoami) ${short(root)}`, { words });

  // ─── its apps
  let load = "";
  try { const b = await bunOf(root); await runCli(root, b, ["verify"]); tell("its apps", true, "Its apps load"); }
  // Only what fails and where, without its advice, that is for who brings another version.
  catch (e: any) { load = e.message.split("\n").map((l: string) => l.trim()).filter((l: string) => /apps\/|packages\/|error|cannot/i.test(l) && !/^❌|Bring the matching/.test(l)).join("\n") || e.message; tell("its apps", false, "Its code doesn't load as it is now", load); }
  const lost = lacks(load) ?? lacks(words);
  if (lost) return end(`It uses "${lost}", and it isn't installed.`, { words: load || words, remedy: install() });
  const lately = await changedLately(root);
  if (lately.length) tell("changes", null, "Changed in the last day", lately.slice(0, 5).map((l) => l.text).join("\n"));
  // Where it breaks: what it says or, if it doesn't, the app that was touched last.
  const app = appIn(load) ?? appIn(words) ?? appIn(all.slice(-8000)) ?? (load || words ? /^apps\/(?!loopar$)(.+)/.exec(lately[0]?.where ?? "")?.[1] ?? null : null);

  if (load) {
    // What serves in production is what was built: the one from before still works.
    const back = production ? await previousRelease(root) : null;
    return end(state === "on" ? `It runs, but ${app ? `the app ${app}` : "its code"} has an error: what is of it fails, now or when it is restarted.` : `Its code has an error${app ? `, in the app ${app}` : ""}.`, { words: load, code: true, app, remedy: back && /\bdist\/|build\/releases|entry-server/.test(load) ? back : null });
  }
  // The same error each time it starts isn't of a moment.
  if (down && /(^|\] )(Type|Reference|Syntax|Range)Error\b/m.test(words) && (s?.crashes ?? 0) > 1) {
    const at = /\bat [^\n]*?((?:apps\/(?!loopar\/)|packages\/)[^\s():]+:\d+)/.exec(all)?.[1];
    return end(`Its code has an error${app ? `, in the app ${app}` : ""}: it falls each time it starts.`, { words: at ? `${words}\nat ${at}` : words, code: true, app });
  }
  if (state === "on") {
    // It goes on serving with them: they are told, in case one is what is being looked for.
    const errors = spoke.filter((l) => l.err && /^(\[[^\]]+\] )*(\w*Error\b|error:|❌|✗)/i.test(l.text)).map((l) => l.text.trim());
    if (errors.length) tell("its log", null, `Errors in its log since it started: ${errors.length}`, [...new Set(errors.reverse())].slice(0, 3).map((l) => l.slice(0, 160)).join("\n"));
    if (page > 0 && page < 500) return end("Nothing is broken that can be seen from here: it runs, it answers and its apps load.");
    return end(page < 0 ? "Its server is there but it doesn't answer: something keeps it busy, or stuck." : "Its server runs, but its page fails.", { words, app, code: true, remedy: (production && page > 0 ? await previousRelease(root) : null) ?? start("Restart it") });
  }
  if (state === "starting") return end("It is starting. If in a minute it isn't on, look again.");
  if (state === "off") return end("It was stopped. Nothing else is wrong.", { remedy: start() });
  if (state === "cut") return end(`It stopped with the machine, and nothing started it again.${seen.boot ? "" : " So that it starts by itself the next time:  loopar boot"}`, { words: "", remedy: start() });
  if (/(ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH)[^\n]*|Access denied for user|password authentication failed|SQLITE_(CORRUPT|CANTOPEN|FULL|READONLY)/i.test(words)) return end("Its database doesn't let it in: see that it runs, and that its user and password are the ones it has.", { words, remedy: start("Try again") });
  if (/EADDRINUSE|port \d+ is (?:already )?in use/i.test(words)) return end(`Another program had port ${port} when it started. Now it is free.`, { words, remedy: start() });
  if (s?.lastCrash?.signal === "SIGKILL" || s?.exitSignal === "SIGKILL") return end("The system ended it by force (SIGKILL). It almost always means that the machine ran out of memory.", { words: "", remedy: start("Start it again") });
  return end(words ? "It fell with an error, though its code loads: it may be of a moment, or of what it does when it starts." : "It fell without saying why.", { words, app, code: true, remedy: start("Try to start it again") });
}

/** The release of before the one that serves, if there is one (its packages/loopar/bin/releases.ts). */
export async function previousRelease(root: string): Promise<Remedy | null> {
  const bun = await bunOf(root), file = "./packages/loopar/bin/releases.ts";
  if (!fs.existsSync(path.join(root, file))) return null;
  const ask = async (code: string) => JSON.parse((await run(bun, ["-e", `import * as r from ${JSON.stringify(file)}; ${code}`], { cwd: root, bun })).trim().split("\n").at(-1)!);
  const all: { tag: string; at: number | null; live: boolean }[] = await ask("console.log(JSON.stringify(r.listReleases(process.cwd())))").catch(() => []);
  const before = all[all.findIndex((r) => r.live) + 1];
  if (!before || !all.some((r) => r.live)) return null;
  return { label: `Go back to the release of ${before.at ? `${fmtDur(Date.now() - before.at)} ago` : before.tag}`, run: async (note) => {
    await ask(`r.activateRelease(process.cwd(), ${JSON.stringify(before.tag)}); console.log("true")`);
    await power(root, bun, "start", note);
    if (!await stays(root)) throw new Error(lastWords(root) || "It doesn't answer with that one either.");
  } };
}

/** All of it in words, for the assistant: what was looked at already isn't looked at again. */
export const inWords = (d: Diagnosis) => [`${d.what}`, "", "What was checked:", ...d.checks.map((c) => `- ${c.ok === false ? "WRONG: " : c.ok ? "fine: " : ""}${c.text}${c.more ? `\n  ${c.more.replace(/\n/g, "\n  ")}` : ""}`), ...(d.words ? ["", "What it said when it fell:", d.words] : [])].join("\n");

