/** What it says, as it was written: a name of code looks like one, and a file with its line is opened from there. */
import { Fragment } from "react";

const FILE = /^((?:[\w.@-]+\/)*[\w.@-]+\.(?:tsx?|jsx?|css|json|md))(?::(\d+)(?:-\d+)?)?$/;
const PIECES = /(`[^`\n]+`|\*\*[^*\n]+\*\*|(?:[\w.@-]+\/)*[\w.@-]+\.(?:tsx?|jsx?|css|json):\d+)/;

/** The file a name is: a path from the root, or the only one of those it knows that ends like it. */
export function fileOf(text: string, files: string[]) {
  const [, name, line] = FILE.exec(text.trim()) ?? [];
  if (!name) return null;
  const found = /^(apps|packages|bin|test)\//.test(name) ? [name] : files.filter((f) => f === name || f.endsWith(`/${name}`));
  return found.length === 1 ? { file: found[0]!, line: Number(line) || 0 } : null;
}

type Said = { text: string; files: string[]; onOpen: (file: string, line: number) => void };
export const Words = (it: Said) => <p className="words"><Line {...it} /></p>;
/** The same, inside something else. */
export function Line({ text, files, onOpen }: Said) {
  return <>{text.split(PIECES).map((piece, i) => {
    if (!(i % 2)) return <Fragment key={i}>{piece}</Fragment>;
    if (piece.startsWith("**")) return <b key={i}>{piece.slice(2, -2)}</b>;
    const inside = piece.replace(/^`|`$/g, ""), at = fileOf(inside, files);
    return at ? <button key={i} className="place" title={`${at.file}${at.line ? `:${at.line}` : ""}`} onClick={() => onOpen(at.file, at.line)}>{inside}</button> : <code key={i}>{inside}</code>;
  })}</>;
}
