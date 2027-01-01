import { useEffect, useRef, type ReactNode } from "react";

/** A step of the work. Hollow: it was asked. Full: it waits for you. */
export function Diamond({ kind }: { kind: "asked" | "live" | "waits" | "done" | "bad" }) {
  return <svg className={`diamond ${kind}`} viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.500 14.500 8 8 14.500 1.500 8Z" /></svg>;
}

/** `moves`: something is coming. */
export function Logo({ moves }: { moves?: boolean }) {
  return <svg className={`logo ${moves ? "moves" : ""}`} viewBox="0 0 32 24" aria-hidden="true"><path d="M20 1 31 12 20 23 9 12Z" className="full" /><path d="M12 3.500 20.500 12 12 20.500 3.500 12Z" className="hollow" /></svg>;
}

/** What is remembered of how you left the window. */
export const kept = <T,>(k: string, or: T): T => { try { return JSON.parse(localStorage.getItem(`studio.${k}`)!) ?? or; } catch { return or; } };
export const keep = (k: string, v: unknown) => { try { localStorage.setItem(`studio.${k}`, JSON.stringify(v)); } catch { /* private */ } };

const ICONS = {
  computer: "M2 2.500h12v8H2zM5 13.500h6M8 10.500v3", tablet: "M4 1.500h8v13H4zM7.500 12.500h1", phone: "M5 1.500h6v13H5zM7.500 12.500h1",
  sliders: "M2.500 5h6M12.500 5h1M2.500 11h1M7.500 11h6M10.500 3a2 2 0 1 0 0 4a2 2 0 0 0 0-4ZM5.500 9a2 2 0 1 0 0 4a2 2 0 0 0 0-4Z",
  globe: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2ZM2 8h12M8 2c2 1.800 2.500 4 2.500 6S10 12.200 8 14c-2-1.800-2.500-4-2.500-6S6 3.800 8 2Z", code: "M5.500 4.500 2 8l3.500 3.500M10.500 4.500 14 8l-3.500 3.500", compareTab: "M8 2v12M2.500 4h3v8h-3zM10.500 4h3v8h-3z", branch: "M4.500 5.500v5M4.500 2.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3ZM4.500 10.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3ZM11.500 3.500a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3ZM11.500 6.500c0 2.500-7 1.500-7 4", lines: "M2.500 4h11M2.500 8h11M2.500 12h7", server: "M2.500 3h11v4h-11zM2.500 9h11v4h-11zM5 5h.010M5 11h.010", newFile: "M9 2H4v12h4.500M9 2l3 3v3M9 2v3h3M12 10.500v4M10 12.500h4", spark: "M7 2.500 8.400 6.600 12.500 8 8.400 9.400 7 13.500 5.600 9.400 1.500 8 5.600 6.600zM12.500 1.500v3.500M10.750 3.250h3.500", clip: "M13 7.500 8 12.500a3.250 3.250 0 0 1-4.600-4.600L9 2.300a2.100 2.100 0 0 1 3 3L6.500 10.900a1 1 0 0 1-1.400-1.400L10 4.600", back: "M13 8H3M7 4 3 8l4 4", shut: "M5.500 2.500h8v8M2.500 5.500h8v8h-8zM5 8l3 3M8 8l-3 3", left: "M2.500 3h11v10h-11zM6 3v10", right: "M2.500 3h11v10h-11zM10 3v10", wrap: "M2.500 4h11M2.500 8h9a2 2 0 0 1 0 4H8M9.500 10.500 8 12l1.500 1.500M2.500 12h3", trash: "M3 4.500h10M6.500 4.500V3h3v1.500M4.500 4.500l.5 8.500h6l.5-8.500", play: "M5 3.500v9l7-4.500z", stop: "M4 4h8v8H4z", again: "M13 8a5 5 0 1 1-1.500-3.500M13 2v3h-3", out: "M9 3h4v4M13 3 7.500 8.500M6 4H3v9h9v-3", plus: "M8 3v10M3 8h10", close: "m4 4 8 8M12 4l-8 8",
  send: "M8 13V3M4 7l4-4 4 4", file: "M4 2h5l3 3v9H4zM9 2v3h3", folder: "M2 4h4l1.500 1.500H14V13H2z", chevron: "m6 4 4 4-4 4", history: "M8 4v4l2.500 1.500M2.500 8a5.500 5.500 0 1 0 1.700-4M2.500 2.500V5H5", check: "m3 8.500 3 3 7-7", up: "M8 13V3M4 7l4-4 4 4", terminal: "M2.500 3h11v10h-11zM5 6l2 2-2 2M8.500 10H11", full: "M9.500 2.500h4v4M13.500 2.500 9.500 6.500M6.500 13.500h-4v-4M2.500 13.500 6.500 9.500", small: "M13.500 6.500h-4v-4M9.500 6.500 13.500 2.500M2.500 9.500h4v4M6.500 9.500 2.500 13.500", dots: "M3 8h.01M8 8h.01M13 8h.01", eye: "M1.500 8S4 3.500 8 3.500 14.500 8 14.500 8 12 12.500 8 12.500 1.500 8 1.500 8zM8 6.250a1.750 1.750 0 1 0 0 3.500 1.750 1.750 0 0 0 0-3.500", find: "M7 2.500a4.500 4.500 0 1 0 0 9 4.500 4.500 0 0 0 0-9M10.500 10.500l3 3", book: "M8 4.500C6.500 3.500 4.500 3 2.500 3.250v9C4.500 12 6.500 12.500 8 13.500c1.500-1 3.500-1.500 5.500-1.250v-9C11.500 3 9.500 3.500 8 4.500zM8 4.500v9", pencil: "M3 13l.750-3L11 2.750 13.250 5 6 12.250zM9.500 4.250 11.750 6.500", compare: "M3 5.500h9.500M10 3l2.500 2.500L10 8M13 10.500H3.500M6 8l-2.500 2.500L6 13", think: "M8 2.500v2M8 11.500v2M2.500 8h2M11.500 8h2M4.100 4.100l1.400 1.400M10.500 10.500l1.400 1.400M11.900 4.100l-1.400 1.400M5.500 10.500l-1.400 1.400", step: "M8 7.900h.01", undo: "M3 6h7a3.500 3.500 0 0 1 0 7H6M3 6l3-3M3 6l3 3",
};
export function Icon({ name }: { name: keyof typeof ICONS }) { return <svg className={`icon i-${name}`} viewBox="0 0 16 16" aria-hidden="true"><path d={ICONS[name]} /></svg>; }

const root = () => document.documentElement.style;
const widthOf = (name: string) => { try { return Number(localStorage.getItem(`studio.width.${name}`)) || 0; } catch { return 0; } };
const setWidth = (name: string, w: number) => {
  if (w) root().setProperty(`--${name}`, `${w}px`); else root().removeProperty(`--${name}`);
  try { if (w) localStorage.setItem(`studio.width.${name}`, String(w)); else localStorage.removeItem(`studio.width.${name}`); } catch { /* private */ }
};
for (const name of ["left", "talk", "list", "terms"]) { const w = widthOf(name); if (w) root().setProperty(`--${name}`, `${w}px`); }

/** Between two panels: dragged, or with the arrows, it gives room to one of them; twice pressed, it is as it came. How far, app.css says. */
export function Splitter({ name, label }: { name: "left" | "talk" | "list" | "terms"; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // The conversation is at the right of its line: it grows the other way.
  const way = name === "talk" ? -1 : 1, tall = name === "terms";
  // The terminals grow upwards, and the line is theirs.
  const before = () => tall ? ref.current!.parentElement!.getBoundingClientRect().height : (way < 0 ? ref.current!.nextElementSibling! : ref.current!.previousElementSibling!).getBoundingClientRect().width;
  // What there is room for is what is kept, not how far the mouse went.
  const give = (w: number) => { setWidth(name, Math.max(1, Math.round(w))); setWidth(name, Math.round(before())); };
  return <div ref={ref} className="splitter" role="separator" aria-orientation={tall ? "horizontal" : "vertical"} aria-label={label} tabIndex={0} onDoubleClick={() => setWidth(name, 0)}
    onKeyDown={(e) => { const by = (tall ? { ArrowUp: 24, ArrowDown: -24 } as Record<string, number> : { ArrowLeft: -24, ArrowRight: 24 })[e.key]; if (by) { e.preventDefault(); give(before() + by * way); } }}
    onPointerDown={(e) => {
      if (e.button) return;
      e.preventDefault();
      const bar = e.currentTarget, x = e.clientX, y = e.clientY, w = before();
      bar.setPointerCapture(e.pointerId);
      document.body.classList.add("dragging");
      const move = (m: PointerEvent) => give(tall ? w + y - m.clientY : w + (m.clientX - x) * way);
      const end = () => { document.body.classList.remove("dragging"); bar.removeEventListener("pointermove", move); };
      bar.addEventListener("pointermove", move);
      bar.addEventListener("lostpointercapture", end, { once: true });
    }} />;
}

/** A question or a form over the page. */
export function Dialog({ title, children, onClose, wide, kind = "" }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean; kind?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} className={`${wide ? "wide" : ""} ${kind}`.trim()} onCancel={(e) => { e.preventDefault(); onClose(); }} onMouseDown={(e) => { if (e.target === ref.current) onClose(); }}>
    <div className="inside"><h2>{title}</h2>{children}</div>
  </dialog>;
}

export function Field({ label, note, error, children }: { label: string; note?: ReactNode; error?: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}{error ? <em className="bad">{error}</em> : note ? <em>{note}</em> : null}</label>;
}
