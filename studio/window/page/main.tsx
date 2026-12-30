import "./app.css";
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ago, FRAMEWORK, get, hostOf, lasting, MACHINE, money, nameOf, plural, post, Refused, type AppInfo, type Brief, type Loopar, type State, type Turn } from "./api.ts";
import { Code, type Look, type Place } from "./code.tsx";
import { Another, Model, Sure, type Question } from "./dialogs.tsx";
import { History, Row, titleOf } from "./history.tsx";
import { Log, Preview, Proposal, Push } from "./panels.tsx";
import { Diamond, Icon, Logo, Splitter } from "./pieces.tsx";
import { reconnect } from "./shell.ts";
import { linesOf, askedOf, Thread, type Doing } from "./thread.tsx";
import { Kind, type Spot } from "./tree.tsx";
import { flipWrap } from "./wrap.tsx";

/** The commands that are for a whole Loopar. */
const OF_LOOPAR = ["/new", "/update", "/start", "/restart", "/stop"];
type Tab = "site" | "code" | "proposal" | "push" | "log";
const kept = <T,>(k: string, or: T): T => { try { return JSON.parse(localStorage.getItem(`studio.${k}`)!) ?? or; } catch { return or; } };
const keep = (k: string, v: unknown) => { try { localStorage.setItem(`studio.${k}`, JSON.stringify(v)); } catch { /* private */ } };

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

function Side({ folded, onFold, state, root, app, apps, live, waiting, unfolded, onUnfold, onSlot, onPick, onAnother, onModel }: { folded: boolean; onFold: () => void; state: State; root: string; app: string; apps: AppInfo[]; live: string | null; waiting: Set<string>; unfolded: boolean; onUnfold: (app: string, on: boolean) => void; onSlot: (e: HTMLElement | null) => void; onPick: (root: string, app: string) => void; onAnother: () => void; onModel: () => void }) {
  const part = Math.min(1, state.spent / state.monthly);
  return <aside className="left" inert={folded}>
    <header><h1><Logo /><span>Loopar Studio</span></h1><Fold side="left" folded={false} onFold={onFold} /></header>
    <nav aria-label="Loopars and their apps">{state.loopars.map((l) => <section key={l.path}>
      <button className={`loopar ${l.path === root && !app ? "on" : ""}`} title={l.folder} onClick={() => onPick(l.path, "")}><i className={`lamp ${l.busy ? "busy" : l.server?.status ?? "off"}`} /><span>{l.name}</span><small>{serverWord(l) || (l.port && `:${l.port}`)}</small></button>
      {l.path === root && <ul>{apps.map((a) => <li key={a.name}><div className={`app ${a.name === app ? "on" : ""}`}><button className="unfold" aria-label={`Files of ${nameOf(a.name)}`} aria-expanded={a.name === app && unfolded} onClick={() => onUnfold(a.name, !(a.name === app && unfolded))}><Icon name="chevron" /></button><button className={a.name === FRAMEWORK ? "inner" : ""} aria-current={a.name === app} aria-expanded={a.name === app && unfolded} onClick={() => onPick(l.path, a.name)}>
        <span>{nameOf(a.name)}</span>{live === a.name ? <Diamond kind="live" /> : waiting.has(a.name) ? <Diamond kind="waits" /> : a.changed ? <small title={`${plural(a.changed, "file")} changed since the last commit`}>{a.changed}</small> : a.ahead ? <small title={`${plural(a.ahead, "commit")} not pushed`}><Icon name="up" />{a.ahead}</small> : null}
      </button></div>{a.name === app && unfolded && <div className="explorer" ref={onSlot} />}</li>)}</ul>}
    </section>)}
      <button className="quiet" onClick={onAnother}><Icon name="plus" />Another Loopar</button>
    </nav>
    <button className="model" onClick={onModel}>{state.model ? <><b>{state.model.label}</b><small>{money(state.spent)} of {money(state.monthly)} this month</small><meter min={0} max={1} value={part} high={0.8} /></> : <><b>Choose a model</b><small>The free checks and the push work without one</small></>}</button>
  </aside>;
}

// ─── what is written ─────────────────────────────────────────────────────────

function Composer({ look, onDrop, commands, hint, busy, draft, setDraft, onSend }: { look: Look | null; onDrop: () => void; commands: [string, string][]; hint: string; busy: boolean; draft: string; setDraft: (t: string) => void; onSend: (text: string) => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [at, setAt] = useState(0);
  const found = /^\/\S*$/.test(draft) ? commands.filter(([c]) => c.startsWith(draft)) : [];
  useEffect(() => { const b = box.current; if (b) { b.style.height = "0"; b.style.height = `${Math.min(220, b.scrollHeight)}px`; } }, [draft, hint]);
  useEffect(() => { setAt(0); }, [draft]);
  const take = (c: string) => { setDraft(`${c} `); box.current?.focus(); };
  const send = () => { if (draft.trim() && !busy) onSend(draft); };
  return <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
    {found.length > 0 && <ul className="commands" role="listbox">{found.map(([c, what], i) => <li key={c} role="option" aria-selected={i === at}><button type="button" onMouseDown={(e) => { e.preventDefault(); take(c); }}><b>{c}</b><span>{what}</span></button></li>)}</ul>}
    {look && <div className="front"><p className="with" title={`${look.file}\nIt goes with what you ask`}><Kind path={look.file} /><span>{look.file.split("/").at(-1)}{linesOf(look)}</span><button type="button" aria-label="Ask without it" title="Ask without it" onClick={onDrop}><Icon name="close" /></button></p></div>}
    <textarea ref={box} rows={1} value={draft} placeholder={hint} aria-label="Say what to do" onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => {
      if (e.nativeEvent.isComposing) return;
      if (found.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setAt((i) => (i + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length); }
      else if (found.length && (e.key === "Tab" || e.key === "Enter") && found[at]![0] !== draft) { e.preventDefault(); take(found[at]![0]); }
      else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
    }} />
    <button className="yes" aria-label="Send" disabled={!draft.trim() || busy}><Icon name="send" /></button>
  </form>;
}

// ─── before anything is asked ────────────────────────────────────────────────

function Past({ list, name, file, onOpen, onAll }: { list: Brief[]; name: string; file?: string; onOpen: (id: string) => void; onAll?: () => void }) {
  if (!list.length) return null;
  return <><h4>{name}</h4><ul className="past">{list.slice(0, 6).map((b) => <Row key={b.id} b={b} file={file} onOpen={onOpen} />)}</ul>{onAll && list.length > 6 && <button className="link" onClick={onAll}>See all {list.length}</button>}</>;
}

function AppHome({ app, file, info, brief, commands, onAsk, onPush, onOpen, onAll }: { app: string; file: string; onAll: () => void; info?: AppInfo; brief: Brief[]; commands: [string, string][]; onAsk: (c: string) => void; onPush: () => void; onOpen: (id: string) => void }) {
  const mine = commands.filter(([c]) => !OF_LOOPAR.includes(c));
  return <div className="home">
    <h2>{app === FRAMEWORK ? "The framework" : app}</h2>
    <p>{app === FRAMEWORK ? "What changes here reaches every app of this Loopar." : [info?.version && `Version ${info.version}`, info?.git ? (info.changed ? `${plural(info.changed, "file")} changed` : "nothing to commit") : "without a repository"].filter(Boolean).join(", ")}</p>
    <ul className="starts">{mine.map(([c, what]) => <li key={c}><button onClick={() => onAsk(c)}><b>{c}</b><span>{what}</span></button></li>)}{info?.git && <li><button onClick={onPush}><b>Push</b><span>See what changed, commit it and push it</span></button></li>}</ul>
    {file && <Past name={`About ${file.split("/").at(-1)}`} file={file} list={brief.filter((b) => file in b.files)} onOpen={onOpen} onAll={onAll} />}
    <Past name="Before" list={file ? brief.filter((b) => !(file in b.files)) : brief} onOpen={onOpen} onAll={onAll} />
  </div>;
}

function LooparHome({ l, brief, machine, onPower, onAsk, onOpen, onAll, onForget }: { l: Loopar; onAll: () => void; brief: Brief[]; machine: ReactNode; onPower: (what: string) => void; onAsk: (c: string) => void; onOpen: (id: string) => void; onForget: () => void }) {
  if (l.gone) return <div className="home"><h2>{l.name}</h2><p>{l.folder} isn't there any more. If it was moved, add it where it is now.</p><div className="acts"><button onClick={onForget}>Take it off the list</button></div></div>;
  const up = l.server?.status === "online";
  return <div className="home">
    <h2>{l.name}</h2>
    <p>{[l.folder, l.version && `Loopar ${l.version}`, l.mode === "production" ? "in production" : ""].filter(Boolean).join(", ")}</p>
    <div className="acts">{up ? <><button disabled={!!l.busy} onClick={() => onPower("restart")}><Icon name="again" />Restart</button><button disabled={!!l.busy} onClick={() => onPower("stop")}><Icon name="stop" />Stop</button></> : <button className="yes" disabled={!!l.busy} onClick={() => onPower("start")}><Icon name="play" />Start</button>}<small>{l.busy ? `It is ${l.busy}` : up && l.server!.since ? `Running for ${lasting(Date.now() - l.server!.since)} on port ${l.port}${l.server!.crashes ? `, after ${plural(l.server!.crashes, "crash", "crashes")}` : ""}` : l.server?.status === "errored" ? "It doesn't start: its log says why" : "Its server is stopped"}</small></div>
    {[...l.clashes, l.error].filter(Boolean).map((x) => <p key={x} className="note">{x.split("\n")[0]}</p>)}
    {l.sites.length > 0 && <><h4>Sites</h4><ul className="sites">{l.sites.map((s) => <li key={s.name}><i className={`lamp ${s.on && up ? "online" : "off"}`} /><span>{s.name}</span>{s.on ? <a href={s.url} target="_blank" rel="noreferrer">{hostOf(s)}</a> : <small>off</small>}</li>)}</ul></>}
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
  const [folded, setFolded] = useState<{ left: boolean; right: boolean }>(kept("folded", { left: false, right: false }));
  const fold = (side: "left" | "right", on?: boolean) => setFolded((f) => ({ ...f, [side]: on ?? !f[side] }));
  useEffect(() => keep("folded", folded), [folded]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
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

  // ─ the conversation that is open
  const last = turns.at(-1) ?? null;
  const read = useCallback(async () => {
    if (!open) return;
    try {
      const t = await get<Turn[]>("thread", open), end = t.at(-1);
      // It went on by itself: with the framework changed, back to the app.
      if (end?.next) { setOpen({ root: open.root, id: end.next }); return; }
      setTurns((was) => {
        const before = was.at(-1);
        if (end && before?.id === end.id && before.status === "running" && end.status !== "running") { setTimeout(() => ended(end)); }
        return t;
      });
    } catch (e) { say(e); }
  }, [open, say]);
  useEffect(() => { if (!open) setTurns([]); else void read(); }, [open, read]);
  useEvery(() => void read(), 600, !!open && last?.status === "running");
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

  const pick = (r: string, a: string) => { setRoot(r); setApp(a); setOpen(null); setPast(false); setPlace(null); setDraft(""); chosen.current = ""; if (tab === "proposal") setTab("site"); };
  const went = (r: string, t: Turn) => { setTurns((all) => [...all, t]); setOpen({ root: r, id: t.id }); if (r === root && t.app && t.app !== app) setApp(t.app); void loadApps(); };
  const send = async (text: string, whole = false) => {
    const turn = /^\/(start|stop|restart)\s*$/.exec(text);
    if (turn) { setDraft(""); return power(turn[1]!); }
    setSending(true);
    try { const t = await post<Turn>("ask", { root, app, text, session: open?.root === root ? open.id : undefined, look: whole ? null : look }); setPast(false); if (!open) setTurns([]); setDraft(""); went(root, t); }
    catch (e) { say(e); }
    setSending(false);
  };
  const power = async (what: string) => { try { const p = post("power", { root, what }); setTimeout(loadState, 150); await p; setTold({ text: { start: "It is running", stop: "It is stopped", restart: "It is running again" }[what]!, bad: false }); if (what !== "stop") setStamp((n) => n + 1); } catch (e) { say(e); } void loadState(); };
  const undoing = async (a: string) => {
    try {
      const u = await get<{ at: number; files: string[]; build: { site: string; part: string } | null } | null>("undo", { root, app: a });
      if (!u) return say(`Studio has changed nothing to undo in ${nameOf(a)}.`);
      setQuestion({ title: "Undo", yes: "Undo", text: u.build ? `What was made in ${a}${u.build.part ? ` (${u.build.part})` : ""} leaves ${u.build.site}, and its folders are kept aside in backups. If it has records already, nothing is touched.` : `This puts ${plural(u.files.length, "file")} of ${nameOf(a)} back as before what Studio wrote (${ago(u.at)}): ${u.files.slice(0, 6).map((f) => f.split("/").at(-1)).join(", ")}${u.files.length > 6 ? " and more" : ""}.`, go: () => { void post("undo", { root, app: a }).then(() => { setOpen(null); setStamp((n) => n + 1); setTold({ text: "It is back as it was", bad: false }); }, say); } });
    } catch (e) { say(e); }
  };
  const removing = (b: Brief) => setQuestion({ title: "Delete the conversation", yes: "Delete", text: `"${titleOf(b)}" leaves the history. What it wrote in the code stays.`, go: () => { void post("remove", { root, id: b.id }).then(() => { if (turns.some((t) => t.id === b.id)) setOpen(null); void loadApps(); }, say); } });
  const openPast = (id: string) => { setPast(false); setOpen({ root, id }); };
  const goTo = (f: string, line: number, spot?: Spot) => { const of = /^apps\/([^/]+)\//.exec(f)?.[1] ?? FRAMEWORK; if (of !== app && here.apps.some((a) => a.name === of)) setApp(of); setPlace({ file: f, line, spot, at: Date.now() }); setTab("code"); };
  const doing: Doing = {
    next: (id, what, picked) => { void post<Turn>("next", { root: open!.root === MACHINE ? root : open!.root, session: id, what, picked }).then((t) => went(root, t), say); },
    stop: (id) => { void post("stop", { root: open!.root, id }).then(() => void read(), say); },
    undo: (a) => void undoing(a),
    push: (a) => { setApp(a); setTab("push"); },
    look: (_id, f) => { setFile(f); setTab("proposal"); },
    open: goTo,
    leave: () => { setOpen(null); if (tab === "proposal") setTab("site"); },
    restart: () => void power("restart"),
    site: () => { const d = turns.at(-1)?.dir; if (d) pick(d, ""); setTab("site"); },
  };

  const live = here.sessions.find((s) => s.status === "running")?.app ?? null;
  const waiting = useMemo(() => { const seen = new Set<string>(), out = new Set<string>(); for (const s of here.sessions) { if (!seen.has(s.app) && s.waits) out.add(s.app); seen.add(s.app); } return out; }, [here.sessions]);
  const info = here.apps.find((a) => a.name === app);
  const brief = here.sessions.filter((s) => (app ? s.apps.includes(app) : !s.app || ["new", "build", "update", "update-now"].includes(s.task)));
  const proposal = last?.diffs?.length && last.waits && !last.applied ? last : null;
  const shown: Tab = tab === "proposal" && !proposal ? "site" : (tab === "push" || tab === "code") && !app ? "site" : tab;
  const working = last?.status === "running";
  const look = shown === "code" && !alone ? inFront : null, first = turns[0];

  if (lost) return <main className="alone"><Logo /><p>{lost}</p>{reconnect && <button className="yes" autoFocus onClick={reconnect}>Open it again</button>}</main>;
  if (!state) return <main className="alone"><Logo /></main>;
  const tabs: [Tab, string, string | number][] = [["site", "Site", ""], ...(app ? [["code", "Code", ""] as [Tab, string, string]] : []), ...(proposal ? [["proposal", "Proposal", proposal.diffs!.length] as [Tab, string, number]] : []), ...(app && info?.git ? [["push", "Push", info.changed || ""] as [Tab, string, string | number]] : []), ["log", "Log", ""]];
  const machine = state.machine && state.machine.task === "install" && (state.machine.status === "running" || Date.now() - (state.machine.endedAt ?? 0) < 600_000) ? <p className="aftermath"><button className="link" onClick={() => setOpen({ root: MACHINE, id: state.machine!.id })}>{state.machine.status === "running" ? "A Loopar is being installed" : "See the last install"}</button></p> : null;

  return <div className={`panels ${folded.left ? "no-left" : ""} ${folded.right ? "no-right" : ""}`}>
    <Side folded={folded.left} onFold={() => fold("left")} state={state} root={root} app={app} apps={here.apps} live={live} waiting={waiting} unfolded={unfolded} onUnfold={(a, on) => { if (a !== app) pick(root, a); setUnfolded(on); }} onSlot={setSlot} onPick={(r, a) => { if (a && r === root && a === app) setUnfolded(!unfolded); else { pick(r, a); if (a) setUnfolded(true); } }} onAnother={() => setDialog("another")} onModel={() => setDialog("model")} />
    <Splitter name="left" label="Width of the menu" />
    <section className="work">
      {l && !l.gone ? <>
        <header className="tabs">{folded.left && <Fold side="left" folded kind={live ? "live" : [...waiting].some(Boolean) ? "waits" : undefined} onFold={() => fold("left")} />}<div role="tablist">{tabs.map(([id, name, n]) => <button key={id} role="tab" aria-selected={id === shown} onClick={() => { setTab(id); if (id === "code" && tab !== "code") setUnfolded(true); }}>{name}{n !== "" && <small>{n}</small>}</button>)}</div>{folded.right && <Fold side="right" folded kind={working ? "live" : last?.waits ? "waits" : undefined} onFold={() => fold("right")} />}</header>
        <div className="panel" hidden={shown !== "site"}><Preview key={l.path} loopar={l} stamp={stamp} onPower={(w) => void power(w)} /></div>
        {app && <div className="panel" hidden={shown !== "code"}><Code key={`${root} ${app}`} root={root} app={app} locked={l.locked} place={place} shown={shown === "code"} slot={slot} onShow={() => setTab("code")} changed={info?.changed ?? 0} stamp={stamp} up={l.server?.status === "online"} onRestart={doing.restart} onFar={(f, at) => goTo(f, at.line, at)} onLook={setInFront} onAsk={setQuestion} onError={say} /></div>}
        {shown === "proposal" && proposal && <div className="panel"><Proposal root={root} turn={proposal} file={file} onFile={setFile} /></div>}
        {shown === "push" && <div className="panel"><Push key={`${root} ${app}`} root={root} app={app} stamp={stamp} hasModel={!!state.model} onDone={() => void loadApps()} onError={say} /></div>}
        {shown === "log" && <div className="panel"><Log root={root} onError={say} /></div>}
      </> : <>{(folded.left || folded.right) && <header className="tabs">{folded.left && <Fold side="left" folded onFold={() => fold("left")} />}<div />{folded.right && <Fold side="right" folded onFold={() => fold("right")} />}</header>}<div className="nothing" /></>}
    </section>
    <Splitter name="talk" label="Width of the conversation" />
    <main className="talk" inert={folded.right}>
      {l && !l.gone && <header>
        <h2 title={first && !past ? askedOf(first) : ""}>{past ? "History" : open ? first && askedOf(first).split("\n")[0] : "New conversation"}</h2>
        <button aria-label="History" title="History" aria-pressed={past} onClick={() => { setPast(!past); if (!past) void loadApps(); }}><Icon name="history" /></button>
        <button aria-label="New conversation" title="New conversation" disabled={!open && !past} onClick={() => { setPast(false); doing.leave(); }}><Icon name="plus" /></button>
        <Fold side="right" folded={false} onFold={() => fold("right")} />
      </header>}
      {past && l ? <History key={`${root} ${app}`} list={here.sessions} app={app} file={shown === "code" ? inFront?.file ?? "" : ""} onOpen={openPast} onRemove={removing} />
        : open ? <Thread turns={turns} root={open.root} doing={doing} /> : l ? (app ? <AppHome app={app} file={shown === "code" ? inFront?.file ?? "" : ""} onAll={() => setPast(true)} info={info} brief={brief} commands={state.commands} onAsk={(c) => { if (c === "/analyze") void send(c, true); else setDraft(`${c} `); }} onPush={() => setTab("push")} onOpen={openPast} /> : <LooparHome l={l} onAll={() => setPast(true)} brief={brief} machine={machine} onPower={(w) => void power(w)} onAsk={(c) => { if (c === "/update") void send(c); else setDraft(c); }} onOpen={openPast} onForget={() => { void post("forget", { root }).then(loadState); }} />)
        : <div className="home"><h2>No Loopar yet</h2><p>Each one adds itself when its server starts. Install the first one, or add one that is here already.</p><div className="acts"><button className="yes" onClick={() => setDialog("another")}>Install one</button></div>{machine}</div>}
      {l && !l.gone && !past && open?.root !== MACHINE && <Composer look={look} onDrop={() => setAlone(true)} commands={state.commands.filter(([c]) => app || OF_LOOPAR.includes(c))} busy={sending || working} draft={draft} setDraft={setDraft} onSend={(t) => void send(t)}
        hint={working ? "It is working on it" : open ? (last?.plan || proposal ? "Say what to change of it" : "Go on with it") : app ? `Ask about ${look ? "it" : app === FRAMEWORK ? "the framework" : app}, or say what to change` : "Choose an app on the left, or /new to make one"} />}
    </main>
    {dialog === "model" && <Model onClose={() => setDialog(null)} onSaved={() => { void loadState(); setTold({ text: "Saved", bad: false }); }} />}
    {dialog === "another" && <Another onClose={() => setDialog(null)} onStarted={() => { void loadState().then(async () => { const s = await get<State>("state"); if (s.machine) setOpen({ root: MACHINE, id: s.machine.id }); }); }} onAdded={(p) => { void loadState().then(() => pick(p, "")); }} />}
    {question && <Sure q={question} onClose={() => setQuestion(null)} />}
    {told && <div className={`toast ${told.bad ? "bad" : ""}`} role={told.bad ? "alert" : "status"}><p>{told.text}</p><button aria-label="Close" onClick={() => setTold(null)}><Icon name="close" /></button></div>}
  </div>;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
