/** What is told of a repair, in lines of a terminal. The same for the screen and for a terminal. */
import type { Item } from "../src/face.ts";
import { fmtDur, wrap } from "./draw.ts";
import { A, clipLine, onlyColors } from "./term.ts";

const MARK = { ok: `${A.green}✓`, fail: `${A.red}✗`, warn: `${A.yellow}!`, run: `${A.cyan}·` };
const indent = (text: string, by: string, width: number) => text.split("\n").flatMap((l) => wrap(onlyColors(l), Math.max(10, width - by.length)).map((x) => by + x));

export function linesOf(item: Item, width: number): string[] {
  switch (item.kind) {
    case "check": {
      const mark = item.ok === null ? `${A.gray}·` : item.ok ? MARK.ok : MARK.fail;
      return [...indent(item.text, "", width - 2).map((l, i) => `${i ? " " : mark}${A.reset} ${l}`), ...(item.more ? indent(item.more, "    ", width).map((l) => `${A.gray}${l}${A.reset}`) : [])];
    }
    case "step": {
      const note = item.state === "run" && item.at && Date.now() - item.at > 1500 ? `${fmtDur(Date.now() - item.at)}${item.note ? `  ${item.note}` : ""}` : item.note ?? "";
      return [clipLine(`${MARK[item.state]}${A.reset} ${item.text}${note ? `  ${A.gray}${onlyColors(note)}${A.reset}` : ""}`, width)];
    }
    case "diff": return ["", clipLine(`${A.bold}${item.file}${A.reset}  ${A.green}+${item.added}${A.reset} ${A.red}-${item.removed}${A.reset}${item.created ? `  ${A.gray}new${A.reset}` : ""}`, width),
      ...item.lines.map((l) => clipLine(l.t === "+" ? `${A.green}+ ${onlyColors(l.s)}${A.reset}` : l.t === "-" ? `${A.red}- ${onlyColors(l.s)}${A.reset}` : `${A.gray}${l.t} ${onlyColors(l.s)}${A.reset}`, width))];
    case "text": switch (item.as) {
      case "what": return ["", ...indent(item.text, "", width).map((l) => `${A.bold}${l}${A.reset}`)];
      case "error": return ["", ...indent(item.text, "  ", width).map((l) => `${A.red}${l}${A.reset}`)];
      case "good": return ["", ...indent(item.text, "", width - 2).map((l, i) => `${i ? " " : MARK.ok}${A.reset} ${l}`)];
      case "mine": return ["", ...indent(item.text, "", width - 2).map((l) => `${A.primary}›${A.reset} ${l}`)];
      case "dim": return indent(item.text, "", width).map((l) => `${A.gray}${l}${A.reset}`);
      // The names of the code, that come between ` `.
      default: return ["", ...indent(item.text, "", width).map((l) => l.replace(/`([^`]+)`/g, `${A.cyan}$1${A.reset}`))];
    }
  }
}

/** All of it. Once it is known what happens, what was fine is told in a line. */
export function talkLines(items: Item[], width: number): { lines: string[]; at: number[] } {
  const known = items.some((i) => i.kind === "text" && i.as === "what"), fine = known ? items.filter((i) => i.kind === "check" && i.ok).map((i) => (i as { name: string }).name) : [];
  const lines: string[] = [], at: number[] = [];
  let told = false, before: Item | null = null;
  for (const i of items) {
    // The work goes together, apart from what is said.
    if (i.kind === "step" && before && !["step", "check"].includes(before.kind)) lines.push("");
    before = i;
    at.push(lines.length);
    if (known && i.kind === "check" && i.ok) { if (!told) lines.push(...linesOf({ kind: "check", name: "", ok: true, text: `Fine: ${fine.join(", ")}` }, width)); told = true; continue; }
    lines.push(...linesOf(i, width));
  }
  return { lines: lines[0] === "" ? lines.slice(1) : lines, at: lines[0] === "" ? at.map((n) => Math.max(0, n - 1)) : at };
}

/** One more thing told: a step that runs gives way. */
export const add = (items: Item[], item: Item) => { const last = items.at(-1); if (last?.kind === "step" && last.state === "run") items.pop(); items.push(item); };
