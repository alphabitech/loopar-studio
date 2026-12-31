/**
 * The folder of a Loopar as an editor shows it: what each thing is, and what
 * changed. What git ignores is dimmed, and read when it is opened. An app and
 * a site are folders too, with what they are at their side.
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from "react";
import { createPortal } from "react-dom";

import { kindOf, madeAgain, outOfGit, partOf } from "../../lib/kinds.ts";
import { FRAMEWORK, get, plural, post, STUDIO, type AppInfo, type Found, type Hit, type Listed } from "./api.ts";
import type { Question } from "./dialogs.tsx";
import { DRAWN } from "./icons.ts";
import { Diamond, Icon } from "./pieces.tsx";

export type Marks = Record<string, "M" | "U">;
const MEANS = { M: "Changed since the last commit", U: "New: it isn't in the repository yet" };

// ─── what each file is ───────────────────────────────────────────────────────

/** By its name first, that says more than how it ends. */
const NAMED: [RegExp, string, string?][] = [
  [/\.test\.[tj]s$/, "test-ts"], [/\.test\.[tj]sx$/, "test-jsx"], [/\.d\.ts$/, "typescript-def"], [/\.tsx$/, "react_ts"], [/\.jsx$/, "react"],
  [/^package\.json$/, "nodejs"], [/^bun(fig\.toml|\.lockb?)$/, "bun", "bun_light"], [/^vite\.config\./, "vite"], [/^tsconfig.*\.json$/, "tsconfig"], [/^claude.*\.md$/i, "claude"], [/^readme/i, "readme"], [/^licen[sc]e/i, "license"],
  [/^\.git(ignore|attributes|modules)$/, "git"], [/^\.editorconfig$/, "editorconfig"], [/^\.(ox|eslint)\w*(\.json)?$/, "oxc"], [/^\.prettier/, "prettier"], [/^(docker-compose.*|dockerfile.*)$/i, "docker"], [/\.code-workspace$/, "vscode"],
  [/^\.env(\.|$)/, "tune"], [/\.(pem|crt|cer)$/, "certificate"], [/\.(key|p12|pfx)$|salt$/, "key"], [/config\.json$/, "settings"], [/^favicon/, "favicon"],
];
const ENDS: Record<string, string> = {
  ts: "typescript", js: "javascript", mjs: "javascript", cjs: "javascript", json: "json", jsonl: "json", css: "css", html: "html", md: "markdown", yml: "yaml", yaml: "yaml", toml: "toml", xml: "xml", svg: "svg", png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", ico: "favicon",
  ttf: "font", woff: "font", woff2: "font", pdf: "pdf", doc: "word", docx: "word", xls: "table", xlsx: "table", csv: "table", ppt: "powerpoint", pptx: "powerpoint", mp4: "video", mov: "video", webm: "video", mp3: "audio", wav: "audio", zip: "zip", tgz: "zip", gz: "zip", sqlite: "database", db: "database", sql: "database", log: "log", sh: "console", lock: "lock", py: "python", txt: "document",
};
/** What folders are called in a Loopar, and in most projects. */
const FOLDERS: Record<string, string> = {
  apps: "app", app: "app", packages: "packages", config: "config", test: "test", tests: "test", node_modules: "node", public: "public", client: "client", components: "components", core: "core", database: "database", "dev-databases": "database", dist: "dist", build: "dist", ".github": "github", ".claude": "claude", src: "src", server: "server", bin: "scripts", scripts: "scripts", tools: "tools",
  images: "images", thumbnails: "images", backups: "backup", backup: "backup", docs: "docs", guide: "docs", translations: "i18n", i18n: "i18n", lib: "lib", utils: "utils", global: "utils", context: "context", hooks: "hook", jobs: "job", theme: "theme", themes: "theme", uploads: "upload", migrations: "migrations", ".vscode": "vscode", modules: "plugin", certs: "secure", forms: "form", pages: "views", entities: "generator", history: "log", logs: "log", sessions: "keys", auth: "secure", types: "typescript", elements: "ui", admin: "admin", ai: "context", sites: "project",
};

const drawn = (name: string, more = "") => <svg className={`kind theme ${more}`} viewBox={DRAWN[name]![0]} aria-hidden="true" dangerouslySetInnerHTML={{ __html: DRAWN[name]![1] }} />;
/** One that isn't read well on both backgrounds has two. */
const both = (dark: string, light?: string) => (light && light !== dark ? <>{drawn(dark, "at-dark")}{drawn(light, "at-light")}</> : drawn(dark));

export function Kind({ path }: { path: string }) {
  const name = path.split("/").at(-1)!;
  // What an entity or a page is made of: only a Loopar has it.
  if (/\.def\.[tj]s$/.test(name)) return <svg className="kind def" viewBox="0 0 16 16" role="img" aria-label="Definition"><path d="M8 1.800 14.200 8 8 14.200 1.800 8Z" /><path d="M8 5.300 10.700 8 8 10.700 5.300 8Z" className="fill" /></svg>;
  const [, dark, light] = NAMED.find(([is]) => is.test(name)) ?? [];
  if (dark) return both(dark, light);
  const end = ENDS[name.split(".").at(-1)!.toLowerCase()];
  return end === "toml" ? both("toml", "toml_light") : drawn(end ?? "file");
}
function Folder({ path, name = "", open }: { path: string; /** Several in a line: by the last that is known. */ name?: string; open: boolean }) {
  const of = FOLDERS[path.split("/").slice(-(name.split("/").length)).findLast((p) => FOLDERS[p]) ?? ""];
  return drawn(`folder${of ? `-${of}` : ""}${open ? "-open" : ""}`);
}
const Fold = () => <svg className="fold" viewBox="0 0 16 16" aria-hidden="true"><path d="m6 4 4 4-4 4" /></svg>;

// ─── the tree ────────────────────────────────────────────────────────────────

interface Node { name: string; path: string; inside: Map<string, Node> | null; dim?: boolean }
function treeOf({ files, folders, dim }: Listed) {
  const top: Node = { name: "", path: "", inside: new Map() };
  const put = (f: string, dir: boolean, dimmed = false) => {
    let at = top;
    const parts = f.split("/");
    parts.forEach((name, i) => {
      const end = i === parts.length - 1, inside = at.inside!;
      if (!inside.has(name)) inside.set(name, { name, path: parts.slice(0, i + 1).join("/"), inside: end && !dir ? null : new Map(), ...(end && dimmed ? { dim: true } : {}) });
      at = inside.get(name)!;
    });
  };
  for (const f of files) put(f, false);
  for (const f of folders) put(f, true);
  for (const d of dim) put(d.path, d.dir, true);
  return top;
}
/** What is a place by itself: it is always seen, whatever is in it. */
const PLACE = /^(apps|sites|packages)(\/[^/]+)?$/;
/** A folder with only a folder inside is one line. */
const squeeze = (n: Node): Node => { const only = n.inside?.size === 1 && !PLACE.test(n.path) && !n.dim ? [...n.inside.values()][0]! : null; return only?.inside && !only.dim ? squeeze({ ...only, name: `${n.name}/${only.name}` }) : n; };
const inOrder = (n: Node) => [...n.inside!.values()].sort((a, b) => Number(!a.inside) - Number(!b.inside) || a.name.localeCompare(b.name));
const above = (f: string) => f.split("/").slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join("/"));
const appIn = (p: string) => /^apps\/([^/]+)$/.exec(p)?.[1] ?? "";

/** What is being named: a new one in `in`, or `path` again. */
interface Naming { in: string; path?: string; dir: boolean }
interface Shared {
  root: string; current: string; dirty: Set<string>; marks: Marks; changed: Map<string, number>; open: Set<string>; naming: Naming | null; front: string;
  apps: Map<string, AppInfo>; live: string | null; waiting: Set<string>;
  onOpen: (f: string) => void; onFlip: (n: Node, open: boolean) => void; onMenu: (e: MouseEvent, n: Node) => void; onName: (name: string | null) => void; onNewApp: () => void;
}
const at = (depth: number) => ({ "--depth": depth }) as CSSProperties;

function NameBox({ was, dir, depth, onName }: { was: string; dir: boolean; depth: number; onName: (name: string | null) => void }) {
  const box = useRef<HTMLInputElement>(null), done = useRef(false);
  useEffect(() => { const b = box.current!; b.focus(); const dot = was.lastIndexOf("."); b.setSelectionRange(0, dot > 0 && !dir ? was.indexOf(".") : was.length); b.scrollIntoView({ block: "nearest" }); }, []);
  const end = (v: string | null) => { if (done.current) return; done.current = true; onName(v?.trim() && v.trim() !== was ? v.trim() : null); };
  return <div className="row naming" style={at(depth)}>{dir ? <Folder path={was} open={false} /> : <Kind path={was} />}<input ref={box} defaultValue={was} aria-label={was ? `New name of ${was}` : dir ? "Name of the folder" : "Name of the file"} spellCheck={false} onBlur={(e) => end(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") end(e.currentTarget.value); if (e.key === "Escape") end(null); }} /></div>;
}

const saidOf = (path: string, mark?: "M" | "U", dim?: boolean) => [path, mark && MEANS[mark], dim ? "Git ignores it" : outOfGit(path) && "It isn't in git: Studio keeps how it was before each change"].filter(Boolean).join("\n");

function File({ path, depth, name, where, dim, s }: { path: string; depth: number; name: string; where?: string; dim?: boolean; s: Shared }) {
  const mark = s.marks[path];
  if (s.naming?.path === path) return <NameBox was={name} dir={false} depth={depth} onName={s.onName} />;
  return <button role="treeitem" data-path={path} aria-selected={s.current === path} style={at(depth)} className={`row file ${mark ?? ""} ${dim ? "dim" : ""}`} title={saidOf(path, mark, dim)} onClick={() => s.onOpen(path)} onContextMenu={(e) => s.onMenu(e, { name, path, inside: null, dim })}>
    <Kind path={path} /><span>{name}</span>{where && <small>{where}</small>}{s.dirty.has(path) ? <i className="dot" title="Not saved" /> : mark && <b>{mark}</b>}
  </button>;
}

/** What an app, or a site, has at its side. */
function Beside({ path, s }: { path: string; s: Shared }) {
  const app = appIn(path), info = app ? s.apps.get(app) : undefined, n = s.changed.get(path);
  if (app && s.live === app) return <Diamond kind="live" />;
  if (app && s.waiting.has(app)) return <Diamond kind="waits" />;
  return <>{app === FRAMEWORK && <small className="is">framework</small>}{app && info?.ahead ? <small className="is" title={`${plural(info.ahead, "commit")} not pushed`}><Icon name="up" />{info.ahead}</small> : null}{app && n ? <em title={`${plural(n, "file")} changed since the last commit`}>{n}</em> : null}</>;
}

/** What one of the closed ones has, read when it is opened. */
function Closed({ path, depth, s }: { path: string; depth: number; s: Shared }) {
  const [got, setGot] = useState<{ list: { path: string; dir: boolean }[]; more: number } | null>(null), [error, setError] = useState("");
  useEffect(() => { let left = false; get<NonNullable<typeof got>>("folder", { root: s.root, path }).then((g) => { if (!left) setGot(g); }, (e) => setError(e.message)); return () => { left = true; }; }, [path, s.root]);
  if (error) return <li className="empty">{error}</li>;
  if (!got) return <li className="empty">Reading it</li>;
  const nodes = got.list.map((e): Node => ({ name: last(e.path), path: e.path, inside: e.dir ? new Map() : null, dim: true })).sort((a, b) => Number(!a.inside) - Number(!b.inside) || a.name.localeCompare(b.name));
  return <>{nodes.map((n) => <Branch key={n.path} node={n} depth={depth} s={s} />)}{!nodes.length && <li className="empty">It is empty</li>}{got.more > 0 && <li className="empty">{got.more} more</li>}</>;
}

function Branch({ node, depth, s }: { node: Node; depth: number; s: Shared }) {
  const n = useMemo(() => squeeze(node), [node]);
  if (!n.inside) return <li role="none"><File path={n.path} depth={depth} name={n.name} dim={n.dim} s={s} /></li>;
  const open = s.open.has(n.path), app = appIn(n.path), own = !!app && s.apps.has(app), site = /^sites\/[^/]+$/.test(n.path);
  const naming = s.naming && !s.naming.path && s.naming.in === n.path;
  return <li role="none">
    {s.naming?.path === n.path ? <NameBox was={last(n.path)} dir depth={depth} onName={s.onName} />
      : <button role="treeitem" data-path={n.path} aria-expanded={open} style={at(depth)} className={`row ${s.changed.has(n.path) ? "holds" : ""} ${n.dim ? "dim" : ""} ${own ? "own" : ""} ${own && s.front === app ? "front-app" : ""}`} title={saidOf(n.path, undefined, n.dim)} onClick={() => s.onFlip(n, !open)} onContextMenu={(e) => s.onMenu(e, n)}>
        <Fold />{own ? <AppMark /> : site && !n.dim ? <SiteMark /> : <Folder path={n.path} name={n.name} open={open} />}<span>{n.name}</span><Beside path={n.path} s={s} />
        {n.path === "apps" && <i className="add" role="button" aria-label="New app" title="New app" onClick={(e) => { e.stopPropagation(); s.onNewApp(); }}><Icon name="plus" /></i>}
      </button>}
    {open && <ul role="group" style={at(depth)}>{naming && <li role="none"><NameBox was="" dir={s.naming!.dir} depth={depth + 1} onName={s.onName} /></li>}{n.dim ? <Closed path={n.path} depth={depth + 1} s={s} /> : inOrder(n).map((k) => <Branch key={k.path} node={k} depth={depth + 1} s={s} />)}</ul>}
  </li>;
}
const AppMark = () => <svg className="kind app-mark" viewBox="0 0 16 16" role="img" aria-label="App"><path d="M8 1.800 14.200 8 8 14.200 1.800 8Z" /></svg>;
const SiteMark = () => <svg className="kind site-mark" viewBox="0 0 16 16" role="img" aria-label="Site"><path d="M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2ZM2 8h12M8 2c2 1.800 2.500 4 2.500 6S10 12.200 8 14c-2-1.800-2.500-4-2.500-6S6 3.800 8 2Z" /></svg>;

/** With the arrows, as in any editor. */
function walk(e: KeyboardEvent<HTMLElement>) {
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>("button.row, .tree-head input")], i = rows.indexOf(document.activeElement as HTMLElement), row = rows[i];
  if (!row) return;
  const to = e.key === "ArrowDown" ? rows[i + 1] : e.key === "ArrowUp" ? rows[i - 1] : null;
  const open = row.getAttribute("aria-expanded");
  if (to) to.focus();
  else if (row.tagName !== "INPUT" && e.key === "ArrowRight" && open === "false") row.click();
  else if (row.tagName !== "INPUT" && e.key === "ArrowLeft") { if (open === "true") row.click(); else row.closest("ul")?.parentElement?.querySelector<HTMLElement>(":scope > .row")?.focus(); }
  else return;
  e.preventDefault();
}

// ─── what can be done with one ───────────────────────────────────────────────

function Menu({ x, y, items, onLeave }: { x: number; y: number; items: ([string, () => void] | null)[]; onLeave: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [to, setTo] = useState({ left: x, top: y });
  useEffect(() => {
    const b = box.current!, r = b.getBoundingClientRect();
    setTo({ left: Math.max(8, Math.min(x, innerWidth - r.width - 8)), top: Math.max(8, Math.min(y, innerHeight - r.height - 8)) });
    b.querySelector("button")?.focus();
    const out = (e: Event) => { if (!b.contains(e.target as globalThis.Node)) onLeave(); };
    addEventListener("pointerdown", out, true); addEventListener("resize", onLeave); addEventListener("blur", onLeave);
    return () => { removeEventListener("pointerdown", out, true); removeEventListener("resize", onLeave); removeEventListener("blur", onLeave); };
  }, []);
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>("button")], i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape" || e.key === "Tab") onLeave();
    else if (e.key === "ArrowDown") all[(i + 1) % all.length]?.focus();
    else if (e.key === "ArrowUp") all[(i - 1 + all.length) % all.length]?.focus();
    else return;
    e.preventDefault(); e.stopPropagation();
  };
  return createPortal(<div ref={box} className="menu here" role="menu" style={to} onKeyDown={keys}>{items.map((it, i) => (it ? <button key={it[0]} role="menuitem" onClick={() => { onLeave(); it[1](); }}>{it[0]}</button> : <hr key={i} />))}</div>, document.body);
}

/** A text where it is, for the editor to go to it. */
export interface Spot { line: number; column: number; length: number }

const last = (f: string) => f.split("/").at(-1)!;

/** Where a text is, file by file. */
function Texts({ root, under, text, wide, onOpen, onWide }: { root: string; /** The folder of the app in front; "": there is none. */ under: string; text: string; wide: boolean; onOpen: (f: string, at: Spot) => void; onWide: (on: boolean) => void }) {
  const [got, setGot] = useState<{ of: string; found: Found[]; more: boolean } | null>(null);
  const [closed, setClosed] = useState(new Set<string>());
  const of = `${wide} ${text}`;
  useEffect(() => {
    let left = false;
    const t = setTimeout(() => get<{ found: Found[]; more: boolean }>("search", { root, under: wide ? "" : under, text }).then((r) => { if (!left) { setGot({ of, ...r }); setClosed(new Set()); } }, () => { if (!left) setGot({ of, found: [], more: false }); }), 180);
    return () => { left = true; clearTimeout(t); };
  }, [root, under, text, wide]);
  const times = got?.found.reduce((n, f) => n + f.count, 0) ?? 0;
  const line = (h: Hit) => <>{h.text.slice(0, h.at)}<mark>{h.text.slice(h.at, h.at + text.length)}</mark>{h.text.slice(h.at + text.length)}</>;
  return <>
    <li className="found" role="none"><span>{got?.of !== of ? "Looking in the text" : times ? `${got.more ? "More than " : ""}${plural(times, "line")} in ${plural(got.found.length, "file")}` : "Not in the text of any file"}</span>{under && <button className="link" onClick={() => onWide(!wide)}>{wide ? `Only in ${last(under)}` : "In all of it"}</button>}</li>
    {got?.found.map((f) => { const open = !closed.has(f.file); return <Fragment key={f.file}>
      <li role="none"><button role="treeitem" aria-expanded={open} style={at(0)} className="row" title={f.file} onClick={() => setClosed((c) => { const n = new Set(c); if (open) n.add(f.file); else n.delete(f.file); return n; })}><Fold /><Kind path={f.file} /><span>{last(f.file)}</span><small>{f.file.startsWith("apps/") ? f.file.split("/").slice(1, 2).join("/") : f.file.split("/").slice(0, -1).slice(0, 2).join("/")}</small><em>{f.count}</em></button></li>
      {open && f.hits.map((h) => <li role="none" key={h.line}><button role="treeitem" className="row hit" title={`${f.file}:${h.line}`} onClick={() => onOpen(f.file, { line: h.line, column: h.column, length: text.length })}><i>{h.line}</i><code>{line(h)}</code></button></li>)}
      {open && f.count > f.hits.length && <li className="empty">{f.count - f.hits.length} more in this file</li>}
    </Fragment>; })}
    {got?.more && <li className="empty">There is more: write more of it.</li>}
  </>;
}

/** What was looked for, and what was open: kept while another Loopar is looked at. */
const kept = new Map<string, { text: string; wide: boolean; open: Set<string> }>();

export function Tree({ root, listed, current, dirty, front, apps, live, waiting, onOpen, onPart, onNewApp, onPush, onSite, onGone, onChanged, onTrash, onAsk, onError }: {
  root: string; listed: Listed | null; current: string; dirty: Set<string>; /** The app what is asked is about. */ front: string; apps: AppInfo[]; live: string | null; waiting: Set<string>;
  onOpen: (f: string, at?: Spot) => void; /** Something of that app was pressed. */ onPart: (app: string) => void; onNewApp: () => void; onPush: (app: string) => void; onSite: (site: string) => void;
  /** A file, or a folder with its files, isn't where it was: `to`, where it is. */ onGone: (path: string, to?: string) => void; onChanged: () => void; onTrash: () => void; onAsk: (q: Question) => void; onError: (e: unknown) => void;
}) {
  const was = kept.get(root), box = useRef<HTMLDivElement>(null);
  const [filter, setFilter] = useState(was?.text ?? ""), [wide, setWide] = useState(was?.wide ?? true), [open, setOpen] = useState(() => was?.open ?? new Set(["apps"]));
  const [naming, setNaming] = useState<Naming | null>(null), [menu, setMenu] = useState<{ x: number; y: number; n: Node | null } | null>(null);
  useEffect(() => { kept.set(root, { text: filter, wide, open }); }, [root, filter, wide, open]);
  const tree = useMemo(() => listed && treeOf(listed), [listed]), files = listed?.files;
  // Of each folder, how many changed inside: an app says it.
  const changed = useMemo(() => { const n = new Map<string, number>(); for (const f of Object.keys(listed?.marks ?? {})) for (const d of above(f)) n.set(d, (n.get(d) ?? 0) + 1); return n; }, [listed]);
  const found = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q || !files) return null;
    const of = (f: string) => { const n = last(f).toLowerCase(); return n.startsWith(q) ? 0 : n.includes(q) ? 1 : 2; };
    return files.filter((f) => f.toLowerCase().includes(q)).sort((a, b) => of(a) - of(b) || a.length - b.length).slice(0, 40);
  }, [filter, files]);
  const spread = useCallback((dirs: string[]) => setOpen((o) => (dirs.every((d) => o.has(d)) ? o : new Set([...o, ...dirs]))), []);
  // The one in front is seen where it is.
  useEffect(() => { if (!current) return; spread(above(current)); const t = setTimeout(() => box.current?.querySelector(`[data-path="${CSS.escape(current)}"]`)?.scrollIntoView({ block: "nearest" }), 60); return () => clearTimeout(t); }, [current]);

  /** A new one goes in the folder that is pointed at, or beside the file. */
  const start = (n: Node | null, dir: boolean) => { const to = n ? (n.inside && !n.dim ? n.path : n.path.split("/").slice(0, -1).join("/")) : ""; setFilter(""); if (to) spread([...above(to), to]); setNaming({ in: to, dir }); };
  const named = async (name: string | null) => {
    const what = naming!;
    setNaming(null);
    if (!name) return;
    try {
      if (what.path) {
        const to = [...what.path.split("/").slice(0, -1), name].join("/");
        if ([...dirty].some((f) => f === what.path || f.startsWith(`${what.path}/`))) throw new Error("It has changes that aren't saved: save them first.");
        await post("move", { root, from: what.path, to });
        setOpen((o) => new Set([...o].map((d) => (d === what.path || d.startsWith(`${what.path}/`) ? to + d.slice(what.path!.length) : d))));
        onGone(what.path, to);
      } else {
        const p = what.in ? `${what.in}/${name}` : name;
        await post("make", { root, path: p, dir: what.dir });
        spread(what.dir ? [...above(p), p] : above(p));
        if (!what.dir) onOpen(p);
      }
      onChanged();
    } catch (e) { onError(e); }
  };
  const remove = (n: Node) => {
    const again = madeAgain(n.path), lose = [...dirty].filter((f) => f === n.path || f.startsWith(`${n.path}/`));
    onAsk({
      title: `Delete ${last(n.path)}`, yes: again ? "Delete for good" : "Delete",
      text: `${again ? `${n.path} isn't kept: a program makes it again.${/^(dist|build)$/.test(n.path) ? " In production it is what the server serves: until it is made again, its sites don't answer." : ""}` : `${n.path}${n.inside ? ", with all it has," : ""} goes to the trash of Studio, where it stays 30 days.`}${lose.length ? ` ${plural(lose.length, "file")} of it ${lose.length > 1 ? "have" : "has"} changes that aren't saved.` : ""}`,
      go: () => { void post("take-away", { root, path: n.path }).then(() => { onGone(n.path); onChanged(); }, onError); },
    });
  };
  const items = (n: Node | null): ([string, () => void] | null)[] => {
    const app = n ? appIn(n.path) : "", site = n && !n.dim ? /^sites\/([^/]+)$/.exec(n.path)?.[1] : "", own = app && apps.some((a) => a.name === app), kind = n ? kindOf(n.path) : "code";
    const still = !n || own || site || PLACE.test(n.path) && !/^packages\//.test(n.path) || kind === "data";
    return [
      ...(app && own ? [["See what changed", () => onPush(app)] as [string, () => void], null] : []), ...(site ? [["See the site", () => onSite(site)] as [string, () => void], null] : []),
      ...(n?.dim ? [] : [["New file", () => start(n, false)] as [string, () => void], ["New folder", () => start(n, true)] as [string, () => void], null]),
      ...(still || n!.dim ? [] : [["Rename", () => setNaming({ in: "", path: n!.path, dir: !!n!.inside })] as [string, () => void]]), ...(still ? [] : [["Delete", () => remove(n!)] as [string, () => void]]),
      ...(n ? [["Copy its path", () => { void navigator.clipboard.writeText(n.path); }] as [string, () => void]] : []),
    ].filter((it, i, all) => it || (i && i < all.length - 1 && all[i - 1])) as ([string, () => void] | null)[];
  };
  const s: Shared = {
    root, current, dirty, marks: listed?.marks ?? {}, changed, open, naming, front, live, waiting, apps: useMemo(() => new Map(apps.map((a) => [a.name, a])), [apps]),
    onOpen: (f) => { onPart(partOf(f)); onOpen(f); },
    onFlip: (n, on) => { setOpen((o) => { const next = new Set(o); if (on) next.add(n.path); else next.delete(n.path); return next; }); if (n.path !== "apps") onPart(partOf(n.path)); },
    onMenu: (e, n) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, n }); }, onName: (name) => void named(name), onNewApp,
  };
  const text = filter.trim(), under = front && front !== FRAMEWORK && front !== STUDIO ? `apps/${front}` : "";
  /** The one that has the keys, for F2 and the rest. */
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    const p = (document.activeElement as HTMLElement)?.dataset?.path;
    if (p && (e.key === "F2" || (e.key === "Backspace" && (e.metaKey || e.ctrlKey)) || e.key === "Delete")) {
      const dir = document.activeElement!.hasAttribute("aria-expanded"), n: Node = { name: last(p), path: p, inside: dir ? new Map() : null, dim: document.activeElement!.classList.contains("dim") }, can = items(n).find((it) => it?.[0] === (e.key === "F2" ? "Rename" : "Delete"));
      e.preventDefault();
      return can?.[1]();
    }
    walk(e);
  };
  return <div className="tree" ref={box} onKeyDown={keys}>
    <div className="tree-head"><input type="search" placeholder="Find a file or a text" aria-label="Find a file or a text" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && found?.[0]) { s.onOpen(found[0]); setFilter(""); } if (e.key === "Escape") setFilter(""); }} />
      <button aria-label="New file" title="New file" onClick={() => { const p = current && !filter ? { name: "", path: current, inside: null } : null; start(p, false); }}><Icon name="newFile" /></button>
      <button aria-label="Close all the folders" title="Close all the folders" onClick={() => setOpen(new Set())}><Icon name="shut" /></button>
      <button aria-label="Trash" title="What was deleted" onClick={onTrash}><Icon name="trash" /></button></div>
    <ul role="tree" aria-label="Files" onContextMenu={(e) => { if (e.target === e.currentTarget) s.onMenu(e, null as unknown as Node); }}>
      {naming && !naming.path && !naming.in && <li role="none"><NameBox was="" dir={naming.dir} depth={0} onName={s.onName} /></li>}
      {found ? found.map((f) => <li role="none" key={f}><File path={f} depth={0} name={last(f)} where={f.split("/").slice(0, -1).slice(f.startsWith("apps/") ? 1 : 0).join("/")} s={s} /></li>)
        : tree ? inOrder(tree).map((n) => <Branch key={n.path} node={n} depth={0} s={s} />) : <li className="empty">Reading the files</li>}
      {text.length > 1 && <Texts root={root} under={under} text={text} wide={wide || !under} onOpen={(f, spot) => { onPart(partOf(f)); onOpen(f, spot); }} onWide={setWide} />}
    </ul>
    {menu && <Menu x={menu.x} y={menu.y} items={items(menu.n)} onLeave={() => setMenu(null)} />}
  </div>;
}
