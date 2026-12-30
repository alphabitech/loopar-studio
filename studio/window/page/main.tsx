import "./app.css";
import { StrictMode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ago, FRAMEWORK, get, MACHINE, STUDIO, money, nameOf, plural, post, Refused, type AppInfo, type Brief, type Command, type Loopar, type State, type Turn } from "./api.ts";
import { Code, type Look, type Place } from "./code.tsx";
import { Another, Model, Sure, type Question } from "./dialogs.tsx";
import { History, Row, titleOf } from "./history.tsx";
import { Log, Preview, Proposal, Push, Server } from "./panels.tsx";
import { Diamond, Icon, Logo, Splitter, keep, kept } from "./pieces.tsx";
import { reconnect } from "./shell.ts";
import { AttachButton, Given, useAttach, useDrop } from "./attach.tsx";
import { Terminals } from "./terminals.tsx";
import { linesOf, askedOf, Thread, type Doing } from "./thread.tsx";
import { Kind, type Spot } from "./tree.tsx";
import { flipWrap } from "./wrap.tsx";

/** The commands that are for a whole Loopar. */
const OF_LOOPAR = ["/new", "/update", "/start", "/restart", "/stop"];
type Tab = "site" | "code" | "proposal" | "push" | "log" | "server";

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

function Side({ folded, onFold, state, root, app, apps, live, waiting, unfolded, onUnfold, onSlot, onPick, onAnother }: { folded: boolean; onFold: () => void; state: State; root: string; app: string; apps: AppInfo[]; live: string | null; waiting: Set<string>; unfolded: boolean; onUnfold: (app: string, on: boolean) => void; onSlot: (e: HTMLElement | null) => void; onPick: (root: string, app: string) => void; onAnother: () => void }) {
  return <aside className="left" inert={folded}>
    <header><h1><Logo /><span>Loopar Studio</span></h1><Fold side="left" folded={false} onFold={onFold} /></header>
    <nav aria-label="Loopars and their apps">{state.loopars.map((l) => l.studio ? <section key={l.path}>
      <button className={`loopar ${l.path === root ? "on" : ""}`} title={`${l.folder}\nLoopar Studio itself`} aria-expanded={l.path === root && unfolded} onClick={() => onPick(l.path, STUDIO)}>{live === STUDIO && l.path === root ? <Diamond kind="live" /> : waiting.has(STUDIO) && l.path === root ? <Diamond kind="waits" /> : <i className="lamp off" />}<span>{l.name}</span><small>{l.gone ? "gone" : "itself"}</small></button>
      {l.path === root && unfolded && !l.gone && <ul><li><div className="explorer" ref={onSlot} /></li></ul>}
    </section> : <section key={l.path}>
      <button className={`loopar ${l.path === root && !app ? "on" : ""}`} title={l.folder} onClick={() => onPick(l.path, "")}><i className={`lamp ${l.busy ? "busy" : l.server?.status ?? "off"}`} /><span>{l.name}</span><small>{serverWord(l) || (l.port && `:${l.port}`)}</small></button>
      {l.path === root && <ul>{apps.map((a) => <li key={a.name}><div className={`app ${a.name === app ? "on" : ""}`}><button className="unfold" aria-label={`Files of ${nameOf(a.name)}`} aria-expanded={a.name === app && unfolded} onClick={() => onUnfold(a.name, !(a.name === app && unfolded))}><Icon name="chevron" /></button><button className={a.name === FRAMEWORK ? "inner" : ""} aria-current={a.name === app} aria-expanded={a.name === app && unfolded} onClick={() => onPick(l.path, a.name)}>
        <span>{nameOf(a.name)}</span>{live === a.name ? <Diamond kind="live" /> : waiting.has(a.name) ? <Diamond kind="waits" /> : a.changed ? <small title={`${plural(a.changed, "file")} changed since the last commit`}>{a.changed}</small> : a.ahead ? <small title={`${plural(a.ahead, "commit")} not pushed`}><Icon name="up" />{a.ahead}</small> : null}
      </button></div>{a.name === app && unfolded && <div className="explorer" ref={onSlot} />}</li>)}</ul>}
    </section>)}
      <button className="quiet" onClick={onAnother}><Icon name="plus" />Another Loopar</button>
    </nav>
  </aside>;
}

// ─── what is written ─────────────────────────────────────────────────────────

function Composer({ root, attach, look, onDrop, commands, hint, busy, draft, setDraft, onSend }: { root: string; attach: ReturnType<typeof useAttach>; look: Look | null; onDrop: () => void; commands: Command[]; hint: string; busy: boolean; draft: string; setDraft: (t: string) => void; onSend: (text: string) => void }) {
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
    {look && <div className="front"><p className="with" title={`${look.file}\nIt goes with what you ask`}><Kind path={look.file} /><span>{look.file.split("/").at(-1)}{linesOf(look)}</span><button type="button" aria-label="Ask without it" title="Ask without it" onClick={onDrop}><Icon name="close" /></button></p></div>}
    {(attach.files.length > 0 || attach.reading) && <Given files={attach.files} root={root} reading={attach.reading} onDrop={attach.drop} />}
    <textarea ref={box} onPaste={(e) => { if (e.clipboardData.files.length && !busy) { e.preventDefault(); void attach.add([...e.clipboardData.files]); } }} rows={1} value={draft} placeholder={hint} aria-label="Say what to do" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => {
      if (e.nativeEvent.isComposing) return;
      if (found.length && e.key === "Escape") { e.preventDefault(); setShut(true); }
      else if (found.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setAt((i) => (i + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length); }
      else if (found.length && (e.key === "Tab" || e.key === "Enter") && found[at]![0] !== draft) { e.preventDefault(); take(found[at]![0]); }
      else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
    }} />
    <div className="under"><AttachButton disabled={busy} onPick={(f) => { void attach.add(f); box.current?.focus(); }} /><button type="button" className="tool" aria-pressed={found.length > 0} title="What it can do: check it, repair it…" disabled={busy || (!!draft && !draft.startsWith("/"))} onClick={() => { setShut(false); setDraft(found.length ? "" : "/"); box.current?.focus(); }}>/ Commands</button><button className="yes" aria-label="Send" disabled={!ready}><Icon name="send" /></button></div>
  </form>;
}

// ─── before anything is asked ────────────────────────────────────────────────

function Past({ list, name, file, onOpen, onAll }: { list: Brief[]; name: string; file?: string; onOpen: (id: string) => void; onAll?: () => void }) {
  if (!list.length) return null;
  return <><h4>{name}</h4><ul className="past">{list.slice(0, 6).map((b) => <Row key={b.id} b={b} file={file} onOpen={onOpen} />)}</ul>{onAll && list.length > 6 && <button className="link" onClick={onAll}>See all {list.length}</button>}</>;
}

function AppHome({ onBuild, app, file, info, brief, commands, onAsk, onPush, onOpen, onAll }: { onBuild: () => void; app: string; file: string; onAll: () => void; info?: AppInfo; brief: Brief[]; commands: Command[]; onAsk: (c: string) => void; onPush: () => void; onOpen: (id: string) => void }) {
  const mine = commands.filter(([c, , inner]) => (app === STUDIO ? c === "/analyze" : !OF_LOOPAR.includes(c) && (!inner || app === FRAMEWORK)));
  return <div className="home">
    <h2>{app === FRAMEWORK ? "The framework" : app === STUDIO ? "Loopar Studio" : app}</h2>
    <p>{app === FRAMEWORK ? "What changes here reaches every app of this Loopar." : app === STUDIO ? "What you are using is a copy: what changes here is used once it is built." : [info?.version && `Version ${info.version}`, info?.git ? (info.changed ? `${plural(info.changed, "file")} changed` : "nothing to commit") : "without a repository"].filter(Boolean).join(", ")}</p>
    <ul className="starts">{mine.map(([c, what]) => <li key={c}><button onClick={() => onAsk(c)}><b>{c}</b><span>{what}</span></button></li>)}{info?.git && <li><button onClick={onPush}><b>Push</b><span>See what changed, commit it and push it</span></button></li>}{app === STUDIO && <li><button onClick={onBuild}><b>Build</b><span>Make the Studio you use from this folder; then close it and open it again</span></button></li>}</ul>
    {file && <Past name={`About ${file.split("/").at(-1)}`} file={file} list={brief.filter((b) => file in b.files)} onOpen={onOpen} onAll={onAll} />}
    <Past name="Before" list={file ? brief.filter((b) => !(file in b.files)) : brief} onOpen={onOpen} onAll={onAll} />
  </div>;
}

function LooparHome({ l, brief, machine, onAsk, onOpen, onAll, onForget }: { l: Loopar; onAll: () => void; brief: Brief[]; machine: ReactNode; onAsk: (c: string) => void; onOpen: (id: string) => void; onForget: () => void }) {
  if (l.gone) return <div className="home"><h2>{l.name}</h2><p>{l.folder} isn't there any more. If it was moved, add it where it is now.</p><div className="acts"><button onClick={onForget}>Take it off the list</button></div></div>;
  return <div className="home">
    <h2>{l.name}</h2>
    <p>{[l.folder, l.version && `Loopar ${l.version}`, l.mode === "production" ? "in production" : ""].filter(Boolean).join(", ")}</p>
    <ul className="starts"><li><button onClick={() => onAsk("/new ")}><b>New app</b><span>Say what it is for, and see its plan first</span></button></li><li><button onClick={() => onAsk("/update")}><b>Bring it up to date</b><span>{l.behind ? `${plural(l.behind, "new commit")} of Loopar` : "See if there is something new of Loopar"}</span></button></li></ul>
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
  const [draft, setDraft] = useState("");
  const [dialog, setDialog] = useState<"model" | "another" | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const [told, setTold] = useState<{ text: string; bad: boolean } | null>(null);
  const [lost, setLost] = useState("");
  /** Studio wrote something: what shows files or the site looks again. */
  const [stamp, setStamp] = useState(0);
  const [sending, setSending] = useState(false);
  /** The files of the app that is chosen, under it. */
  const [unfolded, setUnfolded] = useState<boolean>(kept("files", false));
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
        e.preventDefault(); e.stopPropagation(); fold("left", false); setUnfolded(true);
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
    else if (code === "MODEL") setDialog("model");
    else setTold({ text, bad: e instanceof Error });
  }, []);
  useEffect(() => { if (!told) return; const t = setTimeout(() => setTold(null), told.bad ? 9000 : 3500); return () => clearTimeout(t); }, [told]);

  const loadState = useCallback(() => get<State>("state").then((s) => { setLost(""); setState(s); }, say), [say]);
  useEvery(() => void loadState(), 2500);
  // Behind other windows too: while it is open, its server stays.
  useEffect(() => { const t = setInterval(() => void loadState(), 240_000); return () => clearInterval(t); }, [loadState]);
  const l = state?.loopars.find((x) => x.path === root) ?? null;
  useEffect(() => { if (state && !l) { setRoot(state.loopars[0]?.path ?? ""); setApp(""); } }, [state, l]);
  useEffect(() => { keep("root", root); keep("app", app); keep("tab", tab); keep("files", unfolded); }, [root, app, tab, unfolded]);

  const loadApps = useCallback(() => { if (root) get<{ apps: AppInfo[]; sessions: Brief[] }>("apps", { root }).then((r) => setApps({ of: root, ...r }), () => {}); }, [root]);
  useEvery(loadApps, 15000, !!root);
  useEffect(loadApps, [loadApps, stamp]);
  const here = apps.of === root ? apps : { of: root, apps: [], sessions: [] };
  useEffect(() => { if (here.apps.length && app && !here.apps.some((a) => a.name === app)) setApp(""); }, [here.apps, app]);

  useEffect(() => { if (l?.studio && !app) setApp(STUDIO); }, [l, app]);

  // ─ the conversation that is open
  const last = turns.at(-1) ?? null;
  const read = useCallback(async () => {
    if (!open) return;
    try {
      const t = await get<Turn[]>("thread", open), end = t.at(-1);
      // It went on by itself: with the framework changed, back to the app.
      if (end?.next) { if (end.command) setStamp((n) => n + 1); setOpen({ root: open.root, id: end.next }); return; }
      setTurns((was) => {
        const before = was.at(-1);
        if (end && before?.id === end.id && before.status === "running" && end.status !== "running") { setTimeout(() => ended(end)); }
        return t;
      });
    } catch (e) { say(e); }
  }, [open, say]);
  useEffect(() => { if (!open) setTurns([]); else void read(); }, [open, read]);
  useEvery(() => void read(), 600, !!open && (last?.status === "running" || last?.command?.state === "running"));
  // The app is that of what is being done: a detour by the framework, and back.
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

  const attach = useAttach(root, say), dropping = useDrop(!!l && !l.gone && !past && open?.root !== MACHINE && !sending && last?.status !== "running", (f) => void attach.add(f));
  const pick = (r: string, a: string) => { attach.clear(); setRoot(r); setApp(a); setOpen(null); setPast(false); setPlace(null); setDraft(""); chosen.current = ""; if (tab === "proposal") setTab("site"); };
  const went = (r: string, t: Turn) => { setTurns((all) => [...all, t]); setOpen({ root: r, id: t.id }); if (r === root && t.app && t.app !== app) setApp(t.app); void loadApps(); };
  const send = async (text: string, whole = false, picture?: string) => {
    const turn = /^\/(start|stop|restart)\s*$/.exec(text);
    if (turn) { setDraft(""); return power(turn[1]!); }
    setSending(true);
    try { const t = await post<Turn>("ask", { root, app, text, session: open?.root === root ? open.id : undefined, look: whole ? null : look, picture, attached: whole ? undefined : attach.files.map((f) => f.id) }); if (!whole) attach.clear(); setPast(false); if (!open) setTurns([]); setDraft(""); went(root, t); }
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
  const goTo = (f: string, line: number, spot?: Spot) => { const of = /^apps\/([^/]+)\//.exec(f)?.[1] ?? (l?.studio ? STUDIO : FRAMEWORK); if (of !== app && here.apps.some((a) => a.name === of)) setApp(of); setPlace({ file: f, line, spot, at: Date.now() }); setTab("code"); };
  const doing: Doing = {
    next: (id, what, picked) => { void post<Turn>("next", { root: open!.root === MACHINE ? root : open!.root, session: id, what, picked }).then((t) => went(root, t), say); },
    stop: (id) => { void post("stop", { root: open!.root, id }).then(() => void read(), say); },
    review: (l) => void send(`How does ${l.at} look${l.phone ? " on a phone" : ""}? Review its picture.`, true, l.shot),
    discard: (id) => { void post("discard", { root: open!.root, id }).then(() => { void read(); void loadApps(); }, say); },
    run: (id) => { void post<{ id: string }>("run", { root: open!.root, id }).then((t) => { setTerm({ id: t.id, at: Date.now() }); setTerms(true); void read(); }, say); },
    halt: (id) => { void post("terminal-close", { id }).catch(say); },
    build: () => { void post<{ id: string }>("build", { root }).then((t) => { setTerm({ id: t.id, at: Date.now() }); setTerms(true); }, say); },
    undo: (a) => void undoing(a),
    push: (a) => { setApp(a); setTab("push"); },
    look: (_id, f) => { setFile(f); setTab("proposal"); },
    open: goTo,
    leave: () => { setOpen(null); setFromPast(false); if (tab === "proposal") setTab("site"); },
    restart: () => void power("restart"),
    site: () => { const d = turns.at(-1)?.dir; if (d) pick(d, ""); setTab("site"); },
  };

  const live = here.sessions.find((s) => s.status === "running")?.app ?? null;
  const waiting = useMemo(() => { const seen = new Set<string>(), out = new Set<string>(); for (const s of here.sessions) { if (!seen.has(s.app) && s.waits) out.add(s.app); seen.add(s.app); } return out; }, [here.sessions]);
  const info = here.apps.find((a) => a.name === app);
  const brief = here.sessions.filter((s) => (app ? s.apps.includes(app) : !s.app || ["new", "build", "update", "update-now"].includes(s.task)));
  const proposal = last?.diffs?.length && last.waits && !last.applied ? last : null;
  const wanted: Tab = tab === "proposal" && !proposal ? "site" : (tab === "push" || tab === "code") && !app ? "site" : tab, shown: Tab = l?.studio && ["site", "log", "server"].includes(wanted) ? "code" : wanted;
  const working = last?.status === "running";
  const look = shown === "code" && !alone ? inFront : null, first = turns[0];

  if (lost) return <main className="alone"><Logo /><p>{lost}</p>{reconnect && <button className="yes" autoFocus onClick={reconnect}>Open it again</button>}</main>;
  if (!state) return <main className="alone"><Logo /></main>;
  const tabs = ([["site", "Site", ""], ...(app ? [["code", "Code", ""] as [Tab, string, string]] : []), ...(proposal ? [["proposal", "Proposal", proposal.diffs!.length] as [Tab, string, number]] : []), ...(app && info?.git ? [["push", "Push", info.changed || ""] as [Tab, string, string | number]] : []), ["log", "Log", ""], ["server", "Server", l ? [...l.clashes, l.error].filter(Boolean).length || "" : ""]] as [Tab, string, string | number][]).filter(([id]) => !l?.studio || !["site", "log", "server"].includes(id));
  const machine = state.machine && state.machine.task === "install" && (state.machine.status === "running" || Date.now() - (state.machine.endedAt ?? 0) < 600_000) ? <p className="aftermath"><button className="link" onClick={() => setOpen({ root: MACHINE, id: state.machine!.id })}>{state.machine.status === "running" ? "A Loopar is being installed" : "See the last install"}</button></p> : null;

  return <div className={`panels ${folded.left ? "no-left" : ""} ${folded.right ? "no-right" : ""}`}>
    <Side folded={folded.left} onFold={() => fold("left")} state={state} root={root} app={app} apps={here.apps} live={live} waiting={waiting} unfolded={unfolded} onUnfold={(a, on) => { if (a !== app) pick(root, a); setUnfolded(on); }} onSlot={setSlot} onPick={(r, a) => { if (a && r === root && a === app) setUnfolded(!unfolded); else { pick(r, a); if (a) setUnfolded(true); } }} onAnother={() => setDialog("another")} />
    <Splitter name="left" label="Width of the menu" />
    <section className="work">
      {l && !l.gone ? <>
        <header className="tabs">{folded.left && <Fold side="left" folded kind={live ? "live" : [...waiting].some(Boolean) ? "waits" : undefined} onFold={() => fold("left")} />}<div role="tablist">{tabs.map(([id, name, n]) => <button key={id} role="tab" aria-selected={id === shown} onClick={() => { setTab(id); if (id === "code" && tab !== "code") setUnfolded(true); }}>{name}{n !== "" && <small>{n}</small>}</button>)}</div><button className="fold-panel" aria-pressed={terms} aria-label="Terminals" title={`${terms ? "Hide" : "Show"} the terminals (Ctrl+\`)`} onClick={() => setTerms(!terms)}><Icon name="terminal" /></button>{folded.right && <Fold side="right" folded kind={working ? "live" : last?.waits ? "waits" : undefined} onFold={() => fold("right")} />}</header>
        {!l.studio && <div className="panel" hidden={shown !== "site"}><Preview key={l.path} loopar={l} want={want} stamp={stamp} onPower={(w) => void power(w)} /></div>}
        {app && <div className="panel" hidden={shown !== "code"}><Code key={`${root} ${app}`} root={root} app={app} locked={l.locked} place={place} shown={shown === "code"} slot={slot} onShow={() => setTab("code")} changed={info?.changed ?? 0} stamp={stamp} up={l.server?.status === "online"} onRestart={doing.restart} onFar={(f, at) => goTo(f, at.line, at)} onLook={setInFront} onAsk={setQuestion} onError={say} /></div>}
        {shown === "proposal" && proposal && <div className="panel"><Proposal root={root} turn={proposal} file={file} onFile={setFile} /></div>}
        {shown === "push" && <div className="panel"><Push key={`${root} ${app}`} root={root} app={app} stamp={stamp} hasModel={!!state.model} onDone={() => void loadApps()} onError={say} /></div>}
        {shown === "log" && <div className="panel"><Log root={root} onError={say} /></div>}
        {shown === "server" && <div className="panel"><Server l={l} onPower={asking} onSee={(name) => { setWant({ name, at: Date.now() }); setTab("site"); }} /></div>}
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
        <Fold side="right" folded={false} onFold={() => fold("right")} />
      </header>}
      <button className="model" title="The model of the assistant" onClick={() => setDialog("model")}>{state.model ? <><b>{state.model.label}</b><small>{money(state.spent)} of {money(state.monthly)} this month</small><meter min={0} max={1} value={Math.min(1, state.spent / state.monthly)} high={0.8} /></> : <><b>Choose a model</b><small>The free checks and the push work without one</small></>}</button>
      {past && l ? <History key={`${root} ${app}`} list={here.sessions} app={app} file={shown === "code" ? inFront?.file ?? "" : ""} onOpen={openPast} onRemove={removing} />
        : open ? <Thread turns={turns} root={open.root} doing={doing} /> : l ? (app ? <AppHome onBuild={doing.build} app={app} file={shown === "code" ? inFront?.file ?? "" : ""} onAll={() => setPast(true)} info={info} brief={brief} commands={state.commands} onAsk={(c) => { if (c === "/analyze") void send(c, true); else setDraft(`${c} `); }} onPush={() => setTab("push")} onOpen={openPast} /> : <LooparHome l={l} onAll={() => setPast(true)} brief={brief} machine={machine} onAsk={(c) => { if (c === "/update") void send(c); else setDraft(c); }} onOpen={openPast} onForget={() => { void post("forget", { root }).then(loadState); }} />)
        : <div className="home"><h2>No Loopar yet</h2><p>Each one adds itself when its server starts. Install the first one, or add one that is here already.</p><div className="acts"><button className="yes" onClick={() => setDialog("another")}>Install one</button></div>{machine}</div>}
      {l && !l.gone && !past && open?.root !== MACHINE && <Composer root={root} attach={attach} look={look} onDrop={() => setAlone(true)} commands={state.commands.filter(([c, , inner]) => (l.studio ? c === "/analyze" : app || inner || OF_LOOPAR.includes(c)))} busy={sending || working} draft={draft} setDraft={setDraft} onSend={(t) => void send(t)}
        hint={working ? "It is working on it" : open ? (last?.plan || proposal ? "Say what to change of it" : "Go on with it") : app ? `Ask${look ? " about it" : ""}, or say what to change` : "Ask about this Loopar, or /new to make an app"} />}
    </main>
    {dialog === "model" && <Model onClose={() => setDialog(null)} onSaved={() => { void loadState(); setTold({ text: "Saved", bad: false }); }} />}
    {dialog === "another" && <Another onClose={() => setDialog(null)} onStarted={() => { void loadState().then(async () => { const s = await get<State>("state"); if (s.machine) setOpen({ root: MACHINE, id: s.machine.id }); }); }} onAdded={(p) => { void loadState().then(() => pick(p, "")); }} />}
    {question && <Sure q={question} onClose={() => setQuestion(null)} />}
    {told && <div className={`toast ${told.bad ? "bad" : ""}`} role={told.bad ? "alert" : "status"}><p>{told.text}</p><button aria-label="Close" onClick={() => setTold(null)}><Icon name="close" /></button></div>}
  </div>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
