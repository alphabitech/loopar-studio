#!/usr/bin/env bun
/**
 * `loopar`: the Loopars of this machine. It installs them, looks after them
 * and brings them up to date, each with the version of Bun it is made for.
 * Alone, it is a screen with all of them (src/screen.ts).
 *
 * It is one for all, so it isn't part of any: it lives in ~/.loopar
 * (install.sh puts it there), uses nothing but Bun, and knows a Loopar by its
 * files, its supervisor and its own commands (bin/cli), of whatever version it is.
 */
import fs from "node:fs";
import path from "node:path";
import { bunOf, clean } from "./src/bun.ts";
import { forgetInstance, No, noteInstance, readInstances, rootOf, short } from "./src/home.ts";
import { about, bootService, cli, hand, power, siteUrl } from "./src/loopar.ts";
import { terminal } from "./src/face.ts";
import { clashes } from "./src/machine.ts";
import { broken, found, lookAll, nameIn, STATES } from "./src/look.ts";
import { install } from "./src/install.ts";
import { studio, upgrade, version } from "./src/own.ts";
import { repair } from "./src/repair.ts";
import { paint, step } from "./src/say.ts";
import { update } from "./src/update.ts";
import { openUrl } from "./ui/open-url.ts";

const HELP = `loopar                                       the Loopars of this machine, in a screen

One of them, by its name or from inside its folder:
  start | stop | restart [name | all]
  open [name]                                its site, in the browser
  logs [name]                                what its server says, as it says it
  repair [name] [--yes]                      why it doesn't work, and putting it right
  update [name] [--yes]                      bring its code up to date; if it fails, it goes back
  boot [name] [--off]                        have it start with the machine, or not any more
  console [name]                             its own terminal: sites, backups, tests…

This machine:
  install [folder] [--port N] [--no-start]   a new Loopar, with the Bun it needs
  list [--json]                              the Loopars there are, and how they are
  add [folder] | forget [name]               write down one that is here already | stop listing it
  clean                                      delete the versions of Bun that nobody uses
  upgrade                                    this command itself, up to date

Loopar Studio (experimental), to make and change apps:
  studio [name]                              an editor, the site and an AI assistant, in a window
  studio model | extend | upgrade            its model and its key | its extensions | up to date

Inside the folder of a Loopar, besides:
  bun <…>                                    its own Bun:  loopar bun run check
  <any other>                                a command of that Loopar (below)
`;

/** What follows a command: its words, and its --options. */
function given(args: string[], options: Record<string, "yes" | "value">) {
  const words: string[] = [], said: Record<string, string> = {};
  for (let i = 0; i < args.length; i++) {
    const [, name = "", value] = /^--([\w-]+)(?:=(.*))?$/.exec(args[i]!) ?? [];
    if (!name) { words.push(args[i]!); continue; }
    if (!options[name]) throw new No(`--${name} isn't known here. See:  loopar help`);
    said[name] = options[name] === "yes" ? "yes" : value ?? args[++i] ?? "";
  }
  return { words, said };
}

const NONE = "There is no Loopar written down here.\n\nA new one:            loopar install my-project\nOne that is here:     loopar add <folder>";
const nameOf = (root: string) => nameIn(readInstances().map((i) => i.path), root);

/** The Loopar that is meant: the one of that name or folder, the one this folder is in or, without that, the only one there is. */
function which(word = ""): string {
  const all = readInstances().map((i) => i.path), root = word ? found(word) : rootOf(".") ?? (all.length === 1 ? found(nameIn(all, all[0]!)) : null);
  if (root) return root;
  if (!all.length) throw new No(NONE);
  throw new No(`${word ? `There is no Loopar called ${word}.` : "Say which one, or go into its folder."} There are: ${all.map((p) => nameIn(all, p)).join(", ")}`);
}

async function list(json: boolean) {
  const all = await lookAll();
  if (json) return console.log(JSON.stringify(all.map((l) => (l.state === "gone" ? { name: l.name, path: l.path, state: l.state } : { name: l.name, path: l.path, state: l.state, version: l.version, bun: l.bun, port: l.port, mode: l.production ? "production" : "development", boot: l.boot, url: siteUrl(l.path) })), null, 2));
  if (!all.length) return console.log(NONE);
  const rows = all.map((l) => { const [color, mark, words] = STATES[l.state]; return [l.name, paint(color, `${mark} ${words}`), l.version, l.bun ?? "", l.port ? String(l.port) : "", l.production ? "production" : "", short(l.path)]; });
  const plain = (s: string) => Bun.stripANSI(s).length, head = ["Name", "", "Loopar", "Bun", "Port", "", "Folder"];
  const wide = head.map((h, i) => Math.max(h.length, ...rows.map((r) => plain(r[i]!))));
  const row = (r: string[]) => r.map((c, i) => c + " ".repeat(wide[i]! - plain(c))).filter((_, i) => wide[i]).join("  ").trimEnd();
  console.log([paint("gray", row(head)), ...rows.map(row)].join("\n"));
  const wrong = all.filter((l) => broken(l.state));
  if (wrong.length) console.log(`\nWhy, and putting it right:  loopar repair ${wrong[0]!.name}`);
  for (const c of clashes(all)) console.log(`\n${paint(c.now ? "yellow" : "gray", `${c.now ? "! " : ""}${c.text}`)}`);
}

const DOING = { start: "Starting", stop: "Stopping", restart: "Restarting" };

/** Start, stop or restart some. Its exit code. */
async function turn(what: keyof typeof DOING, words: string[]) {
  const all = words[0] === "all" ? (await lookAll()).filter((l) => l.state !== "gone" && (what === "start" ? l.state !== "on" : l.state === "on" || (what === "stop" && broken(l.state)))).map((l) => l.path) : words.length ? words.map(which) : [which()];
  if (!all.length) { console.log(what === "start" ? "All of them are on." : "None of them is on."); return 0; }
  let code = 0;
  for (const root of all) {
    const name = nameOf(root);
    try { await step(`${DOING[what]} ${name}${what === "stop" || !siteUrl(root) ? "" : `, ${siteUrl(root)}`}`, async (note) => power(root, await bunOf(root, note), what, note)); }
    catch (e: any) { code = 1; console.error(`\n${paint("red", e.message)}\n\nWhy, and putting it right:  loopar repair ${name}\n`); }
  }
  return code;
}

const say = (what: string) => console.error(paint("gray", `${what}…`));

async function main([name = "", ...args]: string[]): Promise<number> {
  const here = rootOf(".");
  switch (name) {
    case "--version": case "-v": console.log(version()); return 0;
    case "": {
      if (!process.stdout.isTTY || !process.stdin.isTTY) { await list(false); return 0; }
      if (here) noteInstance(here);
      return (await import("./src/screen.ts")).screen(here);
    }
    case "install": { const { words, said } = given(args, { port: "value", "no-start": "yes" }); await install(words[0], { port: said.port, start: !said["no-start"] }); return 0; }
    case "list": await list(args.includes("--json")); return 0;
    case "add": {
      const root = rootOf(args[0] ?? ".");
      if (!root) throw new No(`There is no Loopar in ${args[0] ?? "this folder"}.`);
      noteInstance(root); console.log(`✓ ${short(root)}`); return 0;
    }
    case "forget": {
      // Also one whose folder is gone.
      const dir = readInstances().map((i) => i.path).find((p) => p === path.resolve(args[0] ?? ".") || nameOf(p) === args[0]) ?? which(args[0]);
      if (!forgetInstance(dir)) throw new No(`${short(dir)} wasn't in the list.`);
      console.log(`✓ ${short(dir)} isn't listed any more. Its files are where they were.`);
      return 0;
    }
    case "clean": { const gone = clean(); console.log(gone.length ? `✓ Deleted: Bun ${gone.join(", ")}` : "Every version of Bun here is used."); return 0; }
    case "upgrade": await upgrade(); return 0;
    case "studio": { const root = args[0] && !args[0].startsWith("-") && !fs.existsSync(args[0]) ? found(args[0]) : null; return studio(root ? [root, ...args.slice(1)] : args); }
    case "restart": if (args[0]?.startsWith("--") && here) break; // its own, with its options
    // falls through
    case "start": return turn(name, args);
    case "stop": if (args[0] && args[0] !== "all" && here && !found(args[0])) break; return turn(name, args); // a process of its own, or --all of it
    case "logs": { if (args[0] && here && !found(args[0])) break; const root = which(args[0]); return cli(root, await bunOf(root, say), ["logs"]); }
    case "open": {
      const url = siteUrl(which(args[0]));
      if (!url) throw new No("It has no site yet.");
      console.log(await openUrl(url) ? `Opening ${url}` : url);
      return 0;
    }
    case "repair": {
      const { words, said } = given(args, { yes: "yes" }), root = which(words[0]), { version, production } = about(root);
      console.log(`\n${paint("bold", nameOf(root))}  ${paint("gray", `${short(root)}, Loopar ${version}, ${production ? "in production" : "in development"}`)}\n`);
      return repair(root, nameOf(root), terminal(), { yes: !!said.yes });
    }
    case "update": { const { words, said } = given(args, { yes: "yes" }); await update(which(words[0]), { yes: !!said.yes }); return 0; }
    case "boot": {
      const { words, said } = given(args, { off: "yes" }), root = which(words[0]);
      if (!said.off && bootService(root)) { console.log(`${nameOf(root)} starts with the machine already.`); return 0; }
      return cli(root, await bunOf(root, say), ["supervisor", said.off ? "uninstall" : "install"]);
    }
    case "console": { const root = which(args[0]); return cli(root, await bunOf(root, say), ["start"]); }
    case "help": case "--help": case "-h": {
      console.log(HELP);
      if (!here) return 0;
      console.log(paint("gray", `─── the Loopar of ${short(here)}\n`));
      return cli(here, await bunOf(here, say), ["help"]);
    }
  }
  if (!here) throw new No(`"${name}" isn't of the machine. If it is of a Loopar, go into its folder (loopar list tells where they are). See:  loopar help`);
  const bun = await bunOf(here, say);
  return name === "bun" ? hand(bun, args, { cwd: process.cwd() }) : cli(here, bun, [name, ...args]);
}

try { process.exitCode = await main(process.argv.slice(2)); }
catch (e: any) { console.error(e instanceof No || !process.env.LOOPAR_DEBUG ? `\n${e.message}` : e); process.exitCode = 1; }
