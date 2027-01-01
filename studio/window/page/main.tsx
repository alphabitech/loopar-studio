import "./app.css";
import { StrictMode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ago, FRAMEWORK, get, MACHINE, STUDIO, money, nameOf, plural, post, Refused, type AppInfo, type Brief, type Command, type Loopar, type State, type Turn } from "./api.ts";
import { Code, type Look, type Place } from "./code.tsx";
import { Another, Trash, Sure, type Question } from "./dialogs.tsx";
import { Settings, type SettingsTab } from "./settings.tsx";
import { History, Row, titleOf } from "./history.tsx";
import { Log, Preview, Proposal, Push, Server } from "./panels.tsx";
import { Diamond, Icon, Logo, Splitter, keep, kept } from "./pieces.tsx";
import { reconnect } from "./shell.ts";
import { AttachButton, Given, useAttach, useDrop } from "./attach.tsx";
import { Terminals } from "./terminals.tsx";
import { linesOf, askedOf, Thread, type Doing } from "./thread.tsx";
import { partOf } from "../../lib/kinds.ts";
import { Kind, type Spot } from "./tree.tsx";
import { flipWrap } from "./wrap.tsx";

/** The commands that are for a whole Loopar. */
const OF_LOOPAR = ["/new", "/update", "/start", "/restart", "/stop"];
type Tab = "site" | "code" | "proposal" | "push" | "log" | "server";
const TABS = { site: "globe", code: "code", proposal: "compareTab", push: "branch", log: "lines", server: "server" } as const;

/** Asked again and again while the page is looked at. */
function useEvery(fn: () => void, ms: number, on = true) {
  const now = useRef(fn); now.current = fn;
  useEffect(() => {
    if (!on) return;
    now.current();
    const t = setInterval(() => { if (!document.hidden) now.current(); }, ms);
    const back = () => { if (!document.hidden) now.current(); };
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [ms, on]);
}

// ─── the left ────────────────────────────────────────────────────────────────

const serverWord = (l: Loopar) => (l.gone ? "not there" : l.busy || (l.server?.status === "online" ? "" : l.server?.status === "errored" ? "it fails" : "stopped"));

const KEY = /Mac/.test(navigator.platform) ? "⌘" : "Ctrl+";
/** Folds or unfolds a panel; folded, what is under way in it is still seen. */
function Fold({ side, folded, kind, onFold }: { side: "left" | "right"; folded: boolean; kind?: "live" | "waits"; onFold: () => void }) {
  const what = `${folded ? "Show" : "Hide"} the ${side === "left" ? "menu" : "conversation"}`;
  return <button className="fold-panel" aria-expanded={!folded} aria-label={what} title={`${what} (${side === "left" ? `${KEY}B` : `${KEY}J`})`} onClick={onFold}><Icon name={side} />{folded && kind && <Diamond kind={kind} />}</button>;
}

function Side({ folded, onFold, state, root, spread, onSpread, onSlot, onPick, onName, onAnother }: { folded: boolean; onFold: () => void; state: State; root: string; /** The folder of the one that is open is seen. */ spread: boolean; onSpread: () => void; onSlot: (e: HTMLElement | null) => void; onPick: (root: string) => void; onName: (root: string) => void; onAnother: () => void }) {
  return <aside className="left" inert={folded}>
    <header><h1><Logo /><span>Loopar Studio</span></h1><Fold side="left" folded={false} onFold={onFold} /></header>
    <nav aria-label="Loopars and their files">{state.loopars.map((l) => { const on = l.path === root, open = on && spread && !l.gone; return <section key={l.path}>
      <div className={`loopar ${on ? "on" : ""}`}>
        <button className="loopar-fold" aria-label={`${open ? "Collapse" : "Expand"} ${l.name}`} title={`${open ? "Collapse" : "Expand"} ${l.name}`} aria-expanded={open} onClick={() => (on ? onSpread() : onPick(l.path))}><Icon name="chevron" /></button>
        <button className="loopar-name" title={`${l.folder}${l.studio ? "\nLoopar Studio itself" : l.coreShut ? `\n${l.coreShut}` : ""}`} onClick={() => onName(l.path)}><i className={`lamp ${l.studio ? "off" : l.busy ? "busy" : l.server?.status ?? "off"}`} /><span>{l.name}</span>{l.mode === "production" && !l.studio && <small className="is">production</small>}<small>{l.studio ? (l.gone ? "gone" : "itself") : serverWord(l) || (l.port && `:${l.port}`)}</small></button>
      </div>
      {open && <div className="explorer" ref={onSlot} />}
    </section>; })}
      <button className="quiet" onClick={onAnother}><Icon name="plus" />Another Loopar</button>
    </nav>
  </aside>;
}

// ─── what is written ─────────────────────────────────────────────────────────

/** Whether another model reviews, in this conversation: a small eye below what is written, lit when it does, and the rest behind it. */
function Eye({ reviewer, on, busy, onTurn, onChoose }: { /** Or "". */ reviewer: string; on: boolean; busy: boolean; onTurn: () => void; onChoose: () => void }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener("pointerdown", away); addEventListener("keydown", away);
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", away); };
  }, [open]);
  const what = on ? `${reviewer} reviews in this conversation` : "Review: off";
  return <div className="eye" ref={box}>
    <button type="button" className={`tool ${on ? "lit" : ""}`} aria-label={what} title={what} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="eye" /></button>
    {open && <div className="card">
      {reviewer ? <><label><input type="checkbox" checked={on} disabled={busy} onChange={onTurn} /><span>Review in this conversation</span></label>
        <p><b>{reviewer}</b> looks once at what is proposed, before you see it. What it proves with a test it corrects; the rest are notes.</p></>
        : <p>Another model can look at what is proposed, before you see it. Nobody is chosen yet.</p>}
      <button type="button" className="link" onClick={() => { setOpen(false); onChoose(); }}>{reviewer ? "Change who reviews" : "Choose who reviews"}</button>
    </div>}
  </div>;
}

function Composer({ eye, usual, models, using, onUse, root, attach, look, onDrop, commands, hint, busy, draft, setDraft, onSend }: { /** The review, on or off. */ eye: ReactNode; /** The model of a new conversation. */ usual: string; models: State["models"]; /** The model of this conversation. */ using: string; onUse: (id: string) => void; root: string; attach: ReturnType<typeof useAttach>; look: Look | null; onDrop: () => void; commands: Command[]; hint: string; busy: boolean; draft: string; setDraft: (t: string) => void; onSend: (text: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [at, setAt] = useState(0);
  const [shut, setShut] = useState(false);
  const found = !shut && /^\/\S*$/.test(draft) ? commands.filter(([c]) => c.startsWith(draft)) : [];
  // As tall as what is written, up to a part of the window: only then it scrolls.
  const fit = () => { const b = box.current; if (!b) return; const most = Math.max(120, Math.round(innerHeight * .4)); b.style.height = "0"; const tall = b.scrollHeight; b.style.height = `${Math.min(most, tall)}px`; b.style.overflowY = tall > most ? "auto" : "hidden"; };
  useLayoutEffect(fit, [draft]);
  useEffect(() => { let wide = 0; const o = new ResizeObserver(([e]) => { const w = Math.round(e!.contentRect.width); if (w !== wide) { wide = w; fit(); } }); o.observe(box.current!); addEventListener("resize", fit); return () => { o.disconnect(); removeEventListener("resize", fit); }; }, []);
  useEffect(() => { setAt(0); if (!draft.startsWith("/")) setShut(false); }, [draft]);
  const take = (c: string) => { setDraft(`${c} `); box.current?.focus(); };
  const ready = (!!draft.trim() || attach.files.length > 0) && !busy && !attach.reading;
  const send = () => { if (ready) onSend(draft); };
  return <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
    {found.length > 0 && <ul className="commands" role="listbox">{found.map(([c, what], i) => <li key={c} role="option" aria-selected={i === at}><button type="button" onMouseDown={(e) => { e.preventDefault(); take(c); }}><b>{c}</b><span>{what}</span></button></li>)}</ul>}
    {using !== usual && models.some((m) => m.id === using) && models.some((m) => m.id === usual) && <p className="only"><span>{models.find((m) => m.id === using)!.label} works only in this conversation.</span><button type="button" className="link" disabled={busy} onClick={() => onUse(usual)}>Back to {models.find((m) => m.id === usual)!.label}</button></p>}
    {look && <div className="front"><p className="with" title={`${look.file}\nIt goes with what you ask`}><Kind path={look.file} /><span>{look.file.split("/").at(-1)}{linesOf(look)}</span><button type="button" aria-label="Ask without it" title="Ask without it" onClick={onDrop}><Icon name="close" /></button></p></div>}
    {(attach.files.length > 0 || attach.reading) && <Given files={attach.files} root={root} reading={attach.reading} onDrop={attach.drop} />}
    <textarea ref={box} onPaste={(e) => { if (e.clipboardData.files.length && !busy) { e.preventDefault(); void attach.add([...e.clipboardData.files]); } }} rows={1} value={draft} placeholder={hint} aria-label="Say what to do" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => {
      if (e.nativeEvent.isComposing) return;
      if (found.length && e.key === "Escape") { e.preventDefault(); setShut(true); }
      else if (found.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setAt((i) => (i + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length); }
      else if (found.length && (e.key === "Tab" || e.key === "Enter") && found[at]![0] !== draft) { e.preventDefault(); take(found[at]![0]); }
      else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
    }} />
    <div className="under"><AttachButton disabled={busy} onPick={(f) => { void attach.add(f); box.current?.focus(); }} /><button type="button" className="tool" aria-pressed={found.length > 0} title="What it can do: check it, repair it…" disabled={busy || (!!draft && !draft.startsWith("/"))} onClick={() => { setShut(false); setDraft(found.length ? "" : "/"); box.current?.focus(); }}>/<span className="word"> Commands</span></button>{eye}<span className="space" />{models.length > 1 && <label className="works" title="The model that works in this conversation. The one of new conversations is in Settings"><select className="using" aria-label="The model that works in this conversation" value={using} disabled={busy} onChange={(e) => onUse(e.target.value)}>{models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>}<button className="yes" aria-label="Send" disabled={!ready}><Icon name="send" /></button></div>
  </form>;
}

// ─── before anything is asked ────────────────────────────────────────────────

function Past({ list, name, file, onOpen, onAll }: { list: Brief[]; name: string; file?: string; onOpen: (id: string) => void; onAll?: () => void }) {
  if (!list.length) return null;
  return <><h4>{name}</h4><ul className="past">{list.slice(0, 6).map((b) => <Row key={b.id} b={b} file={file} onOpen={onOpen} />)}</ul>{onAll && list.length > 6 && <button className="link" onClick={onAll}>See all {list.length}</button>}</>;
}

function AppHome({ folder, production, shut, onBuild, app, file, info, brief, commands, onAsk, onPush, onOpen, onAll }: { folder: string; production: boolean; /** Why the framework isn't changed here. */ shut: string; onBuild: () => void; app: string; file: string; onAll: () => void; info?: AppInfo; brief: Brief[]; commands: Command[]; onAsk: (c: string) => void; onPush: () => void; onOpen: (id: string) => void }) {
  const mine = commands.filter(([c, , inner]) => (app === STUDIO ? c === "/analyze" : !OF_LOOPAR.includes(c) && (!inner || app === FRAMEWORK)));
  return <div className="home">
    <h2>{app === FRAMEWORK ? "The framework" : app === STUDIO ? "Loopar Studio" : app}</h2>
    <p>{app === FRAMEWORK ? `Of the Loopar in ${folder}${info?.branch ? `, branch ${info.branch}` : ""}. ${shut || "What changes here reaches every app of it; the other Loopars take it once it is pushed and they are brought up to date."}` : app === STUDIO ? "What you are using is a copy: what changes here is used once it is built." : [info?.version && `Version ${info.version}`, info?.git ? (info.changed ? `${plural(info.changed, "file")} changed` : "nothing to commit") : "without a repository"].filter(Boolean).join(", ")}</p>
    <ul className="starts">{mine.map(([c, what]) => <li key={c}><button onClick={() => onAsk(c)}><b>{c}</b><span>{what}</span></button></li>)}{info?.git && !production && <li><button onClick={onPush}><b>Push</b><span>See what changed, commit it and push it</span></button></li>}{app === STUDIO && <li><button onClick={onBuild}><b>Build</b><span>Make the Studio you use from this folder; then close it and open it again</span></button></li>}</ul>
    {file && <Past name={`About ${file.split("/").at(-1)}`} file={file} list={brief.filter((b) => file in b.files)} onOpen={onOpen} onAll={onAll} />}
    <Past name="Before" list={file ? brief.filter((b) => !(file in b.files)) : brief} onOpen={onOpen} onAll={onAll} />
  </div>;
}

function LooparHome({ l, onStanding, brief, machine, onAsk, onOpen, onAll, onForget }: { l: Loopar; onStanding: () => void; onAll: () => void; brief: Brief[]; machine: ReactNode; onAsk: (c: string) => void; onOpen: (id: string) => void; onForget: () => void }) {
  if (l.gone) return <div className="home"><h2>{l.name}</h2><p>{l.folder} isn't there any more. If it was moved, add it where it is now.</p><div className="acts"><button onClick={onForget}>Take it off the list</button></div></div>;
  return <div className="home">
    <h2>{l.name}</h2>
    <p>{[l.folder, l.version && `Loopar ${l.version}`, l.mode === "production" ? "in production" : ""].filter(Boolean).join(", ")}{l.locked ? ". It is looked into and brought back from here; its code is changed where it is developed." : ""}</p>
    <ul className="starts">{l.locked ? <li><button onClick={() => onAsk("/repair ")}><b>/repair</b><span>Find why it doesn't work, and what brings it back</span></button></li> : <li><button onClick={() => onAsk("/new ")}><b>New app</b><span>Say what it is for, and see its plan first</span></button></li>}<li><button onClick={onStanding}><b>State</b><span>Its libraries, its build, and the database of each site</span></button></li><li><button onClick={() => onAsk("/update")}><b>Bring it up to date</b><span>{l.behind ? `${plural(l.behind, "new commit")} of Loopar` : "See if there is something new of Loopar"}</span></button></li></ul>
    {machine}
    <Past name="Before" list={brief} onOpen={onOpen} onAll={onAll} />
  </div>;
}

// ─── all together ────────────────────────────────────────────────────────────

function App() {
  const [state, setState] = useState<State | null>(null);
  const [root, setRoot] = useState<string>(() => decodeURIComponent(location.hash.slice(1)) || kept("root", ""));
  const [app, setApp] = useState<string>(() => (location.hash.length > 1 ? "" : kept("app", "")));
  // Where it was opened is only for the first time: loaded again, it is where it was left.
  useEffect(() => { if (location.hash) history.replaceState(null, "", "/"); }, []);
  const [apps, setApps] = useState<{ of: string; apps: AppInfo[]; sessions: Brief[] }>({ of: "", apps: [], sessions: [] });
  const [open, setOpen] = useState<{ root: string; id: string } | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [tab, setTab] = useState<Tab>(kept("tab", "site"));
  const [file, setFile] = useState("");
  const [place, setPlace] = useState<Place | null>(null);
  /** What is being written in each conversation, and in a new one of each Loopar: it is there when you come back. */
  const [drafts, setDrafts] = useState<Record<string, string>>(() => kept("drafts", {})), fresh = `${root} new`, writing = open ? `${open.root} ${open.id}` : fresh, draft = drafts[writing] ?? "";
  const write = (key: string, to: string | ((was: string) => string)) => setDrafts((all) => { const { [key]: was = "", ...rest } = all, next = typeof to === "string" ? to : to(was); return next ? { ...rest, [key]: next } : rest; });
  const setDraft = (to: string | ((was: string) => string)) => write(writing, to);
  useEffect(() => { const t = setTimeout(() => keep("drafts", Object.fromEntries(Object.entries(drafts).slice(-40))), 300); return () => clearTimeout(t); }, [drafts]);
  /** The model you chose for what comes next in one of them. */
  const [uses, setUses] = useState<Record<string, string>>({}), use = uses[writing];
  /** The same, if another one reviews it. */
  const [reviews, setReviews] = useState<Record<string, boolean>>({}), review = reviews[writing];
  const [dialog, setDialog] = useState<SettingsTab | "another" | "trash" | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [told, setTold] = useState<{ text: string; bad: boolean } | null>(null);
  const [lost, setLost] = useState("");
  /** Studio wrote something: what shows files or the site looks again. */
  const [stamp, setStamp] = useState(0);
  const [sending, setSending] = useState(false);
  /** The folder of the one that is open, under it. */
  const [spread, setSpread] = useState<boolean>(kept("spread", true));
  /** The repository whose changes are looked at. */
  const [repo, setRepo] = useState("");
  /** How the project stands was asked for. */
  const [see, setSee] = useState(0);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  /** The file in front, that goes with what is asked; `alone`, it doesn't. */
  const [inFront, setInFront] = useState<Look | null>(null);
  const [alone, setAlone] = useState(false);
  useEffect(() => setAlone(false), [inFront?.file]);
  const [past, setPast] = useState(false);
  /** The conversation was opened from the history: that is where back goes. */
  const [fromPast, setFromPast] = useState(false);
  const [folded, setFolded] = useState<{ left: boolean; right: boolean }>(kept("folded", { left: false, right: false }));
  const fold = (side: "left" | "right", on?: boolean) => setFolded((f) => ({ ...f, [side]: on ?? !f[side] }));
  useEffect(() => keep("folded", folded), [folded]);
  /** Its terminals are there from the first time they are opened. */
  const [terms, setTerms] = useState<boolean>(kept("terms", false));
  /** The site that was asked to be seen. */
  const [want, setWant] = useState<{ name: string; at: number } | null>(null);
  /** The terminal that was opened for a command. */
  const [term, setTerm] = useState<{ id: string; at: number } | null>(null);
  const [fullTerms, setFullTerms] = useState(false);
  useEffect(() => { keep("terms", terms); if (!terms) setFullTerms(false); }, [terms]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.metaKey && !e.altKey && e.code === "Backquote") { e.preventDefault(); e.stopPropagation(); if (e.shiftKey) { setTerms(true); setFullTerms((f) => !f); } else setTerms((t) => !t); return; }
      // In a terminal, what goes with Ctrl or Alt is for what runs in it.
      if (!e.metaKey && (e.target as HTMLElement).closest?.(".term")) return;
      // The text everywhere; without Shift, the editor looks for it in its file.
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === "f") {
        e.preventDefault(); e.stopPropagation(); fold("left", false); setSpread(true);
        setTimeout(() => { const box = document.querySelector<HTMLInputElement>(".tree input"); box?.focus(); box?.select(); }, 80);
        return;
      }
      const side = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey ? ({ b: "left", j: "right" } as const)[e.key.toLowerCase()] : undefined;
      // By its place: with Alt, a Mac writes another letter.
      if (!side && !(e.altKey && !e.metaKey && !e.ctrlKey && e.code === "KeyZ")) return;
      e.preventDefault(); e.stopPropagation();
      if (side) fold(side); else flipWrap();
    };
    // Before the editor, that has its own use for them.
    addEventListener("keydown", key, true);
    return () => removeEventListener("keydown", key, true);
  }, []);

  const say = useCallback((e: unknown) => {
    const text = e instanceof Error ? e.message : String(e), code = e instanceof Refused ? e.code : "";
    if (code === "GONE" || code === "CLOSED") setLost(text);
    else if (code === "MODEL") setDialog("Models");
    else setTold({ text, bad: e instanceof Error });
  }, []);
  useEffect(() => { if (!told) return; const t = setTimeout(() => setTold(null), told.bad ? 9000 : 3500); return () => clearTimeout(t); }, [told]);

  const loadState = useCallback(() => get<State>("state").then((s) => { setLost(""); setState(s); }, say), [say]);
  useEvery(() => void loadState(), 2500);
  // Behind other windows too: while it is open, its server stays.
  useEffect(() => { const t = setInterval(() => void loadState(), 240_000); return () => clearInterval(t); }, [loadState]);
  const l = state?.loopars.find((x) => x.path === root) ?? null;
  useEffect(() => { if (state && !l) { setRoot(state.loopars[0]?.path ?? ""); setApp(""); } }, [state, l]);
  useEffect(() => { keep("root", root); keep("app", app); keep("tab", tab); keep("spread", spread); }, [root, app, tab, spread]);

  const loadApps = useCallback(() => { if (root) get<{ apps: AppInfo[]; sessions: Brief[] }>("apps", { root }).then((r) => setApps({ of: root, ...r }), () => {}); }, [root]);
  useEvery(loadApps, 15000, !!root);
  useEffect(loadApps, [loadApps, stamp]);
  const here = apps.of === root ? apps : { of: root, apps: [], sessions: [] };
  useEffect(() => { if (here.apps.length && app && !here.apps.some((a) => a.name === app)) setApp(""); }, [here.apps, app]);

  useEffect(() => { if (l?.studio && !app) setApp(STUDIO); }, [l, app]);

  // ─ the conversation that is open
  const last = turns.at(-1) ?? null;
  const attach = useAttach(root, writing, say), carryFiles = useRef(attach.carry);
  carryFiles.current = attach.carry;
  const carry = useCallback((from: string, to: string) => { setDrafts((all) => { if (!all[from]) return all; const { [from]: was, ...rest } = all; return { ...rest, [to]: rest[to] ? `${rest[to]}\n${was}` : was! }; }); carryFiles.current(from, to); }, []);
  const read = useCallback(async () => {
    if (!open) return;
    try {
      const t = await get<Turn[]>("thread", open), end = t.at(-1);
      // It went on by itself, where it is made.
      if (end?.next) { carry(`${open.root} ${open.id}`, `${open.root} ${end.next}`); if (end.command) setStamp((n) => n + 1); setOpen({ root: open.root, id: end.next }); return; }
      // It went on while another was looked at: what was being written comes with it.
      for (const x of t) if (x.id !== open.id) carry(`${open.root} ${x.id}`, `${open.root} ${open.id}`);
      setTurns((was) => {
        const before = was.at(-1);
        if (end && before?.id === end.id && before.status === "running" && end.status !== "running") { setTimeout(() => ended(end)); }
        return t;
      });
    } catch (e) { say(e); }
  }, [open, say]);
  useEffect(() => { if (!open) setTurns([]); else void read(); }, [open, read]);
  useEvery(() => void read(), 600, !!open && (last?.status === "running" || last?.command?.state === "running"));
  // The app is that of what is being done.
  useEffect(() => { if (last?.app) setApp(last.app); }, [last?.id]);
  // Between one piece of work and the one that follows it.
  useEffect(() => { if (open && last && last.id !== open.id) void read(); }, [open, last, read]);

  function ended(t: Turn) {
    if (t.applied || ["build", "install", "update-now"].includes(t.task)) setStamp((n) => n + 1);
    void loadApps(); void loadState();
    if (t.diffs?.length && t.waits && !t.applied) { setFile(t.diffs[0]!.path); setTab("proposal"); }
    else if (t.applied) setTab((x) => (x === "proposal" ? "site" : x));
  }

  // What was left under way, or waiting for you, when an app is chosen.
  const chosen = useRef("");
  useEffect(() => {
    const key = `${root} ${app}`;
    if (apps.of !== root || chosen.current === key) return;
    chosen.current = key;
    const live = apps.sessions.find((s) => s.status === "running");
    if (live && (!app || live.app === app)) setOpen({ root, id: live.id });
  }, [apps, root, app]);

  const dropping = useDrop(!!l && !l.gone && !past && open?.root !== MACHINE && !sending && last?.status !== "running", (f) => void attach.add(f));
  const pick = (r: string, a: string, spread = true) => { setRoot(r); setApp(a); setRepo(""); setSpread(spread); setOpen(null); setPast(false); setPlace(null); chosen.current = ""; if (tab === "proposal") setTab("site"); };
  const went = (r: string, t: Turn) => { setUses(({ [writing]: _, ...rest }) => rest); setReviews(({ [writing]: _, ...rest }) => rest); setTurns((all) => [...all, t]); setOpen({ root: r, id: t.id }); if (r === root && t.app && t.app !== app) setApp(t.app); void loadApps(); };
  const send = async (text: string, whole = false, picture?: string) => {
    const turn = /^\/(start|stop|restart)\s*$/.exec(text);
    if (turn) { setDraft(""); return power(turn[1]!); }
    setSending(true);
    try { const t = await post<Turn>("ask", { root, app, text, use, review, session: open?.root === root ? open.id : undefined, look: whole ? null : look, picture, attached: whole ? undefined : attach.files.map((f) => f.id) }); if (!whole) attach.clear(); setPast(false); if (!open) setTurns([]); setDraft(""); went(root, t); }
    catch (e) { say(e); }
    setSending(false);
  };
  const power = async (what: string) => { try { const p = post("power", { root, what }); setTimeout(loadState, 150); await p; setTold({ text: { start: "It is running", stop: "It is stopped", restart: "It is running again" }[what]!, bad: false }); if (what !== "stop") setStamp((n) => n + 1); } catch (e) { say(e); } void loadState(); };
  // What takes its sites down asks first, as in the terminal.
  const asking = (what: string) => what === "start" ? void power(what) : setQuestion({ title: what === "stop" ? `Stop ${l!.name}` : `Restart ${l!.name}`, yes: what === "stop" ? "Stop" : "Restart", text: `${l!.mode === "production" ? "It is in production. " : ""}${what === "stop" ? "Its sites stop answering until it is started again." : "Its sites may be down for a few seconds."}`, go: () => void power(what) });
  const undoing = async (a: string) => {
    try {
      const u = await get<{ at: number; files: string[]; build: { site: string; part: string } | null } | null>("undo", { root, app: a });
      if (!u) return say(`Studio has changed nothing to undo in ${nameOf(a)}.`);
      setQuestion({ title: "Undo", yes: "Undo", text: u.build ? `What was made in ${a}${u.build.part ? ` (${u.build.part})` : ""} leaves ${u.build.site}, and its folders are kept aside in backups. If it has records already, nothing is touched.` : `This puts ${plural(u.files.length, "file")} of ${nameOf(a)} back as before what Studio wrote (${ago(u.at)}): ${u.files.slice(0, 6).map((f) => f.split("/").at(-1)).join(", ")}${u.files.length > 6 ? " and more" : ""}.`, go: () => { void post("undo", { root, app: a }).then(() => { setOpen(null); setStamp((n) => n + 1); setTold({ text: "It is back as it was", bad: false }); }, say); } });
    } catch (e) { say(e); }
  };
  const removing = (b: Brief) => setQuestion({ title: "Delete the conversation", yes: "Delete", text: `"${titleOf(b)}" leaves the history. What it wrote in the code stays.`, go: () => { void post("remove", { root, id: b.id }).then(() => { if (turns.some((t) => t.id === b.id)) setOpen(null); void loadApps(); }, say); } });
  const openPast = (id: string) => { setFromPast(past); setPast(false); setOpen({ root, id }); };
  const goTo = (f: string, line: number, spot?: Spot) => { onPart(partOf(f)); setPlace({ file: f, line, spot, at: Date.now() }); setTab("code"); };
  /** What is pressed says what is asked about; what is of no app, about all of it. */
  function onPart(part: string) { const of = l?.studio ? STUDIO : part; if (!of || here.apps.some((a) => a.name === of)) setApp(of); }
  const doing: Doing = {
    next: (id, what, picked) => { void post<Turn>("next", { root: open!.root === MACHINE ? root : open!.root, session: id, what, picked, use, review }).then((t) => went(root, t), say); },
    stop: (id) => { void post("stop", { root: open!.root, id }).then(() => void read(), say); },
    review: (l) => void send(`How does ${l.at} look${l.phone ? " on a phone" : ""}? Review its picture.`, true, l.shot),
    discard: (id) => { void post("discard", { root: open!.root, id }).then(() => { void read(); void loadApps(); }, say); },
    run: (id) => { void post<{ id: string }>("run", { root: open!.root, id }).then((t) => { setTerm({ id: t.id, at: Date.now() }); setTerms(true); void read(); }, say); },
    halt: (id) => { void post("terminal-close", { id }).catch(say); },
    build: () => { void post<{ id: string }>("build", { root }).then((t) => { setTerm({ id: t.id, at: Date.now() }); setTerms(true); }, say); },
    undo: (a) => void undoing(a),
    push: (a) => { setRepo(a); setTab("push"); },
    look: (_id, f) => { setFile(f); setTab("proposal"); },
    open: goTo,
    leave: () => { setOpen(null); setFromPast(false); if (tab === "proposal") setTab("site"); },
    restart: () => void power("restart"),
    site: () => { const d = turns.at(-1)?.dir; if (d) pick(d, ""); setTab("site"); },
  };

  const live = here.sessions.find((s) => s.status === "running")?.app ?? null;
  const waiting = useMemo(() => { const seen = new Set<string>(), out = new Set<string>(); for (const s of here.sessions) { if (!seen.has(s.app) && s.waits) out.add(s.app); seen.add(s.app); } return out; }, [here.sessions]);
  const info = here.apps.find((a) => a.name === app), repos = here.apps.filter((a) => a.git), changes = repos.reduce((n, a) => n + a.changed, 0);
  // The one that was asked for, the one in front if it has something, or the first that has.
  const upTo = repos.find((a) => a.name === repo) ?? repos.find((a) => a.name === app && (a.changed || a.ahead)) ?? repos.find((a) => a.changed) ?? repos.find((a) => a.ahead) ?? repos.find((a) => a.name === app) ?? repos[0];
  const brief = here.sessions.filter((s) => (app ? s.apps.includes(app) : !s.app || ["new", "build", "update", "update-now"].includes(s.task)));
  const proposal = last?.diffs?.length && last.waits && !last.applied ? last : null;
  const wanted: Tab = (tab === "proposal" && !proposal) || (tab === "push" && (!repos.length || l?.locked)) ? "site" : tab, shown: Tab = l?.studio && ["site", "log", "server"].includes(wanted) ? "code" : wanted;
  const working = last?.status === "running";
  const look = shown === "code" && !alone ? inFront : null, first = turns[0];

  if (lost) return <main className="alone"><Logo /><p>{lost}</p>{reconnect && <button className="yes" autoFocus onClick={reconnect}>Open it again</button>}</main>;
  if (!state) return <main className="coming"><Logo moves /></main>;
  // The site at the end: with the terminal, it is what shows what the rest does.
  const tabs = ([["code", "Code", ""], ...(proposal ? [["proposal", "Proposal", proposal.diffs!.length] as [Tab, string, number]] : []), ...(repos.length && !l?.locked ? [["push", "Push", changes || ""] as [Tab, string, string | number]] : []), ["log", "Log", ""], ["server", "Server", l ? [...l.clashes, l.error].filter(Boolean).length || "" : ""], ["site", "Site", ""]] as [Tab, string, string | number][]).filter(([id]) => !l?.studio || !["site", "log", "server"].includes(id));
  const machine = state.machine && state.machine.task === "install" && (state.machine.status === "running" || Date.now() - (state.machine.endedAt ?? 0) < 600_000) ? <p className="aftermath"><button className="link" onClick={() => setOpen({ root: MACHINE, id: state.machine!.id })}>{state.machine.status === "running" ? "A Loopar is being installed" : "See the last install"}</button></p> : null;

  return <div className={`panels ${folded.left ? "no-left" : ""} ${folded.right ? "no-right" : ""}`}>
    <Side folded={folded.left} onFold={() => fold("left")} state={state} root={root} spread={spread} onSpread={() => { if (!l?.studio) setApp(""); setSpread(!spread); }} onSlot={setSlot} onPick={(r) => pick(r, "")} onName={(r) => { if (r !== root) return pick(r, "", false); setApp(""); setOpen(null); setPast(false); if (tab === "proposal") setTab("site"); }} onAnother={() => setDialog("another")} />
    <Splitter name="left" label="Width of the menu" />
    <section className="work">
      {l && !l.gone ? <>
        <header className="tabs">{folded.left && <Fold side="left" folded kind={live ? "live" : [...waiting].some(Boolean) ? "waits" : undefined} onFold={() => fold("left")} />}<div role="tablist">{tabs.map(([id, name, n]) => <button key={id} role="tab" className={id === "site" ? "apart" : ""} aria-selected={id === shown} onClick={() => { setTab(id); if (id === "code" && tab !== "code") setSpread(true); }}><Icon name={TABS[id]} />{name}{n !== "" && <small>{n}</small>}</button>)}</div><button className="fold-panel" aria-pressed={terms} aria-label="Terminals" title={`${terms ? "Hide" : "Show"} the terminals (Ctrl+\`)`} onClick={() => setTerms(!terms)}><Icon name="terminal" /></button>{folded.right && <Fold side="right" folded kind={working ? "live" : last?.waits ? "waits" : undefined} onFold={() => fold("right")} />}</header>
        {!l.studio && <div className="panel" hidden={shown !== "site"}><Preview key={l.path} loopar={l} want={want} stamp={stamp} onPower={(w) => void power(w)} /></div>}
        <div className="panel" hidden={shown !== "code"}><Code key={root} root={root} app={app} apps={here.apps} live={live} waiting={waiting} locked={l.locked} place={place} shown={shown === "code"} slot={slot} onShow={() => setTab("code")} changed={changes} stamp={stamp} up={l.server?.status === "online"} onRestart={doing.restart} onPart={onPart} onNewApp={() => { fold("right", false); setPast(false); setOpen(null); setApp(""); write(fresh, (was) => (was.startsWith("/new") ? was : `/new ${was}`)); setTimeout(() => document.querySelector<HTMLTextAreaElement>(".composer textarea")?.focus()); }} onPush={doing.push} onSite={(name) => { setWant({ name, at: Date.now() }); setTab("site"); }} onTrash={() => setDialog("trash")} onLook={setInFront} onAsk={setQuestion} onError={say} /></div>
        {shown === "proposal" && proposal && <div className="panel"><Proposal root={root} turn={proposal} file={file} onFile={setFile} /></div>}
        {shown === "push" && upTo && <div className="panel"><Push key={`${root} ${upTo.name}`} root={root} app={upTo.name} repos={repos} onRepo={setRepo} stamp={stamp} hasModel={!!state.model} onAsk={(text) => { doing.leave(); setPast(false); onPart(upTo.name); fold("right", false); write(fresh, text); }} onDone={() => void loadApps()} onError={say} /></div>}
        {shown === "log" && <div className="panel"><Log root={root} onError={say} /></div>}
        {shown === "server" && <div className="panel"><Server l={l} see={see} onRun={(of, name) => { void post<{ id: string }>("mend", { root, of, name }).then((t) => { setTerm({ id: t.id, at: Date.now() }); setTerms(true); }, say); }} onPower={asking} onSee={(name) => { setWant({ name, at: Date.now() }); setTab("site"); }} /></div>}
        <Terminals key={l.path} root={root} app={app} studio={l.studio} open={terms} want={term} full={terms && fullTerms} onFull={setFullTerms} onHide={() => setTerms(false)} onError={say} onAsk={(text) => { fold("right", false); setPast(false); setDraft((d) => `${d.trim() ? `${d.trimEnd()}\n\n` : ""}In the terminal:\n${text.trim().slice(-4000)}\n\n`); setTimeout(() => document.querySelector<HTMLTextAreaElement>(".composer textarea")?.focus()); }} />
      </> : <>{(folded.left || folded.right) && <header className="tabs">{folded.left && <Fold side="left" folded onFold={() => fold("left")} />}<div />{folded.right && <Fold side="right" folded onFold={() => fold("right")} />}</header>}<div className="nothing" /></>}
    </section>
    <Splitter name="talk" label="Width of the conversation" />
    <main className={`talk ${dropping ? "dropping" : ""}`} inert={folded.right}>
      {l && !l.gone && <header>
        {(past || open) && <button className="back" aria-label="Back" title="Back" onClick={() => { if (past) return setPast(false); const to = fromPast; doing.leave(); void loadApps(); if (to) setPast(true); }}><Icon name="back" /></button>}
        <h2 title={first && !past ? askedOf(first) : ""}>{past ? "History" : open ? first && askedOf(first).split("\n")[0] : "New conversation"}</h2>
        <button aria-label="History" title="History" aria-pressed={past} onClick={() => { setPast(!past); if (!past) void loadApps(); }}><Icon name="history" /></button>
        <button aria-label="New conversation" title="New conversation" disabled={!open && !past} onClick={() => { setPast(false); doing.leave(); }}><Icon name="plus" /></button>
        <button aria-label="Settings" title={`Settings: the models, how they work, and what they spend\n${money(state.spent)} of ${money(state.monthly)} this month`} onClick={() => setDialog("Models")}><Icon name="sliders" /></button>
        <Fold side="right" folded={false} onFold={() => fold("right")} />
      </header>}
      {!state.model ? <button className="model" onClick={() => setDialog("Models")}><b>Choose a model</b><small>The free checks and the push work without one</small></button>
        : state.spent >= state.monthly * 0.8 && <button className="model" onClick={() => setDialog("Spending")}><b>{state.spent >= state.monthly ? "The limit of this month is reached" : "Near the limit of this month"}</b><small>{money(state.spent)} of {money(state.monthly)}</small></button>}
      {past && l ? <History key={`${root} ${app}`} list={here.sessions} app={app} file={shown === "code" ? inFront?.file ?? "" : ""} onOpen={openPast} onRemove={removing} />
        : open ? <Thread turns={turns} root={open.root} doing={doing} /> : l ? (app ? <AppHome folder={l.folder} production={l.locked} shut={l.coreShut} onBuild={doing.build} app={app} file={shown === "code" ? inFront?.file ?? "" : ""} onAll={() => setPast(true)} info={info} brief={brief} commands={state.commands} onAsk={(c) => { if (c === "/analyze") void send(c, true); else setDraft(`${c} `); }} onPush={() => setTab("push")} onOpen={openPast} /> : <LooparHome l={l} onStanding={() => { setTab("server"); setSee(Date.now()); }} onAll={() => setPast(true)} brief={brief} machine={machine} onAsk={(c) => { if (c === "/update") void send(c); else setDraft(c); }} onOpen={openPast} onForget={() => { void post("forget", { root }).then(loadState); }} />)
        : <div className="home"><h2>No Loopar yet</h2><p>Each one adds itself when its server starts. Install the first one, or add one that is here already.</p><div className="acts"><button className="yes" onClick={() => setDialog("another")}>Install one</button></div>{machine}</div>}
      {l && !l.gone && !past && open?.root !== MACHINE && <Composer eye={<Eye reviewer={state.reviewer} on={!!state.reviewer && (review ?? (open && last?.review) ?? false)} busy={sending || working} onTurn={() => setReviews((all) => ({ ...all, [writing]: !(review ?? (open && last?.review) ?? false) }))} onChoose={() => setDialog("Work")} />} usual={app === FRAMEWORK || app === STUDIO ? state.usual.framework : state.usual.app} models={state.models} using={use ?? (open && last?.using) ?? (app === FRAMEWORK || app === STUDIO ? state.usual.framework : state.usual.app)} onUse={(id) => setUses((all) => ({ ...all, [writing]: id }))} root={root} attach={attach} look={look} onDrop={() => setAlone(true)} commands={state.commands.filter(([c, , inner]) => (l.studio ? c === "/analyze" : app || inner || OF_LOOPAR.includes(c)))} busy={sending || working} draft={draft} setDraft={setDraft} onSend={(t) => void send(t)}
        hint={working ? "It is working on it" : open ? (last?.plan || proposal ? "Say what to change of it" : "Go on with it") : app ? `Ask${look ? " about it" : ""}, or say what to change` : "Ask about this Loopar, or /new to make an app"} />}
    </main>
    {(dialog === "Models" || dialog === "Work" || dialog === "Spending") && <Settings first={dialog} onClose={() => setDialog(null)} onSaved={() => void loadState()} />}
    {dialog === "another" && <Another onClose={() => setDialog(null)} onStarted={() => { void loadState().then(async () => { const s = await get<State>("state"); if (s.machine) setOpen({ root: MACHINE, id: s.machine.id }); }); }} onAdded={(p) => { void loadState().then(() => pick(p, "")); }} />}
    {dialog === "trash" && <Trash root={root} onClose={() => setDialog(null)} onBack={() => setStamp((n) => n + 1)} onError={say} />}
    {question && <Sure q={question} onClose={() => setQuestion(null)} />}
    {told && <div className={`toast ${told.bad ? "bad" : ""}`} role={told.bad ? "alert" : "status"}><p>{told.text}</p><button aria-label="Close" onClick={() => setTold(null)}><Icon name="close" /></button></div>}
  </div>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
