#!/usr/bin/env bun
/**
 * Loopar Studio: works on the apps of every Loopar of this machine with an AI
 * model of yours, and looks after the Loopars themselves. A program of its
 * own, `loopar`: it loads no code of the Loopars it works on, each of another
 * version, but asks them (loopar/contract.ts).
 *
 *   engine/     the work, each piece in its own process: apps, new apps, installs
 *   work.ts     what is shown and what each key does
 *   loopars.ts  the Loopars as a whole: state, start and stop, log
 *   render.ts   the screen, with the pieces of ui/
 *   loopar/     what is agreed with every Loopar
 */
import fs from "node:fs";
import path from "node:path";
import pkg from "../package.json" with { type: "json" };

const args = process.argv.slice(2);

const HELP = `Loopar Studio ${pkg.version}

  loopar                    open it: the Loopars of this machine and their apps
  loopar studio             the same in a window, with the code and the site
  loopar install [folder]   a new Loopar on this machine
  loopar list               the Loopars there are, as JSON
  loopar upgrade            bring Studio itself up to date
  loopar extend [what]      its extensions; what: owner/repo, or a folder, to add
                            one or bring it up to date (--remove <name>)
  loopar --at <folder>      open it on that Loopar

Inside a Loopar's folder, what isn't one of these is a command of that Loopar,
the same as "bun loopar …" (start, restart, logs, prod, backup…):

  loopar restart
  loopar help               those it has`;

/** The Loopar this folder is in, if any. */
async function around(dir: string) {
  const { isLoopar } = await import("./loopar/instances.ts");
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    if (isLoopar(d)) return fs.realpathSync(d);
    if (d === path.dirname(d)) return null;
  }
}

async function list() {
  const { readInstances, isLoopar } = await import("./loopar/instances.ts");
  const { about, serverStatus } = await import("./engine/loopar.ts");
  const all = await Promise.all(readInstances().map(async ({ path: at }) => {
    if (!isLoopar(at)) return { path: at, gone: true };
    const a = await about(at).catch(() => null);
    return { path: at, server: await serverStatus(at), ...(a ? { version: a.version, mode: a.mode, port: a.port, sites: a.sites } : {}) };
  }));
  console.log(JSON.stringify(all, null, 2));
}

/** A command of the Loopar this folder is in: `bun loopar …`, from any folder of it. */
async function hand(root: string) {
  const { cleanEnv, runtime } = await import("./engine/loopar.ts");
  const p = Bun.spawn([runtime(), path.join(root, "bin/cli/index.js"), ...args], { cwd: root, env: cleanEnv(), stdio: ["inherit", "inherit", "inherit"] });
  // The terminal gives Ctrl+C to both: this one waits, and ends as the other does.
  process.on("SIGINT", () => {});
  for (const signal of ["SIGTERM", "SIGHUP"] as const) process.on(signal, () => p.kill(signal));
  return await p.exited;
}

/** The screen; `open`: a command of it to start with. */
async function screen(open = "") {
  if (!process.stdout.isTTY || !process.stdin.isTTY) { console.error("Studio needs a terminal (or use: loopar list)."); process.exit(1); }
  const [{ A, enterScreen, exitScreen, quit }, { setRender }, { render }, { onData }, work, loopars, { noteInstance }] = await Promise.all([
    import("./ui/term.ts"), import("./ui/screen.ts"), import("./render.ts"), import("./input.ts"), import("./work.ts"), import("./loopars.ts"), import("./loopar/instances.ts"),
  ]);
  setRender(render);
  const asked = args[0] === "--at" ? args[1] : process.cwd();
  const at = await around(asked || process.cwd());
  // Used from inside one: it is known from now on.
  if (at) noteInstance(at);
  loopars.readList();
  const i = loopars.loopars().findIndex((l) => l.path === at);
  if (i >= 0) work.studioState().at = i;

  enterScreen();
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on("data", onData);
  process.stdout.on("resize", render);
  process.on("SIGINT", () => quit());
  process.on("SIGTERM", () => quit());
  // However it ends, the terminal comes back usable.
  const restore = () => { try { exitScreen(); process.stdin.setRawMode?.(false); } catch { /* it is gone */ } };
  process.on("exit", restore);
  const crash = (e: any) => { restore(); console.error("\nStudio stopped on an unexpected error (what it was doing goes on):\n", e?.stack || e); process.exit(1); };
  process.on("uncaughtException", crash);
  process.on("unhandledRejection", crash);
  work.openStudio();
  loopars.watchLoopars();
  if (open) loopars.commandOf(open, args.slice(1).join(" "));
  setInterval(() => process.stdout.write(A.mouseKeep), 2000);
}

async function openWindow([first, second]: string[]) {
  // `--url`: only its address, for the app of the Mac (app/main.m), that shows it.
  const only = first === "--url", given = only ? second : first;
  const { address, show } = await import("./window/open.ts"), { openApp } = await import("./window/app.ts"), { noteInstance } = await import("./loopar/instances.ts");
  try {
    const at = only && !given ? null : await around(given || process.cwd());
    if (at) noteInstance(at);
    if (only) { console.log(await address(at ?? "")); return 0; }
    if (openApp(at ?? "")) { console.log("Loopar Studio is open."); return 0; }
    const url = await address(at ?? "");
    if (await show(url)) console.log("Loopar Studio is open in its window.");
    else console.log(`There is no browser here. Within a minute, open this address on this machine:\n\n  ${url}`);
    return 0;
  } catch (e: any) { console.error(e.message); return 1; }
}

async function extendWith([what, name]: string[]) {
  const { extend, extensions, remove } = await import("./engine/extensions.ts");
  const line = (e: ReturnType<typeof extend>) => `${e.name}  ${e.description}${e.framework ? "\n  opens working on Loopar itself" : ""}${e.commands.length ? `\n  commands: ${e.commands.map((c) => c.name).join(" ")}` : ""}${e.linked ? "\n  from a folder of yours" : ""}`;
  try {
    if (what === "--remove") { remove(name || ""); console.log(`✓ ${name} is out.`); return 0; }
    if (what) { console.log(`✓ ${line(extend(what))}`); return 0; }
    const all = extensions();
    console.log(all.length ? all.map(line).join("\n\n") : "There is none. loopar extend <owner/repo | folder> adds one: texts that Studio is given (knowledge, commands), never code that is run.");
    return 0;
  } catch (e: any) { console.error(e.message); return 1; }
}

async function main() {
  const [first] = args;
  if (first === "__work") return (await import("./engine/run.ts")).main(args[1]!, args[2]!);
  if (!first || first === "--at") return screen();
  if (first === "install") return screen("/install");
  if (first === "__window") { (await import("./window/server.ts")).serve(); return; }
  let code = 0;
  if (first === "--version" || first === "-v") console.log(pkg.version);
  else if (first === "list") await list();
  else if (first === "studio" || first === "window") code = await openWindow(args.slice(1));
  else if (first === "extend") code = await extendWith(args.slice(1));
  else if (first === "upgrade") code = await (await import("./upgrade.ts")).upgrade();
  else {
    const root = first.startsWith("-") ? null : await around(process.cwd());
    if (root) code = await hand(root);
    else if (/^(-h|--help|help)$/.test(first)) console.log(HELP);
    else { console.error(`"${first}" is a command of a Loopar, and this folder isn't inside one.\n\n${HELP}`); code = 2; }
  }
  process.exit(code);
}
await main();
