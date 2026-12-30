/** What takes a while and is seen where it was asked for: the same commands, their steps told to a face. */
import { APART, bunOf } from "./bun.ts";
import { doing, saysYes, type Face } from "./face.ts";
import { runCli } from "./loopar.ts";
import { CODE, studioHere, withStudio } from "./own.ts";

/** Run `loopar …`, each thing it tells (say.ts) in its place. What it left to be asked, if something. */
async function steps(face: Face, args: string[], stops = false) {
  const p = Bun.spawn([process.execPath, ...APART, `${CODE}/loopar.ts`, ...args], { env: { ...process.env, LOOPAR_STEPS: "1" }, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const err = new Response(p.stderr).text(), text = new TextDecoder();
  if (stops) face.stops(() => p.kill("SIGINT"));
  let rest = "", step = "", at = 0, news = "";
  for await (const bytes of p.stdout) {
    const lines = (rest + text.decode(bytes, { stream: true })).split("\n");
    rest = lines.pop()!;
    for (const l of lines) {
      let it: Record<string, string>;
      try { it = JSON.parse(l); } catch { continue; }
      if (it.step) { step = it.step; at = Date.now(); face.tell({ kind: "step", text: step, state: "run", at }); }
      else if (it.note) face.tell({ kind: "step", text: step, note: it.note, state: "run", at });
      else if (it.ended) face.tell({ kind: "step", text: step, state: it.ended === "ok" ? "ok" : "fail" });
      else if (it.warning) face.tell({ kind: "step", text: it.warning, state: "warn" });
      else if (it.said) face.tell({ kind: "text", text: it.said.replace(/^✓ /, ""), as: it.said.startsWith("✓") ? "good" : "said" });
      else if (it.news) news = it.news;
    }
  }
  face.stops(null);
  const code = await p.exited, why = (await err).trim();
  if (code && why) face.tell({ kind: "text", text: why, as: "error" });
  return { code, news };
}

export async function update(root: string, face: Face) {
  const { news } = await steps(face, ["update", root]);
  if (news && await saysYes(face, news)) await steps(face, ["update", root, "--yes"]);
}

export const install = (dir: string, face: Face) => steps(face, ["install", dir], true);

/** Open Loopar Studio at that Loopar; the first time, it is brought. */
export async function studio(root: string, face: Face) {
  if (!studioHere() && !await withStudio(face, "Loopar Studio is a window to make and change your apps: an editor, your site and an AI assistant.")) return;
  const p = Bun.spawn([process.execPath, ...APART, `${CODE}/loopar.ts`, "studio", root], { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  face.tell({ kind: "text", text: ((code && err) || out).trim(), as: code ? "error" : "said" });
}

/**
 * What systemd is told needs sudo, and its command can't ask from here: the
 * password is given to sudo, that remembers this terminal for a while, and is
 * kept nowhere. In a Mac it isn't needed.
 */
async function allowed(face: Face): Promise<boolean> {
  if (process.platform === "darwin" || process.getuid?.() === 0 || !Bun.which("sudo")) return true;
  const sudo = async (args: string[], said = "") => Bun.spawn(["sudo", ...args], { stdin: new Blob([said]), stdout: "ignore", stderr: "ignore" }).exited;
  if (!await sudo(["-n", "true"])) return true;
  for (let text = "It is told to systemd, and that needs your password of this machine. It is only given to sudo."; ; text = "That isn't it, or this user can't use sudo.") {
    const a = await face.ask({ text, options: [{ key: "q", label: "Leave it" }], write: "Your password", secret: true });
    if (!("said" in a)) return false;
    if (!await sudo(["-S", "-p", "", "-v"], `${a.said}\n`)) return true;
  }
}

/** On with the machine, or not any more. */
export async function boot(root: string, name: string, on: boolean, face: Face) {
  if (!await allowed(face)) return face.tell({ kind: "text", text: "Nothing changed.", as: "said" });
  const bun = await bunOf(root);
  await doing(face, on ? "Having it start with the machine" : "Taking it off what starts with the machine", (note) => runCli(root, bun, ["supervisor", on ? "install" : "uninstall"], note));
  face.tell({ kind: "text", as: "good", text: on ? `${name} starts with the machine, and comes back if it falls.` : `${name} doesn't start with the machine any more. It goes on as it was.` });
}
