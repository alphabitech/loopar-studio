/** The files that are open. Those of an entity, a page or a folder go together in one tab, and are chosen in its menu. */
import { useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { plural } from "./api.ts";
import { Icon } from "./pieces.tsx";
import { Kind } from "./tree.tsx";

export interface Group { of: string; name: string; /** Of an entity or a page, and not of a folder. */ entity: boolean; files: string[] }
const last = (f: string) => f.split("/").at(-1)!;

/** In the order they were opened. An entity, or a page, is all that is in it, its `client/` too; what is of none goes by its folder. */
export function groupsOf(files: string[]) {
  const all = new Map<string, Group>();
  for (const f of files) {
    const entity = /^.*?\/(?:entities|pages|forms)\/[^/]+(?=\/)/.exec(f)?.[0], of = entity ?? f.slice(0, Math.max(0, f.lastIndexOf("/")));
    if (!all.has(of)) all.set(of, { of, name: last(of), entity: !!entity, files: [] });
    all.get(of)!.files.push(f);
  }
  const groups = [...all.values()];
  // Two of the same name are told apart by the folder they are in.
  return groups.map((g) => (groups.some((x) => x !== g && x.name === g.name && x.files.length > 1 && g.files.length > 1) ? { ...g, name: g.of.split("/").slice(-2).join("/") } : g));
}
/** Beside the others of its entity, its name is what it has of its own: `.def.ts`, `controller.ts`. */
export const shortOf = (file: string, entity: string) => { const n = last(file); return n.startsWith(`${entity}.`) ? n.slice(entity.length) : n.startsWith(`${entity}-`) ? n.slice(entity.length + 1) : n; };

/** The files of a group, under its tab. */
function Menu({ g, at, now, dirty, onShow, onClose, onLeave }: { g: Group; at: DOMRect; now: string; dirty: Set<string>; onShow: (f: string) => void; onClose: (files: string[]) => void; onLeave: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    (box.current?.querySelector<HTMLElement>("[aria-checked=true]") ?? box.current?.querySelector("button"))?.focus();
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.(`[data-group="${CSS.escape(g.of)}"]`)) onLeave(); };
    addEventListener("pointerdown", out, true); addEventListener("resize", onLeave); addEventListener("blur", onLeave);
    return () => { removeEventListener("pointerdown", out, true); removeEventListener("resize", onLeave); removeEventListener("blur", onLeave); };
  }, []);
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("[role^=menuitem]")], i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape" || e.key === "Tab") onLeave();
    else if (e.key === "ArrowDown") all[(i + 1) % all.length]?.focus();
    else if (e.key === "ArrowUp") all[(i - 1 + all.length) % all.length]?.focus();
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  // In the order an entity is thought of: by its name, and not by when each was opened.
  const files = [...g.files].sort((a, b) => last(a).localeCompare(last(b)));
  return createPortal(<div ref={box} className="menu" role="menu" aria-label={g.name} style={{ top: at.bottom, left: Math.max(8, Math.min(at.left, innerWidth - 300)) }} onKeyDown={keys}>
    {files.map((f) => <span key={f} className={f === now ? "on" : ""}><button role="menuitemradio" aria-checked={f === now} title={f} onClick={() => { onLeave(); onShow(f); }}><Kind path={f} /><span>{last(f)}</span>{dirty.has(f) && <i className="dot" title="Not saved" />}</button><button aria-label={`Close ${last(f)}`} onClick={() => { if (g.files.length <= 2) onLeave(); onClose([f]); }}><Icon name="close" /></button></span>)}
    <hr /><button role="menuitem" onClick={() => { onLeave(); onClose(g.files); }}>Close these {g.files.length}</button>
  </div>, document.body);
}

export function Tabs({ files, now, dirty, onShow, onClose }: { files: string[]; now: string; dirty: Set<string>; onShow: (f: string) => void; onClose: (files: string[]) => void }) {
  /** Where you were in each group. */
  const was = useRef(new Map<string, string>());
  const [menu, setMenu] = useState<{ of: string; at: DOMRect } | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const groups = groupsOf(files);
  const mine = groups.find((g) => g.files.includes(now));
  if (mine) was.current.set(mine.of, now);
  useEffect(() => { strip.current?.querySelector(".on")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [now]);
  const open = groups.find((g) => g.of === menu?.of && g.files.length > 1);
  return <><div role="tablist" ref={strip} onScroll={() => setMenu(null)} onWheel={(e) => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY; }}>{groups.map((g) => {
    const here = g === mine, back = was.current.get(g.of), at = here ? now : back && g.files.includes(back) ? back : g.files[0]!, some = g.files.length > 1, unsaved = g.files.some((f) => dirty.has(f)) && <i className="dot" title="Not saved" />;
    const flip = (e: MouseEvent<HTMLElement>) => { const tab = e.currentTarget.closest("[data-group]")!; setMenu((m) => (m?.of === g.of ? null : { of: g.of, at: tab.getBoundingClientRect() })); };
    return <span key={g.of} data-group={g.of} className={`${here ? "on" : ""} ${some ? "group" : ""}`}>
      <button role="tab" aria-selected={here} title={some ? g.of : at} onClick={(e) => { if (here && some) flip(e); else { setMenu(null); onShow(at); } }}>
        <Kind path={at} />{some ? <>{g.name}{here && <em>{g.entity ? shortOf(at, last(g.of)) : last(at)}</em>}</> : last(at)}{unsaved}
      </button>
      {some && <button className="more" aria-haspopup="menu" aria-expanded={menu?.of === g.of} aria-label={`The ${g.files.length} files of ${g.name}`} title={`Its ${g.files.length} files`} onClick={flip}><small>{g.files.length}</small><Icon name="chevron" /></button>}
      <button aria-label={some ? `Close the ${g.files.length} files of ${g.name}` : `Close ${last(at)}`} title={some ? `Close its ${g.files.length} files` : "Close"} onClick={() => onClose(g.files)}><Icon name="close" /></button>
    </span>;
  })}</div>
    {menu && open && <Menu g={open} at={menu.at} now={now} dirty={dirty} onShow={onShow} onClose={onClose} onLeave={() => setMenu(null)} />}
    {files.length > 1 && <button className="tool" aria-label="Close all the files" title={`Close all: ${plural(files.length, "file")}`} onClick={() => onClose(files)}><Icon name="shut" /></button>}
  </>;
}
