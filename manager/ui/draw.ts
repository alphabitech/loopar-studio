/** How things are written on the screen: sizes, times, and the lines of a log in color. Nothing here knows what is shown. */
import { A, displayWidth, LOG, stripAnsi } from "./term.ts";

export function fmtBytes(n: number | null | undefined) {
  if (n == null || !Number.isFinite(n)) return "";
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.max(0, Math.round(n / 1024 ** 2))} MB`;
}

/** How long, in its largest part: 45s, 12m, 3h, 5d. */
export function fmtDur(ms: number | null | undefined) {
  if (ms == null || !Number.isFinite(ms)) return "";
  const s = Math.max(0, Math.floor(ms / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86_400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86_400)}d`;
}

/** Up to `w` cells of a text without colors. */
export function cut(text: string, w: number) {
  if (displayWidth(text) <= w) return text;
  let out = "", n = 0;
  for (const ch of text) { n += displayWidth(ch); if (n > w - 1) break; out += ch; }
  return w > 0 ? `${out}…` : "";
}
export const padCells = (s: string, n: number) => s + " ".repeat(Math.max(0, n - displayWidth(stripAnsi(s))));

export function wrap(text: string, w: number) {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    let at = "";
    for (const word of line.split(/\s+/).filter(Boolean)) {
      if (at && displayWidth(at) + 1 + displayWidth(word) > w) { out.push(at); at = ""; }
      at = at ? `${at} ${word}` : cut(word, w);
    }
    out.push(at);
  }
  return out;
}

// The files only say which stream it was, and warnings go to stderr too: the color is by what the line is.
/** Of an app: where to look first. The ones of the framework and of what it uses, who was calling. */
const FRAME = /^(\[[^\]]+\])?\s+at\s/, YOURS = /\bapps\/(?!loopar\/)/;
const ERROR = /^(\[[^\]]+\] )?(\[5\d\d\]|\s*(?:[A-Z][A-Za-z]*Error|Error|error)\b\s*:|Uncaught\b|UnhandledPromiseRejection|FATAL\b|❌|✗)/;
const WARNING = /^(\[[^\]]+\] )?(\[[34]\d\d\]|\(node:\d+\)|Warning:|\[Cache\])|⚠/;

export function paintLog(text: string) {
  if (FRAME.test(text)) return YOURS.test(text) ? LOG.ownFrame : LOG.frame;
  if (ERROR.test(text)) return LOG.error;
  if (WARNING.test(text)) return LOG.noise;
  return /^\[supervisor\]/.test(text) ? A.gray : "";
}
