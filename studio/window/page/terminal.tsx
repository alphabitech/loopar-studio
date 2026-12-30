/** One terminal, drawn: what its shell says, and what is typed (../terminals.ts). */
import { useEffect, useRef } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal as Xterm, type ITheme } from "@xterm/xterm";

const dark = matchMedia("(prefers-color-scheme: dark)");
const theme = (): ITheme => {
  const css = getComputedStyle(document.documentElement), of = (n: string) => css.getPropertyValue(`--${n}-${dark.matches ? "dark" : "light"}`).trim();
  return { background: of("sheet"), foreground: of("ink"), cursor: of("ink"), cursorAccent: of("sheet"), selectionBackground: dark.matches ? "#cf6bff44" : "#a41be633",
    red: of("bad"), green: of("good"), yellow: of("warn"), magenta: of("mark"), brightBlack: of("faint"),
    ...(dark.matches ? { black: "#201e2b", blue: "#7ea6ff", cyan: "#58c4dc", white: "#d8d5e4" } : { black: "#16161f", blue: "#2f5fc4", cyan: "#0b7d94", white: "#e4e1ee", brightWhite: "#ffffff" }) };
};

export function Terminal({ id, shown, onEnd, onSelect }: { id: string; shown: boolean; onEnd: (code: number | null) => void; onSelect: (text: string) => void }) {
  const box = useRef<HTMLDivElement>(null), its = useRef<{ x: Xterm; fit: () => void } | null>(null), on = useRef({ onEnd, onSelect });
  on.current = { onEnd, onSelect };
  useEffect(() => {
    const x = new Xterm({ fontFamily: "ui-monospace, Menlo, Consolas, 'DejaVu Sans Mono', monospace", fontSize: 12.5, lineHeight: 1.15, cursorBlink: true, scrollback: 5000, macOptionIsMeta: false, theme: theme(), minimumContrastRatio: 3 });
    // A program that has the mouse does by itself what is done with a press.
    x.options.linkHandler = { activate: (_e, to) => { if (/^https?:/.test(to) && x.modes.mouseTrackingMode === "none") window.open(to, "_blank", "noopener"); } };
    const fits = new FitAddon(), ws = new WebSocket(`ws://${location.host}/api/terminal?id=${id}`), bytes = new TextEncoder();
    let over = false;
    ws.binaryType = "arraybuffer";
    x.loadAddon(fits);
    x.open(box.current!);
    // Hidden, it has no size: it keeps the one it had.
    const fit = () => { if (box.current?.offsetHeight) fits.fit(); };
    const size = () => { if (ws.readyState === 1) ws.send(JSON.stringify({ size: [x.cols, x.rows] })); };
    ws.onopen = () => { fit(); size(); };
    ws.onmessage = (e) => { if (typeof e.data === "string") { over = true; const code: number | null = JSON.parse(e.data).ended ?? null; x.write(`\r\n\x1b[2mIt ended${code ? `, with ${code}` : ""}.\x1b[0m\r\n`); on.current.onEnd(code); } else x.write(new Uint8Array(e.data)); };
    ws.onclose = () => { if (!over) x.write("\r\n\x1b[2mIt isn't connected any more.\x1b[0m\r\n"); };
    x.onData((d) => { if (ws.readyState === 1) ws.send(bytes.encode(d)); });
    x.onBinary((d) => { if (ws.readyState === 1) ws.send(Uint8Array.from(d, (c) => c.charCodeAt(0))); });
    x.onResize(size);
    x.onSelectionChange(() => on.current.onSelect(x.getSelection()));
    x.attachCustomKeyEventHandler((e) => {
      // Where Ctrl+C is to stop what runs, copying is with Shift.
      if (e.type === "keydown" && e.ctrlKey && e.shiftKey && e.code === "KeyC" && x.hasSelection()) { e.preventDefault(); void navigator.clipboard.writeText(x.getSelection()); return false; }
      return !(e.ctrlKey && e.code === "Backquote");
    });
    const paint = () => { x.options.theme = theme(); }, watch = new ResizeObserver(fit);
    dark.addEventListener("change", paint);
    watch.observe(box.current!);
    its.current = { x, fit };
    return () => { over = true; dark.removeEventListener("change", paint); watch.disconnect(); ws.close(); x.dispose(); its.current = null; };
  }, [id]);
  useEffect(() => { if (shown) { its.current?.fit(); its.current?.x.focus(); } }, [shown]);
  return <div className="term" hidden={!shown} ref={box} />;
}
