/** The conversation: what was asked, what it is doing or did, and what waits for you. A detour by the framework goes beside. */
import { useLayoutEffect, useRef, useState } from "react";
import { failedOf, partsOf, toldOf } from "../../lib/activity.ts";
import { FRAMEWORK, lasting, money, nameOf, plural, STUDIO, type Turn } from "./api.ts";
import { Given } from "./attach.tsx";
import { Dialog, Diamond, Icon, keep, kept } from "./pieces.tsx";
import { Kind } from "./tree.tsx";
import { Line, Words } from "./words.tsx";

export interface Doing {
  next: (id: string, what: "approve" | "fix" | "correct" | "ran" | "stronger", picked?: number[]) => void;
  stop: (id: string) => void;
  discard: (id: string) => void;
  /** The command it asked for, in a terminal. */
  run: (id: string) => void;
  halt: (term: string) => void;
  review: (l: Turn["looked"][number]) => void;
  undo: (app: string) => void;
  push: (app: string) => void;
  /** The proposal, side by side. */
  look: (id: string, file: string) => void;
  open: (file: string, line: number) => void;
  leave: () => void;
  site: () => void;
  /** Studio, from its folder. */
  build: () => void;
  restart: () => void;
}

const ASKED: Record<string, (t: Turn) => string> = {
  apply: (t) => `Write it: ${t.summary}`, build: (t) => `Make it: ${t.summary}`, "update-now": () => "Bring it up to date",
  analyze: (t) => `Check ${nameOf(t.app)}${t.text ? `: ${t.text}` : ""}`, repair: (t) => `Repair ${nameOf(t.app)}${t.text ? `: ${t.text}` : ""}`,
};
export const linesOf = (l: { from: number; to: number }) => (l.from ? `, line${l.to > l.from ? `s ${l.from} to ${l.to}` : ` ${l.from}`}` : "");
export const askedOf = (t: Turn) => t.title || ASKED[t.task]?.(t) || t.text;

/** What kind of thing each step was, seen before it is read. */
const SIGN = { think: "think", read: "file", guide: "book", search: "find", compare: "compare", see: "eye", edit: "pencil", check: "check" } as const;
/** The steps that say nothing of their kind, of a check: Types, Layers, Tests. */
const signOf = (kind = "") => SIGN[kind as keyof typeof SIGN] ?? "step";

function Steps({ t }: { t: Turn }) {
  const live = t.status === "running";
  const [open, setOpen] = useState(false);
  /** Under way, the way it has come is seen or not, as you left it the last time. */
  const [way, setWay] = useState<boolean>(() => kept("way", false));
  if (!t.steps.length) return null;
  const told = toldOf(t.steps);
  const row = (s: Turn["steps"][number], i: number) => <li key={i} className={s.state}><Icon name={signOf(s.did?.kind)} /><span>{s.label}</span>{s.note && <em>{s.note}</em>}{(s.ms ?? 0) >= 1000 && <time>{lasting(s.ms!)}</time>}</li>;
  if (live) {
    // What it does now, in a line; and over it, what it did before.
    const now = t.steps.at(-1)!, before = told.filter((s) => s !== now), secs = Date.now() - now.at;
    const line = <><Icon name={signOf(now.did?.kind)} /><span className="now" aria-live="polite" title={now.label}>{now.label}</span>{secs >= 3000 && <time>{lasting(secs)}</time>}</>;
    return <div className="going">
      {way && before.length > 0 && <ol className="steps">{before.map(row)}</ol>}
      {before.length ? <button className="activity run" aria-expanded={way} title={way ? "Show only what it does now" : "Show all it did"} onClick={() => { setWay(!way); keep("way", !way); }}>{line}{!way && <small>{plural(before.length, "step")} before</small>}<Icon name="chevron" /></button> : <p className="activity run">{line}</p>}
    </div>;
  }
  const parts = partsOf(t.steps), failed = failedOf(t.steps);
  if (!parts.length) return null;
  const text = <span className="parts">{parts.map((p, i) => <span key={i}><Icon name={signOf(p.kind)} />{i ? p.text : p.text[0]!.toUpperCase() + p.text.slice(1)}</span>)}{failed > 0 && <span className="bad">{failed} failed</span>}</span>;
  if (told.length === 1 && !told[0]!.note) return <p className="activity" title={told[0]!.label}>{text}</p>;
  return <div className="folded">
    <button className="activity" aria-expanded={open} onClick={() => setOpen(!open)}>{text}<Icon name="chevron" /></button>
    {open && <ol className="steps">{told.map(row)}</ol>}
  </div>;
}

/** The pages it looked at, as they were. */
function Looked({ t, root, doing }: { t: Turn; root: string; doing: Doing }) {
  const [big, setBig] = useState<Turn["looked"][number] | null>(null);
  if (!t.looked?.length) return null;
  // One beside the other: how it was, and how it is.
  const pair = t.looked.some((l) => l.before), told = (l: Turn["looked"][number]) => `${pair ? (l.before ? "Before" : "Now") : l.at}`;
  const src = (shot: string) => `/api/shot?${new URLSearchParams({ root, name: shot })}`;
  return <>
    <ul className={`looked ${pair ? "pair" : ""}`}>{t.looked.map((l) => <li key={l.shot} className={l.phone ? "phone" : ""}><button title={`${l.at}, as it was`} onClick={() => setBig(l)}><img src={src(l.shot)} alt={`${l.at}, as it was`} loading="lazy" /></button><small className={l.wrong ? "bad" : ""}>{told(l)}{l.wrong > 0 && `, ${plural(l.wrong, "thing")} wrong`}</small></li>)}</ul>
    {big && <Dialog title={big.at} wide onClose={() => setBig(null)}><img className="big" src={src(big.shot)} alt="" /><div className="acts"><button className="yes" autoFocus onClick={() => setBig(null)}>Close</button>{!big.desk && <button disabled={t.status === "running"} onClick={() => { doing.review(big); setBig(null); }}>Send to review</button>}<small>{big.desk ? "It isn't sent to the model: it has your records." : big.sent ? "The model has seen it." : "The model has read this page, but hasn't seen its picture."}</small></div></Dialog>}
  </>;
}

const dearer = (t: Turn) => ((t.times ?? 0) > 1 ? ` (${t.times}× the price)` : "");
function Findings({ t, last, files, doing }: { t: Turn; last: boolean; files: string[]; doing: Doing }) {
  const said = (text: string) => <Line text={text} files={files} onOpen={doing.open} />;
  const list = t.findings!;
  const [on, setOn] = useState(() => new Set(list.flatMap((f, i) => (f.fix && f.level !== "low" ? [i] : []))));
  const flip = (i: number) => setOn((s) => { const n = new Set(s); if (!n.delete(i)) n.add(i); return n; });
  if (!list.length) return null;
  return <>
    <ul className="findings">{list.map((f, i) => <li key={i} className={f.level}>
      <label>{f.fix && last ? <input type="checkbox" checked={on.has(i)} onChange={() => flip(i)} /> : <i />}<b>{said(f.title)}</b></label>
      <p>{said(f.why)}</p>
      {f.file && <button className="link" onClick={() => doing.open(f.file, f.line)}>{f.file}{f.line ? `:${f.line}` : ""}</button>}
      {!f.fix && <small>It takes a decision of yours, or a change outside this app.</small>}
    </li>)}</ul>
    {last && list.some((f) => f.fix) && <div className="acts"><button className="yes" disabled={!on.size} onClick={() => doing.next(t.id, "fix", [...on])}>Fix {on.size === 1 ? "it" : `these ${on.size}`}</button></div>}
  </>;
}

function Plan({ t }: { t: Turn }) {
  const v = t.plan!.view;
  return <div className="plan">
    {v.modules.length > 0 && <p>Modules: {v.modules.join(", ")}</p>}
    <dl>{v.entities.map((e) => <div key={e.name}><dt>{e.name}{!e.new && <small> changes</small>}</dt><dd>{e.purpose}<span>{e.fields.join(", ")}</span></dd></div>)}</dl>
    {v.pages.length > 0 && <p>Pages: {v.pages.join(", ")}</p>}
    {!!v.needs?.length && <p>It comes to need: {v.needs.join(", ")}</p>}
    {!!v.removes?.length && <p className="bad">Taken away, with what they hold: {v.removes.join(", ")}</p>}
    {v.next && <p>After it: {v.next}</p>}
  </div>;
}

function Checks({ t, doing }: { t: Turn; doing: Doing }) {
  const bad = (t.checks || []).filter((c) => !c.ok);
  if (!bad.length || t.findings) return null;
  return <ul className="findings">{bad.flatMap((c) => (c.problems.length ? c.problems.slice(0, 12).map((p, i) => <li key={`${c.name}${i}`} className="high"><p>{p.text}</p>{p.line > 0 && <button className="link" onClick={() => doing.open(p.file, p.line)}>{p.file}:{p.line}</button>}</li>) : [<li key={c.name} className="high"><b>{c.name}: {c.note}</b>{c.output && <pre>{c.output.slice(-1500)}</pre>}</li>]))}</ul>;
}

/** The one in use isn't getting it right, and there is another above it. */
const Stronger = ({ t, doing }: { t: Turn; doing: Doing }) => (t.higher ? <button onClick={() => doing.next(t.id, "stronger")}>Try with {t.higher}{t.alone && ", without review"}{dearer(t)}</button> : null);

/** What it gave in a closed copy, before anything is written. */
function TriedIt({ t, doing }: { t: Turn; doing: Doing }) {
  const it = t.tried;
  if (!it || t.applied || t.discarded || !t.diffs?.length) return null;
  if (it.why) return <p className="tried"><Icon name="step" /><span>It wasn't tried in a copy. {it.why}</span></p>;
  const bad = it.checks.filter((c) => !c.ok), tests = it.checks.some((c) => c.name === "tests"), names = ["types", "layers", ...(tests ? [plural(it.files.length, "test file")] : [])];
  return <>
    <p className={`tried ${bad.length ? "bad" : "good"}`} title={it.files.join("\n")}><Icon name={bad.length ? "close" : "check"} /><span>{bad.length ? `Tried in a copy, and it isn't right: ${bad.map((c) => `${c.name}, ${c.note}`).join("; ")}` : `Tried in a copy: ${names.slice(0, -1).join(", ")} and ${names.at(-1)} pass${tests ? "" : ". No test names what it changes"}`}</span></p>
    {bad.length > 0 && <ul className="findings">{bad.flatMap((c) => c.problems.slice(0, 12).map((p, i) => <li key={`${c.name}${i}`} className="high"><p>{p.text}</p>{p.line > 0 && <button className="link" onClick={() => doing.open(p.file, p.line)}>{p.file}:{p.line}</button>}</li>))}</ul>}
  </>;
}

/** What the other model said, round by round. */
/** Who made it is who reviewed it. */
const itself = (t: Turn) => (t.model && t.reviews?.at(-1)?.by === t.model ? ", the same that made it" : "");

function Reviewed({ t, files, doing }: { t: Turn; files: string[]; doing: Doing }) {
  const [open, setOpen] = useState(false), all = t.reviews ?? [];
  // While it goes on, its steps say it.
  if (t.status === "running" || !t.review || !["change", "repair", "analyze"].includes(t.task) || t.next || t.command) return null;
  if (!all.length) return t.status === "done" ? <p className="tried"><Icon name="eye" /><span>Not reviewed: it changes nothing, and says nothing of the code to check</span></p> : null;
  const r = all.at(-1)!, words = !t.diffs?.length, fixed = r.fixed ?? [], said = (text: string) => <Line text={text} files={files} onOpen={doing.open} />;
  const notes = r.objections.length ? plural(r.objections.length, "note") : "", who = `Reviewed by ${r.by}${itself(t)}`;
  const how = r.error ? `${r.by ? `${r.by} couldn't review it` : "It wasn't reviewed"}. ${r.error}` : words ? `${who}: ${notes ? `${plural(r.objections.length, "thing")} put right in the answer` : "it finds nothing wrong"}`
    : `${who}: ${fixed.length ? `it corrected ${plural(fixed.length, "thing")}, proved with a test${notes && `, and leaves ${notes}`}` : notes ? `it proves nothing wrong, and leaves ${notes}` : "it finds nothing wrong"}`;
  const one = (o: (typeof fixed)[number], kind: string) => <div key={kind + o.title}><small>{kind}</small><b>{said(o.title)}</b><p>{said(o.why)}</p>{o.file && <button className="link" onClick={() => doing.open(o.file, o.line)}>{o.file}{o.line ? `:${o.line}` : ""}</button>}</div>;
  return <div className="reviewed">
    <button className={`tried ${r.error ? "warn" : "good"}`} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="eye" /><span>{how}</span><Icon name="chevron" /></button>
    {open && <div className="said">{r.said && <p>{said(r.said)}</p>}{fixed.map((o) => one(o, "Corrected"))}{r.objections.map((o) => one(o, words ? "Put right" : "Note"))}{!words && !!notes && <p>If you want a note corrected, say it below.</p>}</div>}
  </div>;
}

function Actions({ t, doing }: { t: Turn; doing: Doing }) {
  const yes = (label: string, what: "approve" | "correct" = "approve") => <button className="yes" autoFocus onClick={() => doing.next(t.id, what)}>{label}</button>;
  const discard = <button onClick={() => doing.discard(t.id)}>Discard</button>;
  const no = (label: string) => <button onClick={doing.leave}>{label}</button>;
  if (t.status === "running") return t.task === "update-now" ? null : <div className="acts"><button onClick={() => doing.stop(t.id)}><Icon name="stop" />Stop</button></div>;
  if (t.next) return null;
  if (t.command) {
    const { state, term, risky } = t.command;
    if (t.discarded) return null;
    if (state === "running") return <div className="acts"><button onClick={() => doing.halt(term!)}><Icon name="stop" />Stop</button><small>It is running in the terminal. When it ends, the assistant goes on.</small></div>;
    if (state === "done") return <div className="acts"><button className="yes" onClick={() => doing.next(t.id, "ran")}>Go on with what it said</button></div>;
    return <><div className="acts"><button className="yes" autoFocus={!risky} onClick={() => doing.run(t.id)}><Icon name="play" />Run</button><button onClick={() => doing.discard(t.id)}>Skip</button><small>What it says goes to the model.</small></div></>;
  }
  if (t.discarded) return <p className="words">Discarded. Nothing was written.</p>;
  if (t.plan) return <div className="acts">{yes("Make it")}{discard}<small>Or say below what to change.</small></div>;
  if (t.to) return <div className="acts">{yes("Bring it up to date")}{no("Not now")}</div>;
  if (t.diffs?.length && !t.applied && t.waits) return <div className="acts">{yes("Apply")}{discard}<small>Or say below what to change.</small></div>;
  if (t.task === "install" && t.status === "done") return <div className="acts"><button className="yes" onClick={doing.site}>Open it</button></div>;
  if (t.applied && (t.task === "apply" || t.task === "build")) {
    const bad = t.checks?.some((c) => !c.ok);
    return <div className="acts">
      {(bad || t.doubt) && t.corrects ? yes(t.by ? `Correct it with ${t.by}` : "Correct it", "correct") : null}
      <Stronger t={t} doing={doing} />
      {!bad && t.app === STUDIO && <button className="yes" onClick={doing.build}>Build it</button>}
      {!bad && t.task === "apply" && <button className={t.doubt || t.app === STUDIO ? "" : "yes"} onClick={() => doing.push(t.app)}><Icon name="up" />Push</button>}
      {t.stale && <button onClick={doing.restart}><Icon name="again" />Restart the server</button>}
      <button onClick={() => doing.undo(t.app)}><Icon name="undo" />Undo</button>
    </div>;
  }
  return t.higher ? <div className="acts"><Stronger t={t} doing={doing} /></div> : null;
}

const ENDED = (c: NonNullable<Turn["command"]>, skipped?: boolean) => (skipped ? "Skipped" : c.state === "running" ? "Running" : c.state !== "done" ? "" : c.stopped ? "Stopped" : c.code ? `Ended with ${c.code}` : "Ended well");

/** What it asks to run, whole, as it is run. */
function Asked({ t }: { t: Turn }) {
  const c = t.command!, end = ENDED(c, t.discarded);
  return <figure className={`command ${c.risky ? "risky" : ""}`}>
    <pre><code>{c.line}</code></pre>
    <figcaption>{end ? <b className={c.state === "done" && c.code ? "bad" : ""}>{end}</b> : c.risky && <b className="warn">It may delete, change or send something: read it well.</b>}<span>in {t.app === STUDIO ? "the folder of Studio" : c.root || !t.app || t.app === FRAMEWORK ? "the folder of the Loopar" : `apps/${t.app}`}</span></figcaption>
  </figure>;
}

const kindOf = (t: Turn, last: boolean) => (t.status === "running" || (last && t.command?.state === "running") ? "live" : t.status === "failed" || t.checks?.some((c) => !c.ok && t.applied) ? "bad" : last && t.waits ? "waits" : "done");

function One({ t, by, last, looks, files, root, doing }: { t: Turn; /** The model, where it changes. */ by: string; last: boolean; /** What was in front is told when it changes. */ looks: boolean; /** Those the conversation knows. */ files: string[]; root: string; doing: Doing }) {
  return <article className={`turn ${last ? "last" : ""}`}>
    <Diamond kind={kindOf(t, last)} />
    <h3>{askedOf(t)}</h3>
    {t.model && (t.cost > 0 || by) && <p className="by" title={t.reviews?.length ? "What it cost, with its review" : "What it cost"}>{t.model}{t.cost > 0 && `, ${money(t.cost)}`}{!!t.reviews?.length && !t.reviews.at(-1)!.error && " with its review"}</p>}
    {t.look && looks && <button className="with" title={t.look.file} onClick={() => doing.open(t.look!.file, t.look!.from)}><Kind path={t.look.file} />{t.look.file.split("/").at(-1)}{linesOf(t.look)}</button>}
    {!!t.attached?.length && <Given files={t.attached} root={root} />}
    <Steps t={t} />
    {t.error && <p className="bad words">{t.error}</p>}
    {t.status === "stopped" && <p className="words">{t.applied ? "Stopped. What was already written stays: undo it, if you don't want it." : "Stopped. Nothing was written."}</p>}
    {t.answer && <Words text={t.answer} files={files} onOpen={doing.open} />}
    {t.command && <Asked t={t} />}
    <Looked t={t} root={root} doing={doing} />
    {t.plan && <Plan t={t} />}
    {t.findings && <Findings key={t.id} t={t} last={last} files={files} doing={doing} />}
    <Checks t={t} doing={doing} />
    {!!t.list?.length && <ul className="made">{t.list.slice(0, 40).map((x, i) => <li key={i}>{x}</li>)}</ul>}
    {!!t.diffs?.length && <ul className="diffs">{t.diffs.map((d) => <li key={d.path}><button onClick={() => (last && !t.applied ? doing.look(t.id, d.path) : doing.open(d.path, 0))}><Kind path={d.path} /><span>{d.path.startsWith(`apps/${t.app}/`) ? d.path.slice(`apps/${t.app}/`.length) : d.path}</span><ins>+{d.added}</ins>{d.removed > 0 && <del>−{d.removed}</del>}</button></li>)}</ul>}
    <TriedIt t={t} doing={doing} />
    <Reviewed t={t} files={files} doing={doing} />
    {last && <Actions t={t} doing={doing} />}
  </article>;
}

export function Thread({ turns, root, doing }: { turns: Turn[]; root: string; doing: Doing }) {
  const box = useRef<HTMLDivElement>(null), near = useRef(true), last = turns.at(-1);
  // It stays at the end while you are there; it doesn't take you from what you read.
  useLayoutEffect(() => { const b = box.current; if (b && near.current) b.scrollTop = b.scrollHeight; }, [turns]);
  useLayoutEffect(() => { near.current = true; const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, [last?.id]);
  const files = [...new Set(turns.flatMap((t) => [...(t.seen ?? []), ...(t.diffs ?? []).map((d) => d.path), ...(t.look ? [t.look.file] : [])]))];
  const front = (t?: Turn) => (t?.look ? `${t.look.file} ${t.look.from} ${t.look.to}` : "");
  return <div className="thread" ref={box} onScroll={(e) => { const b = e.currentTarget; near.current = b.scrollHeight - b.scrollTop - b.clientHeight < 60; }}>
    {turns.map((t, i) => <One key={t.id} t={t} by={t.model && t.model !== (turns.slice(0, i).findLast((x) => x.model)?.model ?? (t.use ? "" : t.model)) ? t.model : ""} root={root} files={files} looks={front(t) !== front(turns[i - 1])} last={t === last} doing={doing} />)}
  </div>;
}
