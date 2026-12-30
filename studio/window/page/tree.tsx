/** The files of an app as an editor shows them: what each one is, and what changed. */
import { Fragment, useEffect, useMemo, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";

import { get, plural, type Found, type Hit } from "./api.ts";

export type Marks = Record<string, "M" | "U">;
const MEANS = { M: "Changed since the last commit", U: "New: it isn't in the repository yet" };

// ─── what each file is ───────────────────────────────────────────────────────

const Box = ({ text }: { text: string }) => <><rect x="1.500" y="1.500" width="13" height="13" rx="2.500" className="fill" /><text x="8" y="11.600" textAnchor="middle">{text}</text></>;
const KINDS: [RegExp, string, string, ReactNode][] = [
  [/\.def\.[tj]s$/, "def", "Definition", <><path d="M8 1.800 14.200 8 8 14.200 1.800 8Z" /><path d="M8 5.300 10.700 8 8 10.700 5.300 8Z" className="fill" /></>],
  [/\.test\.[tj]sx?$/, "test", "Test", <path d="M6 2h4M7 2v4.500L3.300 12.600A1 1 0 0 0 4.200 14h7.600a1 1 0 0 0 .9-1.400L9 6.500V2M5.200 10h5.600" />],
  [/\.[tj]sx$/, "jsx", "Component", <><circle cx="8" cy="8" r="1.300" className="fill" />{[0, 60, 120].map((a) => <ellipse key={a} cx="8" cy="8" rx="6.600" ry="2.600" transform={`rotate(${a} 8 8)`} />)}</>],
  [/\.ts$/, "ts", "TypeScript", <Box text="TS" />],
  [/\.js$/, "js", "JavaScript", <Box text="JS" />],
  [/\.json$/, "json", "JSON", <path d="M6 2.500H5.200C4 2.500 3.800 3.300 3.800 4.200v2C3.800 7.300 3.200 8 2 8c1.200 0 1.800.7 1.800 1.800v2c0 .9.200 1.700 1.400 1.700H6M10 2.500h.8c1.200 0 1.400.8 1.400 1.700v2c0 1.100.6 1.800 1.800 1.800-1.200 0-1.800.7-1.800 1.800v2c0 .9-.2 1.700-1.400 1.700H10" />],
  [/\.css$/, "css", "Styles", <path d="M6.500 2.500 4.800 13.500M11.200 2.500 9.500 13.500M3 6h10.500M2.500 10H13" />],
  [/\.md$/, "md", "Text", <path d="M2 11.500v-7l3 3.500 3-3.500v7M11.800 4.500v6.500M9.800 9l2 2.200 2-2.200" />],
];
const PLAIN = [/./, "plain", "File", <path d="M4 2h5l3 3v9H4zM9 2v3h3" />] as const;

export function Kind({ path }: { path: string }) {
  const [, kind, name, draw] = KINDS.find(([is]) => is.test(path)) ?? PLAIN;
  return <svg className={`kind ${kind}`} viewBox="0 0 16 16" role="img" aria-label={name}>{draw}</svg>;
}
const Folder = ({ open }: { open: boolean }) => <svg className="kind folder" viewBox="0 0 16 16" aria-hidden="true"><path d={open ? "M2 12.500V3.500h4L7.500 5H13v2M2 12.500 4 7h10.500l-2 5.500Z" : "M2 3.500h4L7.500 5H14v7.500H2z"} /></svg>;
const Fold = () => <svg className="fold" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>;

// ─── the tree ────────────────────────────────────────────────────────────────

interface Node { name: string; path: string; inside: Map<string, Node> | null }
function treeOf(files: string[], base: string) {
  const top: Node = { name: "", path: base, inside: new Map() };
  for (const f of files) {
    let at = top;
    const parts = f.slice(base.length).split("/");
    parts.forEach((name, i) => {
      const inside = at.inside!;
      if (!inside.has(name)) inside.set(name, { name, path: `${base}${parts.slice(0, i + 1).join("/")}`, inside: i < parts.length - 1 ? new Map() : null });
      at = inside.get(name)!;
    });
  }
  return top;
}
/** A folder with only a folder inside is one line. */
const squeeze = (n: Node): Node => { const only = n.inside?.size === 1 ? [...n.inside.values()][0]! : null; return only?.inside ? squeeze({ ...only, name: `${n.name}/${only.name}` }) : n; };
const inOrder = (n: Node) => [...n.inside!.values()].sort((a, b) => Number(!a.inside) - Number(!b.inside) || a.name.localeCompare(b.name));

interface Shared { current: string; dirty: Set<string>; marks: Marks; changed: Set<string>; onOpen: (f: string) => void }
const at = (depth: number) => ({ "--depth": depth }) as CSSProperties;

function File({ path, depth, name, where, s }: { path: string; depth: number; name: string; where?: string; s: Shared }) {
  const mark = s.marks[path];
  return <button role="treeitem" aria-selected={s.current === path} style={at(depth)} className={`row file ${mark ?? ""}`} title={mark ? `${path}\n${MEANS[mark]}` : path} onClick={() => s.onOpen(path)}>
    <Kind path={path} /><span>{name}</span>{where && <small>{where}</small>}{s.dirty.has(path) ? <i className="dot" title="Not saved" /> : mark && <b>{mark}</b>}
  </button>;
}

function Branch({ node, depth, s }: { node: Node; depth: number; s: Shared }) {
  const n = useMemo(() => squeeze(node), [node]);
  const holds = !!s.current && s.current.startsWith(`${n.path}/`);
  const [open, setOpen] = useState(holds);
  useEffect(() => { if (holds) setOpen(true); }, [holds]);
  if (!n.inside) return <li role="none"><File path={n.path} depth={depth} name={n.name} s={s} /></li>;
  return <li role="none">
    <button role="treeitem" aria-expanded={open} style={at(depth)} className={`row ${s.changed.has(n.path) ? "holds" : ""}`} title={n.path} onClick={() => setOpen(!open)}><Fold /><Folder open={open} /><span>{n.name}</span></button>
    {open && <ul role="group" style={at(depth)}>{inOrder(n).map((k) => <Branch key={k.path} node={k} depth={depth + 1} s={s} />)}</ul>}
  </li>;
}

/** With the arrows, as in any editor. */
function walk(e: KeyboardEvent<HTMLElement>) {
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>(".row, input")], i = rows.indexOf(document.activeElement as HTMLElement), row = rows[i];
  if (!row) return;
  const to = e.key === "ArrowDown" ? rows[i + 1] : e.key === "ArrowUp" ? rows[i - 1] : null;
  const open = row.getAttribute("aria-expanded");
  if (to) to.focus();
  else if (row.tagName !== "INPUT" && e.key === "ArrowRight" && open === "false") row.click();
  else if (row.tagName !== "INPUT" && e.key === "ArrowLeft") { if (open === "true") row.click(); else row.closest("ul")?.parentElement?.querySelector<HTMLElement>(":scope > .row")?.focus(); }
  else return;
  e.preventDefault();
}

/** A text where it is, for the editor to go to it. */
export interface Spot { line: number; column: number; length: number }

const last = (f: string) => f.split("/").at(-1)!;

/** Where a text is, file by file. */
function Texts({ root, app, text, wide, onOpen, onWide }: { root: string; app: string; text: string; wide: boolean; onOpen: (f: string, at: Spot) => void; onWide: (on: boolean) => void }) {
  const [got, setGot] = useState<{ of: string; found: Found[]; more: boolean } | null>(null);
  const [closed, setClosed] = useState(new Set<string>());
  const of = `${wide} ${text}`;
  useEffect(() => {
    let left = false;
    const t = setTimeout(() => get<{ found: Found[]; more: boolean }>("search", { root, app: wide ? "" : app, text }).then((r) => { if (!left) { setGot({ of, ...r }); setClosed(new Set()); } }, () => { if (!left) setGot({ of, found: [], more: false }); }), 180);
    return () => { left = true; clearTimeout(t); };
  }, [root, app, text, wide]);
  const times = got?.found.reduce((n, f) => n + f.count, 0) ?? 0;
  const line = (h: Hit) => <>{h.text.slice(0, h.at)}<mark>{h.text.slice(h.at, h.at + text.length)}</mark>{h.text.slice(h.at + text.length)}</>;
  return <>
    <li className="found" role="none"><span>{got?.of !== of ? "Looking in the text" : times ? `${got.more ? "More than " : ""}${plural(times, "line")} in ${plural(got.found.length, "file")}` : "Not in the text of any file"}</span><button className="link" onClick={() => onWide(!wide)}>{wide ? "Only here" : "In all the apps"}</button></li>
    {got?.found.map((f) => { const open = !closed.has(f.file); return <Fragment key={f.file}>
      <li role="none"><button role="treeitem" aria-expanded={open} style={at(0)} className="row" title={f.file} onClick={() => setClosed((c) => { const n = new Set(c); if (open) n.add(f.file); else n.delete(f.file); return n; })}><Fold /><Kind path={f.file} /><span>{last(f.file)}</span><small>{wide ? f.file.split("/").slice(f.file.startsWith("apps/") ? 1 : 0, 2).join("/") : f.file.split("/").at(-2)}</small><em>{f.count}</em></button></li>
      {open && f.hits.map((h) => <li role="none" key={h.line}><button role="treeitem" className="row hit" title={`${f.file}:${h.line}`} onClick={() => onOpen(f.file, { line: h.line, column: h.column, length: text.length })}><i>{h.line}</i><code>{line(h)}</code></button></li>)}
      {open && f.count > f.hits.length && <li className="empty">{f.count - f.hits.length} more in this file</li>}
    </Fragment>; })}
    {got?.more && <li className="empty">There is more: write more of it.</li>}
  </>;
}

/** What was looked for, when the app is changed to go to where it was found. */
let sought = { root: "", app: "", text: "", wide: false };

export function Tree({ root, app, files, marks, base, current, dirty, onOpen }: { root: string; app: string; files: string[] | null; marks: Marks; base: string; current: string; dirty: Set<string>; onOpen: (f: string, at?: Spot) => void }) {
  const [filter, setFilter] = useState(() => (sought.root === root && (sought.wide || sought.app === app) ? sought.text : ""));
  const [wide, setWide] = useState(() => !!filter && sought.wide);
  useEffect(() => { sought = { root, app, text: filter, wide }; }, [root, app, filter, wide]);
  const tree = useMemo(() => files && treeOf(files, base), [files, base]);
  const changed = useMemo(() => new Set(Object.keys(marks).flatMap((f) => f.split("/").map((_, i, all) => all.slice(0, i).join("/")))), [marks]);
  const found = useMemo(() => { const q = filter.trim().toLowerCase(); return q && files ? files.filter((f) => f.slice(base.length).toLowerCase().includes(q)).slice(0, 40) : null; }, [filter, files, base]);
  const s: Shared = { current, dirty, marks, changed, onOpen: (f) => onOpen(f) }, text = filter.trim();
  return <div className="tree" onKeyDown={walk}>
    <input type="search" placeholder="Find a file or a text" aria-label="Find a file or a text" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && found?.[0]) { onOpen(found[0]); setFilter(""); } if (e.key === "Escape") setFilter(""); }} />
    <ul role="tree" aria-label="Files">
      {found ? found.map((f) => <li role="none" key={f}><File path={f} depth={0} name={last(f)} where={f.slice(base.length).split("/").slice(0, -1).at(-1)} s={s} /></li>)
        : tree ? inOrder(tree).map((n) => <Branch key={n.path} node={n} depth={0} s={s} />) : <li className="empty">Reading the files</li>}
      {text.length > 1 && <Texts root={root} app={app} text={text} wide={wide} onOpen={onOpen} onWide={setWide} />}
    </ul>
  </div>;
}
