/** `loopar install [folder]`: a new Loopar on this machine, with its Bun, running. */
import fs from "node:fs";
import path from "node:path";
import { bunOf } from "./bun.ts";
import { isLoopar, loopars, No, noteInstance, readInstances, readJson, short } from "./home.ts";
import { about, answers, lastWords, portFree, run, runCli } from "./loopar.ts";
import { nameIn } from "./look.ts";
import { paint, say, step, tell, TOLD } from "./say.ts";

export const SOURCE = process.env.LOOPAR_SOURCE || "https://github.com/alphabitech/loopar-framework.git";

/** The first port nobody has: no Loopar of here, running or not, and nothing that runs now. In development each one uses the next too (Vite's). */
export function freePort() {
  const taken = new Set(loopars().flatMap((root) => { const { port } = about(root); return [port, port + 1]; }));
  const free = (p: number) => !taken.has(p) && portFree(p);
  for (let p = 3000; p < 3998; p++) if (free(p) && free(p + 1)) return p;
  throw new No("There is no free port between 3000 and 3999: say one with --port.");
}

function portGiven(text: string) {
  const port = Number(text);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new No("--port is a number from 1024 to 65535.");
  if (!portFree(port)) throw new No(`Something listens on port ${port} already.`);
  return port;
}

/**
 * The address of its first site. dev.localhost, if no other Loopar has it: a
 * browser keeps one session for each name, whatever the port, so signing in
 * to one would close the other.
 */
function firstDomain(dir: string, port: number) {
  const taken = new Set(loopars().flatMap((root) => fs.globSync("sites/*/config.json", { cwd: root }).map((f) => { const site = readJson(path.join(root, f)); return site.domain || `${path.basename(path.dirname(f))}.localhost`; })));
  const name = path.basename(dir).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "loopar";
  return ["dev", name, `${name}-${port}`].map((n) => `${n}.localhost`).find((d) => !taken.has(d)) ?? "dev.localhost";
}

export async function install(folder: string | undefined, { port: said, start = true }: { port?: string; start?: boolean }) {
  if (!Bun.which("git")) throw new No("git isn't installed, and it is what brings Loopar.");
  if (!folder && process.stdin.isTTY) folder = prompt("Folder for it:", "loopar")?.trim();
  if (!folder) throw new No("Say its folder:  loopar install my-project");
  const dir = path.resolve(folder.replace(/^~(?=$|\/)/, process.env.HOME ?? "~"));
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) throw new No(`${short(dir)} has something inside. Choose a new folder${isLoopar(dir) ? ", or write that Loopar down with:  loopar add " + short(dir) : ""}.`);
  const port = said ? portGiven(said) : freePort();
  // One Loopar answers the domains, on port 80; the others, each on its own port.
  const edge = !loopars().some((root) => about(root).edge);

  const domain = firstDomain(dir, port);

  fs.mkdirSync(path.dirname(dir), { recursive: true });
  let bun = "";
  // Nothing was in that folder: half of a Loopar would only be in the way of trying again.
  const undo = () => fs.rmSync(dir, { recursive: true, force: true });
  const stopped = () => { undo(); console.error("\nStopped. Nothing of it stays."); process.exit(130); };
  for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, stopped);
  try {
    await step("Bringing Loopar", (note) => run("git", ["clone", "--progress", SOURCE, dir], { cwd: path.dirname(dir), more: { GIT_TERMINAL_PROMPT: "0" }, onLine: note }));
    if (!isLoopar(dir)) throw new No(`What came from ${SOURCE} isn't a Loopar.`);
    bun = await step("Its Bun", (note) => bunOf(dir, note));
    // Its first site and its port are made here (bin/setup/ensure-site.ts).
    await step("What it uses", (note) => run(bun, ["install"], { cwd: dir, bun, more: { PORT: String(port) }, onLine: note }));
    const file = path.join(dir, "config/core.json");
    let now = {};
    try { now = JSON.parse(fs.readFileSync(file, "utf8")); } catch { /* not there yet */ }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify({ ...now, port, edge: { enabled: edge } }, null, 2)}\n`);
    const site = path.join(dir, "sites/dev/config.json"), has = readJson(site);
    if (has.domain === "dev.localhost" && domain !== has.domain) fs.writeFileSync(site, `${JSON.stringify({ ...has, domain }, null, 2)}\n`);
  } catch (e) { undo(); throw e; }
  finally { for (const s of ["SIGINT", "SIGTERM"] as const) process.off(s, stopped); }
  noteInstance(dir);
  const name = nameIn(readInstances().map((i) => i.path), fs.realpathSync(dir));
  if (!start) { say(`\nLoopar is in ${short(dir)}. Start it with:  loopar start ${name}`); return; }

  await step("Starting it", async (note) => {
    await runCli(dir, bun, ["serve"], note).catch((e) => { throw new Error(lastWords(dir) || e.message); });
    if (!await answers(dir)) throw new Error(`It is installed, but its server doesn't answer yet. See why:  loopar repair ${name}\n${lastWords(dir)}`);
  });
  const url = `http://${readJson(path.join(dir, "sites/dev/config.json")).domain ?? "dev.localhost"}${edge ? "" : `:${port}`}`;
  tell({ url });
  say(`\nLoopar is in ${short(dir)}. Open it to finish its setup, the database and your user:\n\n  ${paint("cyan", url)}${TOLD ? "" : `\n\nTo look after it, from anywhere:  ${paint("bold", "loopar")}`}`);
}
