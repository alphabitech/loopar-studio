/** A box with several things to fill in, all of them in sight. */
import { cells, field, type Box } from "./buttons.ts";
import { cut, padCells, wrap } from "./draw.ts";
import { A, PRIMARY_BG } from "./term.ts";

export interface Field {
  id: string;
  label: string;
  value: string;
  /** One of these, instead of being written. */
  options?: { id: string; label: string; more: string }[];
  secret?: boolean;
  hint?: string;
}
export interface Form { title: string; fields: Field[]; /** The field the keys are for. */ at: number; note: string; error: string; busy: boolean }

export function formBox(f: Form, width: number, height: number): Box {
  const inner = Math.min(width - 2, 78) - 4, wide = Math.max(...f.fields.filter((x) => !x.options).map((x) => x.label.length)) + 2, beside = inner - wide >= 24;
  const lines: { text: string; action?: string; at?: number }[] = [];
  f.fields.forEach((x, i) => {
    const on = i === f.at, name = `${on ? A.bold : A.dim}${cut(x.label, inner)}${A.reset}`;
    if (x.options) {
      lines.push({ text: name });
      for (const o of x.options) {
        const is = o.id === x.value, more = cut(o.more, Math.max(0, inner - cells(o.label) - 6)), text = padCells(` ${is ? "●" : "○"} ${cut(o.label, inner - 5)}${more ? `${" ".repeat(Math.max(2, inner - cells(o.label) - cells(more) - 4))}${more}` : ""}`, inner);
        lines.push({ text: is && on ? `\x1b[${PRIMARY_BG};97m${text}${A.reset}` : is ? `${A.bold}${text}${A.reset}` : `${A.dim}${text}${A.reset}`, action: `field-${i}-${o.id}`, ...(is ? { at: i } : {}) });
      }
      lines.push({ text: "" });
    } else {
      const box = field(x.value, beside ? inner - wide : inner, x.hint, x.secret, on);
      if (!beside) lines.push({ text: name, action: `field-${i}` });
      lines.push({ text: beside ? padCells(name, wide) + box : box, action: `field-${i}`, at: i });
    }
  });
  // In a short terminal, what is around the one that is being filled in.
  const foot = [...(f.error ? wrap(f.error, inner).map((l) => `${A.red}${l}${A.reset}`) : wrap(f.note, inner).map((l) => `${A.dim}${l}${A.reset}`))].slice(0, Math.max(f.error ? 1 : 0, height - 16));
  const room = Math.max(1, height - 8 - foot.length), here = Math.max(0, lines.findIndex((l) => l.at === f.at)), from = Math.max(0, Math.min(here - Math.floor(room / 2), lines.length - room));
  return { title: f.title, border: A.primary, lines: [...lines.slice(from, from + room), { text: "" }, ...foot.map((text) => ({ text }))], buttons: [{ label: f.busy ? "Saving…" : "✓ Save", color: "green", action: "yes", off: f.busy }, { label: "Cancel", color: "gray", action: "no" }], hint: inner >= 48 ? "Tab next · ↑↓ change · Enter save · Esc cancel" : "Tab · Enter save · Esc cancel" };
}
