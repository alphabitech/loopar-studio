/** What is at the right, besides the code: the site, what it proposes, what goes up and the log. */
import { useCallback, useEffect, useRef, useState } from "react";
import { get, hostOf, lasting, nameOf, plural, post, Refused, type AppInfo, type Fact, type Loopar, type Pushing, type Releasing, type Turn } from "./api.ts";
import { Diff } from "./code.tsx";
import { Dialog, Field, Icon, Logo, Splitter } from "./pieces.tsx";
import { Kind } from "./tree.tsx";
import { Wrap } from "./wrap.tsx";

// ─── the site ────────────────────────────────────────────────────────────────

const WIDTHS = { Computer: 0, Tablet: 834, Phone: 390 } as const;
const DEVICES: { name: keyof typeof WIDTHS; icon: "computer" | "tablet" | "phone" }[] = [
  { name: "Computer", icon: "computer" }, { name: "Tablet", icon: "tablet" }, { name: "Phone", icon: "phone" },
];

export function Preview({ loopar, want, stamp, onPower }: { loopar: Loopar; want: { name: string; at: number } | null; stamp: number; onPower: (what: string) => void }) {
  const sites = loopar.sites.filter((s) => s.on);
  const [site, setSite] = useState(() => (sites.find((s) => s.controlPlane) ?? sites[0])?.name ?? "");
  /** Where it is shown, once this site is the one that is shown there. */
  const [at, setAt] = useState({ url: "", site: "" });
  /** Where it was taken to, and where it is: links move it too. */
  const [way, setWay] = useState("/desk"), [typed, setTyped] = useState("/desk"), is = useRef("/desk");
  const [width, setWidth] = useState<keyof typeof WIDTHS>("Computer");
  const frame = useRef<HTMLIFrameElement>(null);
  /** The one that is there already: before it draws something, a page is white. */
  const [here, setHere] = useState("");
  const up = loopar.server?.status === "online";
  const s = sites.find((x) => x.name === site) ?? sites[0];
  useEffect(() => { setWay(is.current); if (s && up) void post<{ url: string }>("preview", { root: loopar.path, site: s.name }).then((r) => setAt({ url: r.url, site: s.name }), () => setAt({ url: "", site: "" })); }, [loopar.path, s?.name, up]);
  useEffect(() => { if (want && sites.some((x) => x.name === want.name)) setSite(want.name); }, [want]);
  /** The pages it went through, to go back. */
  const [trail, setTrail] = useState<string[]>([]);
  useEffect(() => { setTrail([]); }, [at.url, at.site]);
  const back = () => { const to = trail.at(-2); if (!to) return; setTrail((t) => t.slice(0, -1)); setTyped(to); go(to); };
  const go = (to: string) => { is.current = to; if (frame.current) frame.current.src = `${at.url}${to}`; };
  const reload = () => go(is.current);
  useEffect(() => {
    const hear = (e: MessageEvent) => { if (e.origin === at.url && e.source === frame.current?.contentWindow && e.data?.studio === "at") {
      const now = String(e.data.at);
      is.current = now; setTyped(now);
      // Back by itself, or one that takes the place of another, isn't one more.
      setTrail((t) => (t.at(-1) === now ? t : e.data.how === "same" ? [...t.slice(0, -1), now] : e.data.how === "back" && t.at(-2) === now ? t.slice(0, -1) : [...t, now].slice(-50)));
    } };
    addEventListener("message", hear);
    return () => removeEventListener("message", hear);
  }, [at.url]);
  // One that never ends of loading is seen as it is.
  useEffect(() => { if (!at.url || here === at.site) return; const t = setTimeout(() => setHere(at.site), 8000); return () => clearTimeout(t); }, [at.url, at.site, here]);
  // What Studio wrote is seen without asking for it.
  useEffect(() => { if (stamp && at.url) reload(); }, [stamp]);
  if (!s) return <div className="nothing"><p>It has no site that is on. Turn one on from its terminal: <code>loopar tenant on dev</code></p></div>;
  if (!up) return <div className="nothing"><p>{loopar.busy ? `The server is ${loopar.busy}.` : "The server is stopped, and it is the one that shows the site."}</p>{!loopar.busy && <button className="yes" onClick={() => onPower("start")}>Start it</button>}</div>;
  return <div className="preview">
    <header>
      {sites.length > 1 && <select aria-label="Site" value={s.name} onChange={(e) => { setSite(e.target.value); setWay(is.current); }}>{sites.map((x) => <option key={x.name}>{x.name}</option>)}</select>}
      <button aria-label="The page before" title="The page before" disabled={trail.length < 2} onClick={back}><Icon name="back" /></button>
      <form onSubmit={(e) => { e.preventDefault(); const to = typed.startsWith("/") ? typed : `/${typed}`; go(to); }}><span>{hostOf(s)}</span><input aria-label="Address" value={typed} onChange={(e) => setTyped(e.target.value)} spellCheck={false} /></form>
      <button aria-label="Load it again" title="Load it again" onClick={reload}><Icon name="again" /></button>
      <div className="pick" role="group" aria-label="Width">{DEVICES.map(({ name, icon }) => <button key={name} aria-label={name} title={name} aria-pressed={name === width} onClick={() => setWidth(name)}><Icon name={icon} /></button>)}</div>
      <a className="button" href={`${s.url}${typed.startsWith("/") ? typed : "/"}`} target="_blank" rel="noreferrer" title="Open it in the browser" aria-label="Open it in the browser"><Icon name="out" /></a>
    </header>
    <div className="stage">{at.url && at.site === s.name && <iframe key={at.site} ref={frame} className={here === at.site ? "" : "unseen"} onLoad={() => setHere(at.site)} aria-label={`The site ${s.name}`} src={`${at.url}${way}`} style={WIDTHS[width] ? { width: WIDTHS[width], flex: "none" } : {}} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads" allow="clipboard-write" />}{here !== s.name && <div className="waiting"><Logo moves /><span>Opening {hostOf(s)}</span></div>}</div>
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

const THERE = { published: "is published", running: "is being made and tried on GitHub", failed: "failed on GitHub: it isn't published", none: "is in the repository, and GitHub has published nothing of it yet", unknown: "is the last one" };
const MARK = { run: "think", ok: "check", fail: "close", wait: "history" } as const;

/** A version of what publishes itself with a tag (engine/release.ts). */
function Release({ root, app, changed, hasModel, onDone, onAsk }: { root: string; app: string; /** Read again when this is. */ changed: unknown; hasModel: boolean; onDone: () => void; onAsk: (text: string) => void }) {
  const [r, setR] = useState<Releasing | null>(null), [open, setOpen] = useState(false), [version, setVersion] = useState(""), [notes, setNotes] = useState(""), [busy, setBusy] = useState(""), [error, setError] = useState("");
  const was = useRef(false), done = useRef(onDone); done.current = onDone;
  const read = useCallback(() => get<Releasing | null>("release", { root, app }).then((x) => { setR(x); if (was.current && !x?.doing?.on) done.current(); was.current = !!x?.doing?.on; }, () => {}), [root, app]);
  useEffect(() => { void read(); }, [read, changed]);
  const on = !!r?.doing?.on, there = r?.there, going = there && (there.state === "running" || (there.state === "none" && r.doing?.tag === there.tag));
  useEffect(() => { if (!on && !going) return; const t = setInterval(() => { if (on || !document.hidden) void read(); }, on ? 1000 : 60_000); return () => clearInterval(t); }, [on, going, read]);
  if (!r) return null;
  const number = r.next.includes(version) ? version : r.next[0]!;
  const suggest = async () => { setBusy("notes"); try { setNotes((await post<{ notes: string }>("release-notes", { root, app })).notes); } catch (e: any) { setError(e.message); } setBusy(""); };
  const go = async () => { setBusy("go"); setError(""); try { await post("release", { root, app, version: number, notes }); setOpen(false); setNotes(""); await read(); } catch (e: any) { setError(e.message); } setBusy(""); };
  const step = (s: { name: string; state: keyof typeof MARK; note?: string }) => <li key={s.name} className={s.state}><Icon name={MARK[s.state]} /><span>{s.name}</span>{s.note && <em>{s.note}</em>}</li>;
  const job = r.doing, failed = there?.state === "failed" ? there : null;
  return <section className="release" aria-label="Release">
    <h4>Release</h4>
    {job && (job.on || job.error) ? <><p>{job.on ? `Preparing ${job.tag}` : `${job.tag} wasn't published`}</p><ol className="steps">{job.steps.map((s) => step({ name: s.label, state: s.state }))}</ol>{job.error && <p className="bad">{job.error}</p>}</>
      : <p>{there ? `${there.tag} ${THERE[there.state]}.` : "Nothing is published yet."}{r.version !== r.last && r.next[0] === r.version && ` ${r.version} is waiting.`}</p>}
    {!job?.on && !job?.error && !!there?.jobs.length && there.state !== "published" && <ol className="steps">{there.jobs.map((j) => step({ ...j, note: j.step }))}</ol>}
    {!!failed?.problems.length && <p className="bad">{failed.problems.join("\n")}</p>}
    {r.why && !on && <p className="who">{r.why}</p>}
    <div className="acts">
      <button type="button" disabled={on || !!r.why} onClick={() => { setError(""); setOpen(true); }}><Icon name="up" />New release</button>
      {there?.url && !on && <a href={there.url} target="_blank" rel="noreferrer">See it</a>}
      {(failed || job?.error) && !on && <button type="button" onClick={() => onAsk(job?.error ? `Releasing ${job.tag} stopped at "${job.steps.at(-1)?.label}":\n${job.error}\n\nFind why, and fix it.` : `The release ${failed!.tag} failed on GitHub:\n${failed!.jobs.filter((j) => j.state === "fail").map((j) => `- ${j.name}${j.step ? `, at "${j.step}"` : ""}`).join("\n")}\n${failed!.problems.join("\n")}\n\nIts workflow is in .github/workflows. Find why, and fix it.`)}>Ask the assistant</button>}
    </div>
    {open && <Dialog title="New release" onClose={() => setOpen(false)}>
      <form onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <Field label="Version" note={r.last ? `The last one is ${r.last}, ${plural(r.commits.length, "commit")} ago.` : "It is the first one."}><select value={number} onChange={(e) => setVersion(e.target.value)}>{r.next.map((v) => <option key={v} value={v}>{v}{v === r.version ? ", as package.json says" : ""}</option>)}</select></Field>
        <div className="field notes"><span>What it brings</span><div className="message"><textarea aria-label="What it brings" rows={9} value={notes} placeholder="It is read where it is downloaded" onChange={(e) => setNotes(e.target.value)} />
          <button type="button" className={busy === "notes" ? "thinking" : ""} aria-label="Write it with AI" title={hasModel ? "Write it with AI, from its commits" : "To write it with AI, choose a model first"} disabled={!hasModel || !!busy} onClick={() => void suggest()}><Icon name="spark" /></button></div></div>
        <p className="fine">Its checks and tests run here first. Then {tagged(number)} is pushed, and GitHub makes it and publishes it for everybody. A version that somebody downloaded can't be taken back.</p>
        {error && <p className="bad">{error}</p>}
        <div className="acts"><button className="yes" disabled={!!busy || !notes.trim()}>{busy === "go" ? "Starting" : `Publish ${number}`}</button><button type="button" onClick={() => setOpen(false)}>Cancel</button></div>
      </form>
    </Dialog>}
  </section>;
}
const tagged = (version: string) => `v${version}`;

export function Push({ root, app, repos, onRepo, stamp, hasModel, onDone, onAsk, onError }: { /** Words for the assistant, for you to send. */ onAsk: (text: string) => void; root: string; app: string; /** All there are: each has its own commits. */ repos: AppInfo[]; onRepo: (app: string) => void; stamp: number; hasModel: boolean; onDone: () => void; onError: (e: unknown) => void }) {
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
      <Release key={`${root} ${app}`} root={root} app={app} changed={q} hasModel={hasModel} onDone={() => { onDone(); read(); }} onAsk={onAsk} />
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
