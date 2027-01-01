#!/usr/bin/env bun
/**
 * Loopar Studio: a window to make and change the apps of every Loopar of this
 * machine, with an AI model of yours; and the assistant that `loopar repair`
 * calls when one falls. It is a plugin of the command `loopar` (../manager),
 * that runs it. It loads no code of the Loopars it works on, each of another
 * version, but asks them (loopar/contract.ts).
 *
 *   engine/       the work, each piece in its own process: apps, new apps, repairs
 *   window/       the window: a server of this machine and its page
 *   repair.ts     the assistant of `loopar repair`, and setting its model
 *   loopar/       what is agreed with every Loopar
 */
import path from "node:path";
import pkg from "../package.json" with { type: "json" };

const [first = "", ...args] = process.argv.slice(2);

const HELP = `Loopar Studio ${pkg.version} (experimental)

  loopar studio [name | folder]      open its window: the conversation, the code and the site
  loopar studio model                its model, its key and the most it may spend in a month
  loopar studio extend [what]        its extensions; what: owner/repo, or a folder, to add one or
                                     bring it up to date (--remove <name>)
  loopar studio apart [folder]       see if this machine can try a proposal in a closed copy
  loopar studio upgrade              bring it up to date

When a Loopar doesn't work:  loopar repair [name]`;

async function openWindow([first, second]: string[]) {
  // `--url`: only its address, for the app of the Mac (app/main.m), that shows it.
  const only = first === "--url", given = only ? second : first;
  const [{ address, show }, { openApp }, { noteInstance }, { rootOf }] = await Promise.all([import("./window/open.ts"), import("./window/app.ts"), import("./loopar/instances.ts"), import("../manager/src/home.ts")]);
  const at = only && !given ? null : rootOf(given || process.cwd());
  if (at) noteInstance(at);
  if (only) { console.log(await address(at ?? "")); return 0; }
  if (openApp(at ?? "")) { console.log("Loopar Studio is open."); return 0; }
  const url = await address(at ?? "");
  if (await show(url)) console.log("Loopar Studio is open in its window.");
  else console.log(`There is no browser here. Within a minute, open this address on this machine:\n\n  ${url}`);
  return 0;
}

async function extendWith([what, name]: string[]) {
  const { extend, extensions, remove } = await import("./engine/extensions.ts");
  const line = (e: ReturnType<typeof extend>) => `${e.name}  ${e.description}${e.framework ? "\n  opens working on Loopar itself" : ""}${e.commands.length ? `\n  commands: ${e.commands.map((c) => c.name).join(" ")}` : ""}${e.linked ? "\n  from a folder of yours" : ""}`;
  if (what === "--remove") { remove(name || ""); console.log(`✓ ${name} is out.`); return 0; }
  if (what) { console.log(`✓ ${line(extend(what))}`); return 0; }
  const all = extensions();
  console.log(all.length ? all.map(line).join("\n\n") : "There is none. loopar studio extend <owner/repo | folder> adds one: texts that Studio is given (knowledge, commands), never code that is run.");
  return 0;
}

/** Each thing that has to be closed, tried here, and what the tests of a Loopar need. */
async function seeApart([given]: string[]) {
  const [{ apart, noApart, proved }, { call }, { rootOf }] = await Promise.all([import("./engine/apart.ts"), import("./engine/loopar.ts"), import("../manager/src/home.ts")]);
  const root = rootOf(given || process.cwd());
  if (!root) throw new Error("There is no Loopar here: say its folder.");
  const no = noApart(root);
  if (no) { console.log(`✗ ${no}`); return 1; }
  const from = Date.now(), it = await apart(root, [], undefined, true);
  try {
    const all = await proved(root, it);
    console.log(`A copy of ${root}, closed, in ${Date.now() - from} ms\n`);
    for (const p of all) console.log(`${p.ok ? "✓" : "✗"} ${p.ok ? p.fine : p.what}${p.ok ? "" : `: ${p.said}`}`);
    if (all.some((p) => !p.ok)) { console.log(`\nProposals aren't tried in this machine: it isn't closed as it should. All of it is in ${path.join(root, ".loopar/studio/apart.json")}`); return 1; }
    const at = Date.now(), types = await call(it.dir, "check", { app: "loopar", what: "types" }, { within: it.within, timeoutMs: 4 * 60_000 });
    console.log(`${types?.output && !types.problems.length ? `✗ its types can't be checked in it: ${types.output}` : `✓ its types are checked in it, in ${((Date.now() - at) / 1000).toFixed(1)} s`}`);
    return 0;
  } finally { it.done(); }
}

async function main(): Promise<number> {
  switch (first) {
    case "open": return openWindow(args);
    case "extend": return extendWith(args);
    case "apart": return seeApart(args);
    // Those two are seen in the manager.
    // `--json`: how it is, for the screen of the manager; `--set`: what its box says, by where the key isn't seen.
    case "model": if (args[0] === "--json" || args[0] === "--set") {
      const { modelInfo, setModel } = await import("./engine/model.ts");
      console.log(JSON.stringify(args[0] === "--set" ? setModel(JSON.parse(await Bun.stdin.text())) : modelInfo()));
      return 0;
    } else { const { listen, setModel } = await import("./repair.ts"); return (await setModel(listen())) ? 0 : 1; }
    case "repair": { const { listen, repair } = await import("./repair.ts"); return repair(listen(), path.resolve(args[0]!), args[1]!, args[2]); }
    case "--version": console.log(pkg.version); return 0;
    default: console.log(HELP); return first && !/^(-h|--help|help)$/.test(first) ? 2 : 0;
  }
}

// Its own processes: they end by themselves.
if (first === "__work") await (await import("./engine/run.ts")).main(args[0]!, args[1]!);
else if (first === "__window") (await import("./window/server.ts")).serve();
else {
  try { process.exit(await main()); } catch (e: any) { console.error(e.message); process.exit(1); }
}
