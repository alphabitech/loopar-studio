/** What is seen in the terminal while something is done. */
import { styleText } from "node:util";

/** For another program (the screen, Loopar Studio), each thing that happens is a line of JSON: {step}, {note}, {ended}, {warning}, {said}, {url}, {news}. */
export const TOLD = process.env.LOOPAR_STEPS === "1";
const live = !TOLD && !!process.stdout.isTTY;
export const paint = (style: Parameters<typeof styleText>[0], text: string) => styleText(style, text, { stream: process.stdout });
export const tell = (what: Record<string, string>) => { if (TOLD) console.log(JSON.stringify(what)); };
export const say = (text: string) => { if (TOLD) tell({ said: text.replace(/\x1b\[[0-9;]*m/g, "").trim() }); else console.log(text); };

/** It goes on, but it has to be known. */
export const warn = (text: string) => { if (TOLD) tell({ warning: text }); else console.log(paint("yellow", `! ${text}`)); };

/** A step: its name, the last line of what it runs beside it and, at the end, how it went. */
export async function step<T>(name: string, work: (note: (line: string) => void) => Promise<T> | T): Promise<T> {
  const line = (mark: string, note = "") => {
    const room = Math.max(0, (process.stdout.columns || 80) - name.length - 6);
    process.stdout.write(`\r\x1b[2K${mark} ${name}${note && room > 8 ? `  ${paint("gray", note.slice(0, room))}` : ""}`);
  };
  if (live) line(paint("cyan", "·"));
  tell({ step: name });
  const end = (mark: string, ended: string) => { if (live) { line(mark); process.stdout.write("\n"); } else if (!TOLD) console.log(`${mark} ${name}`); tell({ ended }); };
  try { const v = await work((note) => { if (live) line(paint("cyan", "·"), note); tell({ note }); }); end(paint("green", "✓"), "ok"); return v; }
  catch (e) { end(paint("red", "✗"), "fail"); throw e; }
}

/** Yes, unless they say no. Without a terminal to ask in, what is said for that. */
export function agrees(question: string, without: boolean) {
  if (!live || !process.stdin.isTTY) return without;
  return !/^n/i.test(prompt(`${question} [Y/n]`)?.trim() ?? "");
}
