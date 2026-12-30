/** What is at the right, besides the code: the site, what it proposes, what goes up and the log. */
import { useCallback, useEffect, useRef, useState } from "react";
import { get, hostOf, lasting, nameOf, plural, post, Refused, type AppInfo, type Fact, type Loopar, type Pushing, type Turn } from "./api.ts";
import { Diff } from "./code.tsx";
import { Icon, Splitter } from "./pieces.tsx";
import { Kind } from "./tree.tsx";
import { Wrap } from "./wrap.tsx";

// ─── the site ────────────────────────────────────────────────────────────────

const WIDTHS = { Computer: 0, Tablet: 834, Phone: 390 } as const;

export function Preview({ loopar, want, stamp, onPower }: { loopar: Loopar; want: { name: string; at: number } | null; stamp: number; onPower: (what: string) => void }) {
  const sites = loopar.sites.filter((s) => s.on);
  const [site, setSite] = useState(() => (sites.find((s) => s.controlPlane) ?? sites[0])?.name ?? "");
  /** Where it is shown, once this site is the one that is shown there. */
  const [at, setAt] = useState({ url: "", site: "" });
  /** Where it was taken to, and where it is: links move it too. */
  const [way, setWay] = useState("/desk"), [typed, setTyped] = useState("/desk"), is = useRef("/desk");
  const [width, setWidth] = useState<keyof typeof WIDTHS>("Computer");
  const frame = useRef<HTMLIFrameElement>(null);
  const up = loopar.server?.status === "online";
  const s = sites.find((x) => x.name === site) ?? sites[0];
  useEffect(() => { setWay(is.current); if (s && up) void post<{ url: string }>("preview", { root: loopar.path, site: s.name }).then((r) => setAt({ url: r.url, site: s.name }), () => setAt({ url: "", site: "" })); }, [loopar.path, s?.name, up]);
  useEffect(() => { if (want && sites.some((x) => x.name === want.name)) setSite(want.name); }, [want]);
  const go = (to: string) => { is.current = to; if (frame.current) frame.current.src = `${at.url}${to}`; };
  const reload = () => go(is.current);
  useEffect(() => {
    const hear = (e: MessageEvent) => { if (e.origin === at.url && e.source === frame.current?.contentWindow && e.data?.studio === "at") { is.current = String(e.data.at); setTyped(is.current); } };
    addEventListener("message", hear);
    return () => removeEventListener("message", hear);
  }, [at.url]);
  // What Studio wrote is seen without asking for it.
  useEffect(() => { if (stamp && at.url) reload(); }, [stamp]);
  if (!s) return <div className="nothing"><p>It has no site that is on. Turn one on from its terminal: <code>loopar tenant on dev</code></p></div>;
  if (!up) return <div className="nothing"><p>{loopar.busy ? `The server is ${loopar.busy}.` : "The server is stopped, and it is the one that shows the site."}</p>{!loopar.busy && <button className="yes" onClick={() => onPower("start")}>Start it</button>}</div>;
  return <div className="preview">
    <header>
      {sites.length > 1 && <select aria-label="Site" value={s.name} onChange={(e) => { setSite(e.target.value); setWay(is.current); }}>{sites.map((x) => <option key={x.name}>{x.name}</option>)}</select>}
      <form onSubmit={(e) => { e.preventDefault(); const to = typed.startsWith("/") ? typed : `/${typed}`; go(to); }}><span>{hostOf(s)}</span><input aria-label="Address" value={typed} onChange={(e) => setTyped(e.target.value)} spellCheck={false} /></form>
      <button aria-label="Load it again" title="Load it again" onClick={reload}><Icon name="again" /></button>
      <div className="pick" role="group" aria-label="Width">{Object.keys(WIDTHS).map((w) => <button key={w} aria-pressed={w === width} onClick={() => setWidth(w as "Phone")}>{w}</button>)}</div>
      <a className="button" href={`${s.url}${typed.startsWith("/") ? typed : "/"}`} target="_blank" rel="noreferrer" title="Open it in the browser" aria-label="Open it in the browser"><Icon name="out" /></a>
    </header>
    <div className="stage">{at.url && at.site === s.name && <iframe key={at.site} ref={frame} aria-label={`The site ${s.name}`} src={`${at.url}${way}`} style={WIDTHS[width] ? { width: WIDTHS[width], flex: "none" } : {}} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads" allow="clipboard-write" />}</div>
  </div>;
}

// ─── its server ──────────────────────────────────────────────────────────────

/** What it lacks to work, seen without an AI. */
function Standing({ l, see, onRun }: { l: Loopar; see: number; onRun: (of: string, name: string) => void }) {
  const [all, setAll] = useState<Fact[] | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const look = () => { setBusy(true); setError(""); void get<Fact[]>("standing", { root: l.path }).then(setAll, (e) => setError(e.message)).finally(() => setBusy(false)); };
  useEffect(() => { setAll(null); }, [l.path]);
  useEffect(() => { if (see) look(); }, [see, l.path]);
  const wrong = all?.filter((f) => f.ok === false).length ?? 0;
  return <><h4>The project</h4>
    {all && <ul className="facts">{[...all].sort((a, b) => Number(a.ok !== false) - Number(b.ok !== false)).map((f) => <li key={`${f.of} ${f.name}`} className={f.ok === false ? "bad" : f.ok ? "good" : ""}><b>{f.name}</b><span>{f.say}{f.command && <em>{f.command}{f.in ? ` in ${f.in}` : ""}</em>}</span>{f.command && <button className="link" disabled={busy} onClick={() => onRun(f.of, f.name)}>Run it</button>}</li>)}</ul>}
    {error && <p className="bad">{error}</p>}
    <div className="acts"><button disabled={busy} onClick={look}>{busy ? "Looking" : all ? "Look again" : "See its state"}</button>{all && !busy && <small>{wrong ? `${plural(wrong, "thing")} to put right` : "Nothing is missing"}</small>}</div></>;
}

export function Server({ l, see, onRun, onPower, onSee }: { l: Loopar; /** When it was asked for from another place. */ see: number; onRun: (of: string, name: string) => void; onPower: (what: string) => void; onSee: (site: string) => void }) {
  const s = l.server, up = s?.status === "online";
  return <div className="server"><div>
    <h2><i className={`lamp ${l.busy ? "busy" : s?.status ?? "off"}`} />{l.busy ? `It is ${l.busy}` : up ? "Running" : s?.status === "errored" ? "It doesn't start" : "Stopped"}</h2>
    <p>{[up && s!.since && `for ${lasting(Date.now() - s!.since)}`, l.port && `on port ${l.port}`, l.mode === "production" ? "in production" : "in development", up && s!.rss && `${Math.round(s!.rss / 1024 ** 2)} MB`, s?.crashes && `after ${plural(s.crashes, "crash", "crashes")}`, s?.status === "errored" && "its log says why"].filter(Boolean).join(", ")}</p>
    <div className="acts">{up ? <><button disabled={!!l.busy} onClick={() => onPower("restart")}><Icon name="again" />Restart</button><button disabled={!!l.busy} onClick={() => onPower("stop")}><Icon name="stop" />Stop</button></> : <button className="yes" disabled={!!l.busy} onClick={() => onPower("start")}><Icon name="play" />Start</button>}</div>
    {[...l.clashes, l.error].filter(Boolean).map((x) => <p key={x} className="note">{x.split("\n")[0]}</p>)}
    {l.sites.length > 0 && <><h4>Sites</h4><ul className="sites">{l.sites.map((x) => <li key={x.name}><i className={`lamp ${x.on && up ? "online" : "off"}`} />{x.on && up ? <button title="See it here" onClick={() => onSee(x.name)}>{x.name}</button> : <span>{x.name}</span>}{x.on ? <a href={x.url} target="_blank" rel="noreferrer" title="Open it in the browser">{hostOf(x)}<Icon name="out" /></a> : <small>off</small>}</li>)}</ul></>}
    <Standing l={l} see={see} onRun={onRun} />
  </div></div>;
}

// ─── what it proposes ────────────────────────────────────────────────────────

export function Proposal({ root, turn, file, onFile }: { root: string; turn: Turn; file: string; onFile: (f: string) => void }) {
  const [all, setAll] = useState<{ path: string; before: string | null; after: string }[]>([]);
  useEffect(() => { void get<typeof all>("changes", { root, id: turn.id }).then(setAll, () => setAll([])); }, [root, turn.id]);
  const now = all.find((c) => c.path === file) ?? all[0];
  return <div className="side">
    <nav className="files" aria-label="Files it changes"><ul>{turn.diffs!.map((d) => <li key={d.path}><button className={d.path === now?.path ? "on" : ""} title={d.path} onClick={() => onFile(d.path)}><Kind path={d.path} /><span>{d.path.split("/").at(-1)}</span><ins>+{d.added}</ins>{d.removed > 0 && <del>−{d.removed}</del>}</button></li>)}</ul></nav>
    <Splitter name="list" label="Width of the list" />
    <section>{now && <><p className="where"><span>{now.path}{now.before === null && " (new)"}</span><Wrap /></p><Diff key={now.path} {...now} /></>}</section>
  </div>;
}

// ─── what goes up ────────────────────────────────────────────────────────────

const THINKING = "Writing the message";

/** What was being written for each, while another is looked at. */
const written = new Map<string, string>();

export function Push({ root, app, repos, onRepo, stamp, hasModel, onDone, onError }: { root: string; app: string; /** All there are: each has its own commits. */ repos: AppInfo[]; onRepo: (app: string) => void; stamp: number; hasModel: boolean; onDone: () => void; onError: (e: unknown) => void }) {
  const [q, setQ] = useState<Pushing | null>(null);
  const [error, setError] = useState("");
  const [on, setOn] = useState(new Set<string>());
  const [file, setFile] = useState("");
  const [diff, setDiff] = useState<{ path: string; before: string | null; after: string } | null>(null);
  const [message, setMessage] = useState(() => written.get(`${root} ${app}`) ?? "");
  useEffect(() => { written.set(`${root} ${app}`, message); }, [message]);
  const sent = useRef(false);
  const [bump, setBump] = useState<Pushing["bump"]>("none");
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState<{ done: string[]; error: string } | null>(null);
  const [secrets, setSecrets] = useState("");
  const read = useCallback(() => {
    get<Pushing>("push", { root, app }).then((r) => {
      setQ(r); setError(""); setOn(new Set(r.files.filter((f) => f.on).map((f) => f.path))); setBump(r.bump); setMessage((m) => m || (sent.current ? "" : r.message));
      setFile((f) => (r.files.some((x) => x.path === f) ? f : r.files[0]?.path ?? ""));
    }, (e) => setError(e.message));
  }, [root, app]);
  useEffect(read, [read, stamp]);
  useEffect(() => { setDiff(null); if (file) void get<typeof diff>("diff", { root, app, path: file }).then(setDiff, () => setDiff(null)); }, [file, root, app, q]);
  // Those that have something and, at the end, the others.
  const has = repos.filter((r) => r.changed || r.ahead || r.name === app), rest = repos.filter((r) => !has.includes(r));
  const list = repos.length > 1 && <div className="repos"><ul aria-label="Repositories">{has.map((r) => <li key={r.name}><button aria-current={r.name === app} onClick={() => onRepo(r.name)}><span>{nameOf(r.name)}</span><small>{r.branch ?? "at a version"}</small>{r.ahead > 0 && <small title={`${plural(r.ahead, "commit")} not pushed`}><Icon name="up" />{r.ahead}</small>}{r.changed > 0 && <em>{r.changed}</em>}</button></li>)}</ul>{rest.length > 0 && <select aria-label="Another repository" value="" onChange={(e) => onRepo(e.target.value)}><option value="">{rest.length} more without changes</option>{rest.map((r) => <option key={r.name} value={r.name}>{nameOf(r.name)}</option>)}</select>}</div>;
  if (error || !q) return <div className="side"><nav className="files push">{list}<p className="empty">{error || "Seeing what changed"}</p></nav><Splitter name="list" label="Width of the list" /><section /></div>;
  const chosen = q.files.filter((f) => on.has(f.path)).map((f) => f.path);
  const send = async (only: boolean, anyway = false) => {
    setBusy(only ? "Committing" : "Pushing"); setSecrets("");
    try { const r = await post<{ done: string[]; error: string }>("push", { root, app, files: chosen, message, bump, only, anyway }); setDone(r); if (r.done.length) { sent.current = true; setMessage(""); onDone(); } read(); }
    catch (e) { if (e instanceof Refused && e.code === "SECRETS") setSecrets(`${only ? "c" : "p"}${e.message}`); else onError(e); }
    setBusy("");
  };
  const thinking = busy === THINKING, suggest = async () => { setBusy(THINKING); try { setMessage((await post<{ message: string }>("message", { root, app, files: chosen })).message); } catch (e) { onError(e); } setBusy(""); };
  const flip = (p: string) => setOn((s) => { const n = new Set(s); if (!n.delete(p)) n.add(p); return n; });
  const next = bump !== "none" ? q.versions[bump] : null;
  return <div className="side">
    <nav className="files push" aria-label="What changed">
      {list}
      {done && <div className={`told ${done.error ? "bad" : "good"}`}>{done.done.map((d, i) => <p key={i}>{d}</p>)}{done.error && <p>{done.error}</p>}</div>}
      {q.files.length ? <ul>{q.files.map((f) => <li key={f.path} className="ticked"><input type="checkbox" aria-label={`Include ${f.path}`} checked={on.has(f.path)} onChange={() => flip(f.path)} /><button className={f.path === file ? "on" : ""} title={f.path} onClick={() => setFile(f.path)}><Kind path={f.path} /><span>{f.path.split("/").at(-1)}</span>{f.untracked && <small>new</small>}<ins>+{f.added}</ins>{f.removed > 0 && <del>−{f.removed}</del>}</button></li>)}</ul>
        : <p className="empty">Nothing changed since the last commit.{q.ahead ? ` ${plural(q.ahead, "commit")} not pushed yet.` : ""}</p>}
      <form onSubmit={(e) => { e.preventDefault(); void send(false); }}>
        {q.files.length > 0 && <>
          <div className="message"><textarea aria-label="Message of the commit" placeholder="What changes, in a line" rows={3} value={message} onChange={(e) => setMessage(e.target.value)} />
            <button type="button" className={thinking ? "thinking" : ""} aria-label="Write it with AI" title={!hasModel ? "To write it with AI, choose a model first" : !chosen.length ? "Choose at least one file" : thinking ? "Writing it" : "Write it with AI, from the files that are chosen"} disabled={!hasModel || !!busy || !chosen.length} onClick={() => void suggest()}><Icon name="spark" /></button></div>
          {q.versions.patch && <label className="version">Version<select value={bump} onChange={(e) => setBump(e.target.value as "none")}><option value="none">{q.version.current}, as it is</option><option value="patch">{q.versions.patch}</option><option value="minor">{q.versions.minor}</option></select></label>}
          {q.version.entities && bump === "none" && q.version.current === q.version.committed && <p className="note">An entity changed: sites only take it with a new version.</p>}
        </>}
        <p className="who">{q.who.name ? `${q.who.name}${q.who.account ? `, with the account ${q.who.account}` : ""}` : "Git doesn't know who you are here"}{q.remote ? ` to ${q.remote.replace(/^https:\/\//, "").replace(/\.git$/, "")}` : ""}{q.behind > 0 && <b className="bad"> {plural(q.behind, "commit")} there that you don't have</b>}</p>
        {!q.remote && <p className="note">It has no repository to push to yet: it can only be committed here.</p>}
        {secrets && <div className="told bad"><p>There seem to be keys in it: {secrets.slice(1)}. A key in a repository stays in its history.</p><button type="button" onClick={() => void send(secrets[0] === "c", true)}>Send it anyway</button></div>}
        <div className="acts"><button className="yes" disabled={!!busy || !q.remote || (!chosen.length && !q.ahead)}><Icon name="up" />{busy || (chosen.length ? `Commit and push${next ? ` ${next}` : ""}` : "Push")}</button>{chosen.length > 0 && <button type="button" disabled={!!busy} onClick={() => void send(true)}>Only commit</button>}</div>
      </form>
    </nav>
    <Splitter name="list" label="Width of the list" />
    <section>{diff ? <><p className="where"><span>{diff.path}</span><Wrap /></p><Diff key={`${diff.path}${stamp}`} {...diff} /></> : <div className="nothing"><p>{file ? "This file isn't text that can be shown." : "Choose a file to see what changed in it."}</p></div>}</section>
  </div>;
}

// ─── the log ─────────────────────────────────────────────────────────────────

export function Log({ root, onError }: { root: string; onError: (e: unknown) => void }) {
  const [lines, setLines] = useState<{ at: string; text: string; bad: boolean }[]>([]);
  const [only, setOnly] = useState(false);
  const box = useRef<HTMLDivElement>(null), end = useRef(true);
  useEffect(() => {
    let left = false;
    const read = () => get<{ lines: typeof lines }>("log", { root }).then((r) => { if (!left) setLines(r.lines); }, onError);
    void read();
    const t = setInterval(read, 2000);
    return () => { left = true; clearInterval(t); };
  }, [root]);
  useEffect(() => { if (end.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, [lines, only]);
  const shown = only ? lines.filter((l) => l.bad || /error|❌|failed/i.test(l.text)) : lines;
  return <div className="log">
    <header><label><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />Only what went wrong</label></header>
    <div ref={box} onScroll={(e) => { const b = e.currentTarget; end.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40; }} tabIndex={0}>
      {shown.map((l, i) => <p key={i} className={l.bad ? "bad" : ""}><time title={l.at}>{l.at.slice(11, 19)}</time>{l.text}</p>)}
      {!shown.length && <p className="empty">{only ? "Nothing went wrong in what is kept of it." : "Its log is empty."}</p>}
    </div>
  </div>;
}
