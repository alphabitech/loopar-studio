/** The files of a Loopar, and the editor. What has errors isn't kept: they are told, and it stays here as you wrote it. */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { get, plural, post, Refused, type AppInfo, type Listed } from "./api.ts";
import { shell } from "./shell.ts";
import type { Question } from "./dialogs.tsx";
import { Icon } from "./pieces.tsx";
import type { Issue } from "./monaco.ts";
import { Tabs } from "./tabs.tsx";
import { useWrap, Wrap } from "./wrap.tsx";
import { Tree, type Spot } from "./tree.tsx";

type Editor = typeof import("./monaco.ts");
let coming: Promise<Editor> | null = null;
let come: Editor | null = null;
export const editor = () => (coming ??= import("./monaco.ts").then(async (m) => { await m.ready; return (come = m); }));

/** What was open of a Loopar when another was chosen, with what isn't saved of it. */
interface Left { open: Open[]; now: string; texts: Map<string, string> }
const left = new Map<string, Left>();
/** Without saving, in the Loopars that aren't looked at. */
const unsaved = () => [...left.values()].some((l) => l.texts.size);

/** The site shows what is of the page by itself; the rest is read when the server starts. */
const onServer = (file: string) => /\.(ts|js|json)$/.test(file) && !/\/(client|test|elements)\//.test(file) && !file.startsWith("test/");

export interface Look { file: string; from: number; to: number; text: string; unsaved: boolean; errors?: string }
export interface Place { file: string; line: number; /** The text there, to be selected. */ spot?: Spot; /** So that the same place can be asked for twice. */ at: number }
const name = (f: string) => f.split("/").at(-1)!;
interface Open { path: string; hash: string | null; saved: string; why: string }

export function Code({ root, app, apps, live, waiting, locked, place, shown, slot, onShow, changed, stamp, up, onRestart, onPart, onNewApp, onPush, onSite, onTrash, onLook, onAsk, onError }: { root: string; /** The one what is asked is about. */ app: string; apps: AppInfo[]; live: string | null; waiting: Set<string>; /** It is in production. */ locked: boolean; place: Place | null; shown: boolean; /** Where its files are listed: under it, in the menu. */ slot: HTMLElement | null; onShow: () => void; /** How many files changed, to look at them again. */ changed: number; /** It changes when Studio wrote something. */ stamp: number; /** Its server is running. */ up: boolean; onRestart: () => void; onPart: (app: string) => void; onNewApp: () => void; onPush: (app: string) => void; onSite: (site: string) => void; onTrash: () => void; /** What is in front: the file, and what is selected of it. */ onLook: (look: Look | null) => void; /** Before losing something. */ onAsk: (q: Question) => void; onError: (e: unknown) => void }) {
  const [listed, setListed] = useState<Listed | null>(null);
  const [open, setOpen] = useState<Open[]>([]);
  const [now, setNow] = useState("");
  const [dirty, setDirty] = useState(new Set<string>());
  const [issues, setIssues] = useState<{ file: string; list: Issue[]; refused: string } | null>(null);
  const [state, setState] = useState("");
  /** Saved what only the server reads, and it read it already. */
  const [stale, setStale] = useState(false);
  const [selected, setSelected] = useState<{ from: number; to: number; text: string } | null>(null);
  const soon = useRef<ReturnType<typeof setTimeout>>(undefined);
  const selection = () => {
    const s = ed.current?.getSelection();
    if (!s || s.isEmpty()) return null;
    // Up to the start of a line, that line isn't of it.
    return { from: s.startLineNumber, to: s.endColumn === 1 && s.endLineNumber > s.startLineNumber ? s.endLineNumber - 1 : s.endLineNumber, text: ed.current.getModel().getValueInRange(s) };
  };
  const box = useRef<HTMLDivElement>(null), ed = useRef<any>(null), views = useRef(new Map<string, any>()), ready = useRef("");
  const cur = open.find((o) => o.path === now);

  const list = useCallback(() => { get<Listed>("files", { root }).then(setListed, onError); }, [root]);
  const seen = !!slot;
  useEffect(() => { if (seen) list(); }, [list, stamp, seen, changed]);
  // What is made or taken away out of here, a terminal or git, is seen on coming back.
  useEffect(() => { if (!seen) return; let at = Date.now(); const back = () => { if (Date.now() - at > 3000) { at = Date.now(); list(); } }; addEventListener("focus", back); return () => removeEventListener("focus", back); }, [seen, list]);
  // Where a name leads (⌘ and a click, F12).
  useEffect(() => {
    if (!shown) return;
    let left = false, leave = () => {};
    void editor().then((m) => { if (!left) { const on = m.onElsewhere((f, line) => void openFile(f, line)); leave = () => on.dispose(); } });
    return () => { left = true; leave(); };
  }, [shown]);
  // Its files are seen: the editor comes now, and not with the first of them.
  useEffect(() => { if (seen) void editor(); }, [seen]);

  const mark = (file: string, on: boolean) => setDirty((s) => { if (s.has(file) === on) return s; const n = new Set(s); if (on) n.add(file); else n.delete(file); return n; });

  const openFile = useCallback(async (file: string, line = 0, spot?: Spot) => {
    try {
      const m = await editor();
      let o = openNow.current.find((x) => x.path === file);
      if (!o) {
        const f = await get<{ path: string; content: string; hash: string; why: string }>("file", { root, path: file });
        o = { path: f.path, hash: f.hash, saved: f.content, why: f.why };
        add(m, o, f.content);
      }
      setNow(o.path);
      if (line) m.paintTo(m.modelOf(o.path, o.saved), line);
      if (line) setTimeout(() => { ed.current?.revealLineInCenter(line); if (spot) ed.current?.setSelection({ startLineNumber: line, endLineNumber: line, startColumn: spot.column, endColumn: spot.column + spot.length }); else ed.current?.setPosition({ lineNumber: line, column: 1 }); ed.current?.focus(); }, 60);
    } catch (e) { onError(e); }
  }, [root]);
  const openNow = useRef(open); openNow.current = open;
  function add(m: Editor, o: Open, text: string) {
    const model = m.modelOf(o.path, text);
    if (model.getValue() !== text) model.setValue(text);
    model.onDidChangeContent(() => mark(o.path, model.getValue() !== openNow.current.find((x) => x.path === o.path)?.saved));
    mark(o.path, text !== o.saved);
    setOpen((all) => (all.some((x) => x.path === o.path) ? all : [...all, o]));
  }
  // The files of another Loopar aren't its own: they are left as they were, and found again.
  useEffect(() => {
    const key = root, was = left.get(key);
    left.delete(key);
    if (was) void editor().then(async (m) => {
      for (const o of was.open) { const text = was.texts.get(o.path); if (text === undefined) await openFile(o.path); else add(m, o, text); }
      setNow((n) => (place ? n : was.now));
    });
    return () => {
      if (!come || !openNow.current.length) return;
      const texts = new Map<string, string>();
      for (const o of openNow.current) { const model = come.monaco.editor.getModel(come.uriOf(o.path)); if (dirtyNow.current.has(o.path) && model) texts.set(o.path, model.getValue()); }
      left.set(key, { open: openNow.current, now: nowRef.current, texts });
      ed.current?.dispose();
      for (const o of openNow.current) come.monaco.editor.getModel(come.uriOf(o.path))?.dispose();
    };
  }, []);

  useEffect(() => { if (place) void openFile(place.file, place.line, place.spot); }, [place, openFile]);

  // What Studio wrote meanwhile: a file that wasn't touched here follows; one that was, is yours until you decide.
  useEffect(() => {
    if (!stamp) return;
    void (async () => {
      const m = await editor();
      for (const o of openNow.current) {
        if (dirtyNow.current.has(o.path)) continue;
        try {
          const f = await get<{ content: string; hash: string }>("file", { root, path: o.path });
          if (f.hash === o.hash) continue;
          setOpen((all) => all.map((x) => (x.path === o.path ? { ...x, hash: f.hash, saved: f.content } : x)));
          openNow.current = openNow.current.map((x) => (x.path === o.path ? { ...x, hash: f.hash, saved: f.content } : x));
          m.modelOf(o.path, f.content).setValue(f.content);
        } catch { close([o.path]); }
      }
    })();
  }, [stamp]);
  const dirtyNow = useRef(dirty); dirtyNow.current = dirty;

  // One editor for all of them, that changes of file.
  useEffect(() => {
    if (!cur || !box.current) return;
    let left = false, leave = () => {};
    void (async () => {
      const m = await editor();
      if (left || !box.current) return;
      if (!ed.current) {
        ed.current = m.monaco.editor.create(box.current, { ...m.LOOK, automaticLayout: true, wordWrap: wrapNow.current ? "on" : "off" });
        ed.current.onDidChangeCursorSelection(() => { clearTimeout(soon.current); soon.current = setTimeout(() => setSelected(selection()), 120); });
      }
      const e = ed.current, model = m.modelOf(cur.path, cur.saved), before = e.getModel()?.uri.toString();
      if (before !== model.uri.toString()) {
        if (before) views.current.set(before, e.saveViewState());
        const view = views.current.get(model.uri.toString());
        m.paintTo(model, view?.cursorState[0]?.position.lineNumber);
        e.setModel(model);
        if (view) e.restoreViewState(view);
      }
      e.updateOptions({ readOnly: !!cur.why });
      setIssues(null);
      // Its types; and again when it imports something else.
      if (!m.typed(cur.path)) return;
      m.noTypes(); ready.current = "";
      let had = "";
      const bring = async () => {
        const text = model.getValue(), wants = m.importsOf(text);
        if (wants === had) return;
        had = wants;
        try { const use = await m.loadTypes(root, cur.path, text); if (left) return; use(); ready.current = cur.path; } catch { /* an older Loopar: its syntax is checked all the same */ }
      };
      void bring();
      let wait: ReturnType<typeof setTimeout>;
      const on = model.onDidChangeContent(() => { clearTimeout(wait); wait = setTimeout(bring, 900); });
      leave = () => { clearTimeout(wait); on.dispose(); };
    })();
    return () => { left = true; leave(); };
  }, [now, cur?.why, root]);

  const save = useCallback(async (sure = false) => {
    const o = openNow.current.find((x) => x.path === nowRef.current);
    if (!o || o.why || !dirtyNow.current.has(o.path)) return;
    // There, only what it is set with is changed: it may be what brings it back, or what takes it down.
    if (locked && !sure) return onAsk({ title: `Save ${name(o.path)}`, yes: "Save it", text: "This server is in production, and it uses this. How it is now stays in the trash, to put it back.", go: () => void save(true) });
    const m = await editor(), model = m.modelOf(o.path, o.saved), content = model.getValue();
    setState("Checking");
    try {
      let wrong = await m.errorsOf(model, ready.current === o.path);
      // Before refusing: with the types of what it is now, that may be newer than those the editor has.
      if (wrong.length && ready.current === o.path) {
        const use = await m.loadTypes(root, o.path, content).catch(() => null);
        if (use) { use(); await new Promise((r) => setTimeout(r, 60)); wrong = await m.errorsOf(model, true); }
      }
      if (wrong.length) { setIssues({ file: o.path, list: wrong, refused: `Not saved: it has ${plural(wrong.length, "error")}` }); setState(""); return; }
      setState("Saving");
      const { hash } = await post<{ hash: string }>("save", { root, path: o.path, content, hash: o.hash });
      setOpen((all) => all.map((x) => (x.path === o.path ? { ...x, hash, saved: content } : x)));
      mark(o.path, model.getValue() !== content);
      setIssues(null);
      if (onServer(o.path)) setStale(true);
      setState("Saved");
      setTimeout(() => setState((s) => (s === "Saved" ? "" : s)), 1500);
      list();
    } catch (e) {
      setState("");
      if (e instanceof Refused && ["WRONG", "MOVED"].includes(e.code)) setIssues({ file: o.path, list: [], refused: `Not saved: ${e.message}` }); else onError(e);
    }
  }, [root, locked]);
  const nowRef = useRef(now); nowRef.current = now;
  useEffect(() => {
    if (!shown) return;
    const key = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") { e.preventDefault(); void save(); } };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, [shown, save]);
  useEffect(() => { const ask = (e: BeforeUnloadEvent) => { if (dirtyNow.current.size || unsaved()) e.preventDefault(); }; addEventListener("beforeunload", ask); return () => removeEventListener("beforeunload", ask); }, []);

  function close(files: string[]) {
    const rest = openNow.current.filter((o) => !files.includes(o.path));
    setOpen((all) => all.filter((o) => !files.includes(o.path)));
    if (files.includes(nowRef.current)) setNow(rest.at(-1)?.path ?? "");
    for (const f of files) mark(f, false);
    void editor().then((m) => { for (const f of files) m.monaco.editor.getModel(m.uriOf(f))?.dispose(); });
  }
  /** Those that were open of what was moved, or taken away. */
  function gone(path: string, to?: string) {
    const all = openNow.current.map((o) => o.path).filter((f) => f === path || f.startsWith(`${path}/`)), front = nowRef.current;
    if (!all.length) return;
    close(all);
    if (to) void (async () => { for (const f of all) await openFile(to + f.slice(path.length)); if (all.includes(front)) setNow(to + front.slice(path.length)); else setNow(front); })();
  }
  /** One is closed; several, or what isn't saved, is asked first. */
  function closing(files: string[]) {
    const lose = files.filter((f) => dirty.has(f)).map(name), all = files.length === open.length;
    if (files.length === 1 && !lose.length) return close(files);
    const lost = lose.length ? `${lose.join(", ")} ${lose.length > 1 ? "have" : "has"} changes that aren't saved, and they are lost.` : "";
    onAsk({
      title: files.length === 1 ? `Close ${name(files[0]!)}` : `Close ${files.length} files`, yes: lose.length ? "Close without saving" : files.length > 1 ? "Close them" : "Close",
      text: lost || (all ? "All that are open. What was saved stays saved." : files.map(name).join(", ")), go: () => close(files),
      ...(all && files.length > 1 && now ? { or: { yes: `Leave ${name(now)}`, go: () => close(files.filter((f) => f !== now)) } } : {}),
    });
  }

  /** As it is on disk: what was written here goes. */
  async function reload(file: string) {
    try {
      const m = await editor(), f = await get<{ content: string; hash: string }>("file", { root, path: file });
      openNow.current = openNow.current.map((x) => (x.path === file ? { ...x, hash: f.hash, saved: f.content } : x));
      setOpen(openNow.current);
      m.modelOf(file, f.content).setValue(f.content);
      mark(file, false);
      setIssues(null);
    } catch (e) { onError(e); }
  }

  // For the app of the Mac (app/main.m): before it closes, and its Close File.
  useEffect(() => { shell.studioUnsaved = () => dirtyNow.current.size + [...left.values()].reduce((n, l) => n + l.texts.size, 0); return () => { shell.studioUnsaved = () => [...left.values()].reduce((n, l) => n + l.texts.size, 0); }; }, []);
  useEffect(() => { if (!shown) return; shell.studioCloseFile = () => !!nowRef.current && (closing([nowRef.current]), true); return () => { shell.studioCloseFile = undefined; }; });

  // What is in front goes with what is asked.
  useEffect(() => { setSelected(null); }, [now]);
  /** What the editor says of it, with each line: what isn't saved can't be read from the disk. */
  const told = ({ refused, list }: NonNullable<typeof issues>) => { const model = ed.current?.getModel(); return [refused, ...list.slice(0, 20).map((i) => `Line ${i.line}: ${i.message}${model && i.line <= model.getLineCount() ? `\n  ${model.getLineContent(i.line).trim().slice(0, 300)}` : ""}`)].join("\n"); };
  useEffect(() => { onLook(cur ? { file: cur.path, from: selected?.from ?? 0, to: selected?.to ?? 0, text: selected?.text ?? "", unsaved: dirty.has(cur.path), errors: issues?.file === cur.path ? told(issues) : undefined } : null); }, [cur?.path, selected, cur && dirty.has(cur.path), issues]);
  useEffect(() => () => onLook(null), []);

  const wraps = useWrap(), wrapNow = useRef(wraps); wrapNow.current = wraps;
  useEffect(() => { ed.current?.updateOptions({ wordWrap: wraps ? "on" : "off" }); }, [wraps]);

  return <div className="code">
    {slot && createPortal(<Tree root={root} listed={listed} current={now} dirty={dirty} front={app} apps={apps} live={live} waiting={waiting} onOpen={(f, at) => { onShow(); void openFile(f, at?.line, at); }} onPart={onPart} onNewApp={onNewApp} onPush={onPush} onSite={onSite} onGone={gone} onChanged={list} onTrash={onTrash} onAsk={onAsk} onError={onError} />, slot)}
    <section>
      {open.length > 0 && <header className="opened"><Tabs files={open.map((o) => o.path)} now={now} dirty={dirty} onShow={setNow} onClose={closing} />
        <Wrap />
        {cur && !cur.why && <button className="yes small" disabled={!dirty.has(cur.path) || !!state} onClick={() => void save()}>{state || "Save"}</button>}</header>}
      {cur?.why && <p className="note">Only to be read. {cur.why}</p>}
      {/* That class has the colors of the editor: its menus are put here, out of it. */}
      <div className="editor monaco-component" ref={box} hidden={!cur} />
      {!cur && <div className="nothing"><p>Choose a file, or press a file name in the conversation.</p></div>}
      {stale && up && <p className="note">What you saved is of the server, that uses it when it starts again. <button className="link" onClick={() => { setStale(false); onRestart(); }}>Restart it</button></p>}
      {issues && issues.file === now && <div className="issues"><header><b className="bad">{issues.refused}</b>{/changed since/.test(issues.refused) && <button className="link" onClick={() => void reload(issues.file)}>Take the one on disk</button>}<button aria-label="Close" onClick={() => setIssues(null)}><Icon name="close" /></button></header>
        <ul>{issues.list.slice(0, 50).map((i, k) => <li key={k}><button onClick={() => { ed.current?.revealLineInCenter(i.line); ed.current?.setPosition({ lineNumber: i.line, column: i.column }); ed.current?.focus(); }}><time>{i.line}</time>{i.message}</button></li>)}</ul></div>}
    </section>
  </div>;
}

/** Two versions of a file, side by side when there is room. */
export function Diff({ path, before, after }: { path: string; before: string | null; after: string }) {
  const box = useRef<HTMLDivElement>(null), wraps = useWrap(), wrapNow = useRef(wraps), shown = useRef<{ updateOptions(o: object): void } | null>(null);
  wrapNow.current = wraps;
  const long = (yes: boolean) => ({ wordWrap: yes ? "on" as const : "off" as const, diffWordWrap: yes ? "on" as const : "off" as const });
  useEffect(() => { shown.current?.updateOptions(long(wraps)); }, [wraps]);
  useEffect(() => {
    let gone = false, close = () => {};
    void editor().then((m) => {
      if (gone || !box.current) return;
      const lang = m.KIND[path.split(".").at(-1)!] ?? "plaintext";
      // By another address: they aren't the file that is being edited, nor are they judged.
      const [a, b] = [before ?? "", after].map((text, i) => m.monaco.editor.createModel(text, lang, m.monaco.Uri.parse(`inmemory://diff${i}/${Math.random()}/${path}`)));
      const look = { ...m.LOOK, readOnly: true, automaticLayout: true, ...long(wrapNow.current) };
      // A new one has nothing to be next to.
      const e = before === null ? m.monaco.editor.create(box.current, { ...look, model: b! }) : m.monaco.editor.createDiffEditor(box.current, { ...look, renderSideBySide: true, useInlineViewWhenSpaceIsLimited: true, renderSideBySideInlineBreakpoint: 900, hideUnchangedRegions: { enabled: true }, renderOverviewRuler: false });
      if ("setModel" in e && before !== null) (e as import("monaco-editor/editor").editor.IStandaloneDiffEditor).setModel({ original: a!, modified: b! });
      shown.current = e;
      close = () => { shown.current = null; e.dispose(); a!.dispose(); b!.dispose(); };
    });
    return () => { gone = true; close(); };
  }, [path, before, after]);
  return <div className="editor monaco-component" ref={box} />;
}
