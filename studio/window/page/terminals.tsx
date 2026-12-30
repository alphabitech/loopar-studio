/** The terminals of a Loopar, under what is being looked at. */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { get, nameOf, post } from "./api.ts";
import { Icon, Splitter } from "./pieces.tsx";
import type { Kind, Told } from "../terminals.ts";

// Its code is brought the first time one is opened.
const Terminal = lazy(() => import("./terminal.tsx").then((m) => ({ default: m.Terminal })));

export function Terminals({ root, app, studio, open, want, full, onFull, onHide, onAsk, onError }: { root: string; app: string; /** It is of Studio itself, that has no terminal of its own. */ studio: boolean; open: boolean; /** One that was opened for a command: it is brought to the front. */ want: { id: string; at: number } | null; /** Over all the window. */ full: boolean; onFull: (on: boolean) => void; onHide: () => void; onAsk: (text: string) => void; onError: (e: unknown) => void }) {
  const [all, setAll] = useState<Told[] | null>(null);
  const [at, setAt] = useState("");
  const [picked, setPicked] = useState("");
  const making = useRef(false), now = useRef(at);
  now.current = at;
  // Those that were open already, before the page was loaded again.
  useEffect(() => { get<Told[]>("terminals", { root }).then((a) => { setAll(a); setAt(a.at(-1)?.id ?? ""); }, onError); }, [root]);
  const add = useCallback(async (kind: Kind) => {
    if (making.current) return;
    making.current = true;
    try { const t = await post<Told>("terminal", { root, app, kind }); setAll((a) => [...(a ?? []), t]); setAt(t.id); setPicked(""); } catch (e) { onError(e); }
    making.current = false;
  }, [root, app, onError]);
  useEffect(() => {
    if (!want) return;
    // Those of commands that ended are only to be read: the new one takes their place.
    get<Told[]>("terminals", { root }).then((a) => { setAll((was) => [...(was ?? []).filter((t) => t.kind !== "run" && !a.some((x) => x.id === t.id)), ...a]); setAt(want.id); setPicked(""); }, onError);
  }, [want]);
  // Opening it is asking for one, unless it is opened for a command.
  useEffect(() => { if (open && all && !all.length && !(want && Date.now() - want.at < 3000)) void add("shell"); }, [open, all === null]);
  const gone = (id: string) => setAll((a) => {
    const i = a!.findIndex((t) => t.id === id), left = a!.filter((t) => t.id !== id);
    setAt((was) => (was === id ? (left[i] ?? left.at(-1))?.id ?? "" : was));
    if (!left.length) onHide();
    return left;
  });
  const close = (id: string) => { void post("terminal-close", { id }).catch(onError); gone(id); };
  const tui = all?.find((t) => t.kind === "loopar");

  return <section className={`terminals ${full ? "full" : ""}`} hidden={!open} aria-label="Terminals">
    {!full && <Splitter name="terms" label="Height of the terminals" />}
    <header>
      <div role="tablist">{(all ?? []).map((t) => <span key={t.id} className={t.id === at ? "on" : ""}><button role="tab" aria-selected={t.id === at} onClick={() => { setAt(t.id); setPicked(""); }}>{t.name}</button><button aria-label={`Close ${t.name}`} title="Close it, and what runs in it" onClick={() => close(t.id)}><Icon name="close" /></button></span>)}</div>
      {picked.trim() && <button className="small" onClick={() => { onFull(false); onAsk(picked); }}>Ask about it</button>}
      <button className="tool" aria-label="Another terminal" title={`Another one, in ${studio ? "its folder" : app ? nameOf(app) : "this Loopar"}`} onClick={() => void add("shell")}><Icon name="plus" /></button>
      {!studio && <button className="tool named" title="The own terminal of this Loopar: sites, backups, tests" onClick={() => (tui ? setAt(tui.id) : void add("loopar"))}>Loopar</button>}
      <button className="tool" aria-label={full ? "Back to its place" : "Full screen"} aria-pressed={full} title={`${full ? "Back to its place" : "Full screen"} (Ctrl+Shift+\`)`} onClick={() => onFull(!full)}><Icon name={full ? "small" : "full"} /></button>
      <button className="tool" aria-label="Hide the terminals" title="Hide them: what runs goes on (Ctrl+`)" onClick={onHide}><Icon name="close" /></button>
    </header>
    <Suspense>{(all ?? []).map((t) => <Terminal key={t.id} id={t.id} shown={open && t.id === at} onEnd={(code) => { if (t.kind === "shell" || (t.kind === "loopar" && !code)) gone(t.id); }} onSelect={(s) => { if (t.id === now.current) setPicked(s); }} />)}</Suspense>
  </section>;
}
