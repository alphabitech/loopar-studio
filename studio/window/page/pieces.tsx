import { useEffect, useRef, type ReactNode } from "react";

/** A step of the work. Hollow: it was asked. Full: it waits for you. */
export function Diamond({ kind }: { kind: "asked" | "live" | "waits" | "done" | "bad" }) {
  return <svg className={`diamond ${kind}`} viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.500 14.500 8 8 14.500 1.500 8Z" /></svg>;
}

export function Logo() {
  return <svg className="logo" viewBox="0 0 32 24" aria-hidden="true"><path d="M20 1 31 12 20 23 9 12Z" className="full" /><path d="M12 3.500 20.500 12 12 20.500 3.500 12Z" className="hollow" /></svg>;
}

const ICONS = {
  shut: "M5.500 2.500h8v8M2.500 5.500h8v8h-8zM5 8l3 3M8 8l-3 3", left: "M2.500 3h11v10h-11zM6 3v10", right: "M2.500 3h11v10h-11zM10 3v10", wrap: "M2.500 4h11M2.500 8h9a2 2 0 0 1 0 4H8M9.500 10.500 8 12l1.500 1.500M2.500 12h3", trash: "M3 4.500h10M6.500 4.500V3h3v1.500M4.500 4.500l.5 8.500h6l.5-8.500", play: "M5 3.500v9l7-4.500z", stop: "M4 4h8v8H4z", again: "M13 8a5 5 0 1 1-1.500-3.500M13 2v3h-3", out: "M9 3h4v4M13 3 7.500 8.500M6 4H3v9h9v-3", plus: "M8 3v10M3 8h10", close: "m4 4 8 8M12 4l-8 8",
  send: "M8 13V3M4 7l4-4 4 4", file: "M4 2h5l3 3v9H4zM9 2v3h3", folder: "M2 4h4l1.500 1.500H14V13H2z", chevron: "m6 4 4 4-4 4", history: "M8 4v4l2.500 1.500M2.500 8a5.500 5.500 0 1 0 1.700-4M2.500 2.500V5H5", check: "m3 8.500 3 3 7-7", up: "M8 13V3M4 7l4-4 4 4", dots: "M3 8h.01M8 8h.01M13 8h.01", undo: "M3 6h7a3.500 3.500 0 0 1 0 7H6M3 6l3-3M3 6l3 3",
};
export function Icon({ name }: { name: keyof typeof ICONS }) { return <svg className={`icon i-${name}`} viewBox="0 0 16 16" aria-hidden="true"><path d={ICONS[name]} /></svg>; }

const root = () => document.documentElement.style;
const widthOf = (name: string) => { try { return Number(localStorage.getItem(`studio.width.${name}`)) || 0; } catch { return 0; } };
const setWidth = (name: string, w: number) => {
  if (w) root().setProperty(`--${name}`, `${w}px`); else root().removeProperty(`--${name}`);
  try { if (w) localStorage.setItem(`studio.width.${name}`, String(w)); else localStorage.removeItem(`studio.width.${name}`); } catch { /* private */ }
};
for (const name of ["left", "talk", "list"]) { const w = widthOf(name); if (w) root().setProperty(`--${name}`, `${w}px`); }

/** Between two panels: dragged, or with the arrows, it gives room to one of them; twice pressed, it is as it came. How far, app.css says. */
export function Splitter({ name, label }: { name: "left" | "talk" | "list"; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // The conversation is at the right of its line: it grows the other way.
  const way = name === "talk" ? -1 : 1;
  const before = () => (way < 0 ? ref.current!.nextElementSibling! : ref.current!.previousElementSibling!).getBoundingClientRect().width;
  // What there is room for is what is kept, not how far the mouse went.
  const give = (w: number) => { setWidth(name, Math.max(1, Math.round(w))); setWidth(name, Math.round(before())); };
  return <div ref={ref} className="splitter" role="separator" aria-orientation="vertical" aria-label={label} tabIndex={0} onDoubleClick={() => setWidth(name, 0)}
    onKeyDown={(e) => { const by = { ArrowLeft: -24, ArrowRight: 24 }[e.key]; if (by) { e.preventDefault(); give(before() + by * way); } }}
    onPointerDown={(e) => {
      if (e.button) return;
      e.preventDefault();
      const bar = e.currentTarget, x = e.clientX, w = before();
      bar.setPointerCapture(e.pointerId);
      document.body.classList.add("dragging");
      const move = (m: PointerEvent) => give(w + (m.clientX - x) * way);
      const end = () => { document.body.classList.remove("dragging"); bar.removeEventListener("pointermove", move); };
      bar.addEventListener("pointermove", move);
      bar.addEventListener("lostpointercapture", end, { once: true });
    }} />;
}

/** A question or a form over the page. */
export function Dialog({ title, children, onClose, wide }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className={wide ? "wide" : ""} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}>
    <div className="inside"><h2>{title}</h2>{children}</div>
  </dialog>;
}

export function Field({ label, note, error, children }: { label: string; note?: ReactNode; error?: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{error ? <em className="bad">{error}</em> : note ? <em>{note}</em> : null}</label>;
}
