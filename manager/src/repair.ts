/**
 * `loopar repair`: why a Loopar doesn't work, and putting it right. First
 * what can be told without an AI (diagnose.ts); if that isn't enough, the
 * assistant of Loopar Studio reads the code. Nothing is done without a yes.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { diagnose, inWords } from "./diagnose.ts";
import { doing, plugin, saysYes, type Face } from "./face.ts";
import { siteUrl } from "./loopar.ts";
import { look } from "./look.ts";
import { studioHere, withStudio } from "./own.ts";

/** 0 when nothing is left to put right. */
export async function repair(root: string, name: string, face: Face, { yes = false } = {}): Promise<number> {
  const say = (text: string, as: "what" | "error" | "good" | "dim" = "dim") => face.tell({ kind: "text", text, as });
  const d = await diagnose(root, (c) => face.tell({ kind: "check", ...c }));
  say(d.what, "what");
  if (d.words && !d.checks.some((c) => c.more?.includes(d.words))) say(d.words, "error");
  const works = () => { say(`${name} works again${siteUrl(root) ? `: ${siteUrl(root)}` : "."}`, "good"); return 0; };

  let said = "";
  if (d.remedy) {
    if (!yes && face.alone) { say(`\n${d.remedy.label} with:  loopar repair ${name} --yes`); return 1; }
    if (yes || await saysYes(face, `${d.remedy.label}?`)) {
      try { await doing(face, d.remedy.label, d.remedy.run); return works(); }
      catch (e: any) { say("It still doesn't work.", "what"); say(e.message, "error"); d.code = true; d.words = e.message; }
    } else if (!d.code) return 1;
  } else if (!d.code) {
    if (d.seen.state !== "on") return d.seen.state === "starting" ? 0 : 1;
    if (face.alone) return 0;
    // What fails may be something that only who uses it sees.
    const a = await face.ask({ text: "Does something fail anyway?", write: "Tell what, or Enter to leave it", options: [{ key: "n", label: "No, leave it" }] });
    if (!("said" in a)) return 0;
    said = a.said;
    face.tell({ kind: "text", text: said, as: "mine" });
  }

  // What is left is in its code.
  if (face.alone) { say(`\nWhat is left is in its code. In a terminal, the assistant reads it and proposes how to put it right:  loopar repair ${name}`); return 1; }
  if (studioHere() && !said && !await saysYes(face, "Have the assistant read its code? It uses your model.", [{ key: "y", label: "Yes, read it" }, { key: "n", label: "No" }])) return 1;
  if (!await withStudio(face, "What is left is in its code. Loopar Studio brings an assistant that reads it, tells what happens and proposes how to put it right.")) return 1;
  if (face.model && !await face.model()) { say("Without a model there is no assistant. Nothing was changed."); return 1; }
  const report = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "loopar-")), "report");
  fs.writeFileSync(report, `${said ? `The user says that this fails: ${said}\n\n` : ""}${inWords(d)}`, { mode: 0o600 });
  try { await plugin(face, ["repair", root, report, ...(d.app ? [d.app] : [])]); }
  finally { fs.rmSync(path.dirname(report), { recursive: true, force: true }); }
  if ((await look(root)).state === "on") return said ? 0 : works();
  say(`\n${name} is still down.`);
  return 1;
}
