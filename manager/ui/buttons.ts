/**
 * The buttons and the boxes of a screen, as each Loopar's own terminal has
 * them (its packages/tui/src/ui.ts): going from one to the other has to be
 * going further in, not to another program. What changes there changes here.
 */
import { A, displayWidth, PRIMARY_BG, stripAnsi } from "./term.ts";
import { padCells, wrap } from "./draw.ts";

export interface Region { x1: number; x2: number; y1: number; y2: number; action: string }
export type Color = keyof typeof COLORS;
export interface Button { label: string; color: Color; action: string; off?: boolean }

/** The letter that does the same. */
export const key = (before: string, k: string, after = "") => `${before}\x1b[4m${k}\x1b[24m${after}`;

/** Each ground with the letter that is read on it. */
const COLORS = { green: "42;30", yellow: "43;30", white: "47;30", red: "41;97", blue: "44;97", magenta: "45;97", gray: "100;97", dark: "48;5;236;37", off: "48;5;236;90", primary: `${PRIMARY_BG};97` };
export const pill = (label: string, color: Color) => `\x1b[${COLORS[color]}m${label}${A.reset}`;
export const cells = (s: string) => displayWidth(stripAnsi(s));
/** Buttons are three rows tall, easy to press; one, in a short terminal. */
export const isTall = (height: number) => height >= 22;

/** Some buttons in a row, from (x, y); and where each can be pressed. They lose their sides to fit. */
export function buttonRow(buttons: Button[], { x, y, tall, max = Infinity, pressed = "", regions }: { x: number; y: number; tall: boolean; max?: number; pressed?: string; regions?: Region[] }) {
  const base = buttons.reduce((n, b) => n + cells(b.label), 0), need = (side: number, gap: number) => base + buttons.length * side * 2 + (buttons.length - 1) * gap;
  const [side, gap] = ([[2, 2], [1, 2], [1, 1], [0, 1]] as const).find(([s, g]) => need(s, g) <= max) ?? [0, 1];
  let at = x;
  const made = buttons.map((b) => {
    const label = `${" ".repeat(side)}${b.label}${" ".repeat(side)}`, w = cells(label);
    if (!b.off) regions?.push({ x1: at, x2: at + w - 1, y1: y, y2: y + (tall ? 2 : 0), action: b.action });
    at += w + gap;
    const paint = (t: string) => (pressed === b.action ? `${A.inv}${A.bold}${pill(t, b.color)}` : pill(t, b.off ? "off" : b.color));
    return { mid: paint(label), blank: paint(" ".repeat(w)) };
  });
  const sep = " ".repeat(gap), mid = made.map((m) => m.mid).join(sep), blank = made.map((m) => m.blank).join(sep);
  return { rows: tall ? [blank, mid, blank] : [mid], width: Math.max(0, at - gap - x) };
}

/** The head of a part, the same at every level: what it is on the left, what can be done on the right; under it, when it doesn't fit beside. */
export function head(left: string[], buttons: Button[], { x, y, width, tall, pressed, regions }: { x: number; y: number; width: number; tall: boolean; pressed: string; regions: Region[] }): string[] {
  const taken = Math.max(0, ...left.map(cells)), room = width - taken - 2, high = tall && left.length >= 3, dry = buttonRow(buttons, { x, y, tall: high, max: room });
  if (dry.width <= room) {
    const from = width - dry.width, { rows } = buttonRow(buttons, { x: x + from, y, tall: high, max: room, pressed, regions });
    return Array.from({ length: Math.max(left.length, rows.length) }, (_, i) => padCells(left[i] ?? "", from) + (rows[i] ?? ""));
  }
  const out = [...left], lines: Button[][] = [[]];
  for (const b of buttons) { const more = [...lines.at(-1)!, b]; if (lines.at(-1)!.length && buttonRow(more, { x, y, tall: false, max: width }).width > width) lines.push([b]); else lines[lines.length - 1] = more; }
  for (const l of lines) out.push(...buttonRow(l, { x, y: y + out.length, tall: false, max: width, pressed, regions }).rows);
  return out;
}

/** A bar where something is written; its end, when it is long. */
export function field(value: string, w: number, hint = "", secret = false, on = true) {
  const text = secret ? "•".repeat([...value].length) : value, room = Math.max(1, w - 4), shown = displayWidth(text) > room ? `…${[...text].slice(-(room - 1)).join("")}` : text;
  const rest = Math.max(0, w - 4 - displayWidth(shown)), said = value ? "" : [...hint].slice(0, Math.max(0, rest - 1)).join("");
  return `\x1b[48;5;236;97m ${A.primary}›\x1b[97m ${shown}${on ? "\x1b[7m \x1b[27m" : " "}${said ? `\x1b[90m ${said}` : ""}${" ".repeat(Math.max(0, rest - (said ? said.length + 1 : 0)))}${A.reset}`;
}

export interface Box { title: string; border: string; body?: string; keys?: [string, string][]; input?: string; /** Lines of its own, and what is pressed in each. */ lines?: { text: string; action?: string }[]; buttons: Button[]; hint: string }

/** A box over all, that is dimmed: only it can be pressed. */
export function over(rows: string[], box: Box, width: number, height: number, pressed: string, regions: Region[]) {
  regions.length = 0;
  const w = Math.min(width - 2, box.keys || box.lines ? 78 : 64), inner = w - 4, content = [""];
  if (box.body) for (const l of wrap(box.body, inner)) content.push(`${A.bold}${l}${A.reset}`);
  if (box.keys) {
    const two = inner >= 60, col = two ? Math.floor(inner / 2) : inner, half = two ? Math.ceil(box.keys.length / 2) : box.keys.length;
    const cell = (k?: [string, string]) => (k ? padCells(`${A.primary}${padCells(k[0], 7)}${A.reset} ${[...k[1]].slice(0, col - 9).join("")}`, col) : "");
    for (let i = 0; i < half; i++) content.push(cell(box.keys[i]) + (two ? cell(box.keys[half + i]) : ""));
  }
  const own = content.length;
  if (box.lines) content.push(...box.lines.map((l) => l.text));
  if (box.input !== undefined) content.push("", field(box.input, inner));
  content.push("");
  const tall = content.length + 7 <= height, at = content.length, dry = buttonRow(box.buttons, { x: 1, y: 1, tall, max: inner }), lead = Math.max(0, Math.floor((inner - dry.width) / 2));
  const x0 = Math.max(0, Math.floor((width - w) / 2)), y0 = Math.max(0, Math.floor((height - (content.length + dry.rows.length + 4)) / 2));
  box.lines?.forEach((l, i) => { if (l.action) regions.push({ x1: x0 + 3, x2: x0 + w - 2, y1: y0 + 2 + own + i, y2: y0 + 2 + own + i, action: l.action }); });
  if (box.buttons.length) content.push(...buttonRow(box.buttons, { x: x0 + 3 + lead, y: y0 + 2 + at, tall, max: inner, pressed, regions }).rows.map((r) => " ".repeat(lead) + r), "");
  content.push(`${" ".repeat(Math.max(0, Math.floor((inner - cells(box.hint)) / 2)))}${A.dim}${box.hint}${A.reset}`);
  const lines = [`${box.border}╭─ ${A.reset}${A.bold}${box.title}${A.reset}${box.border} ${"─".repeat(Math.max(0, w - 5 - displayWidth(box.title)))}╮${A.reset}`, ...content.map((c) => `${box.border}│${A.reset} ${padCells(c, inner)} ${box.border}│${A.reset}`), `${box.border}╰${"─".repeat(w - 2)}╯${A.reset}`];
  const slice = (text: string, from: number, to = Infinity) => { let out = "", n = 0; for (const ch of text) { const c = displayWidth(ch); if (n >= from && n + c <= to) out += ch; n += c; } return out; };
  for (let i = 0; i < height; i++) {
    const plain = stripAnsi(rows[i] ?? ""), b = lines[i - y0];
    rows[i] = b === undefined ? `${A.gray}${A.dim}${plain}${A.reset}` : `${A.gray}${A.dim}${padCells(slice(plain, 0, x0), x0)}${A.reset}${b}${A.gray}${A.dim}${slice(plain, x0 + w)}${A.reset}`;
  }
}
