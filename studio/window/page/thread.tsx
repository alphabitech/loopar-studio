/** The conversation: what was asked, what it is doing or did, and what waits for you. A detour by the framework goes beside. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { activityOf, toldOf } from "../../lib/activity.ts";
import { FRAMEWORK, lasting, nameOf, plural, type Turn } from "./api.ts";
import { Dialog, Diamond, Icon } from "./pieces.tsx";
import { Kind } from "./tree.tsx";
import { Words } from "./words.tsx";

export interface Doing {
  next: (id: string, what: "approve" | "fix" | "correct", picked?: number[]) => void;
  stop: (id: string) => void;
  undo: (app: string) => void;
  push: (app: string) => void;
  /** The proposal, side by side. */
  look: (id: string, file: string) => void;
  open: (file: string, line: number) => void;
  leave: () => void;
  site: () => void;
  restart: () => void;
}

const ASKED: Record<string, (t: Turn) => string> = {
  apply: (t) => `Write it: ${t.summary}`, build: (t) => `Make it: ${t.summary}`, "update-now": () => "Bring it up to date",
  analyze: (t) => `Check ${nameOf(t.app)}${t.text ? `: ${t.text}` : ""}`, repair: (t) => `Repair ${nameOf(t.app)}${t.text ? `: ${t.text}` : ""}`,
};
export const linesOf = (l: { from: number; to: number }) => (l.from ? `, line${l.to > l.from ? `s ${l.from} to ${l.to}` : ` ${l.from}`}` : "");
export const askedOf = (t: Turn) => t.title || ASKED[t.task]?.(t) || t.text;

function Steps({ t }: { t: Turn }) {
  const live = t.status === "running";
  const [open, setOpen] = useState(false);
  const end = useRef<HTMLOListElement>(null);
  useEffect(() => { if (live && end.current) end.current.scrollTop = end.current.scrollHeight; }, [t.steps.length, live]);
  if (!t.steps.length) return null;
  const told = toldOf(t.steps);
  const row = (s: Turn["steps"][number], i: number) => <li key={i} className={s.state}><span>{s.label}</span>{s.note && <em>{s.note}</em>}{(s.ms ?? 0) >= 1000 && <time>{lasting(s.ms!)}</time>}</li>;
  // That it thinks is seen while there is nothing else to see.
  if (live) return <ol className="steps live" ref={end} aria-live="polite">{(told.length ? told : t.steps.slice(-1)).map(row)}</ol>;
  const text = activityOf(t.steps);
  if (!text) return null;
  if (told.length === 1 && !told[0]!.note) return <p className="activity" title={told[0]!.label}>{text}</p>;
  return <div className="folded">
    <button className="activity" aria-expanded={open} onClick={() => setOpen(!open)}><span>{text}</span><Icon name="chevron" /></button>
    {open && <ol className="steps">{told.map(row)}</ol>}
  </div>;
}

/** The pages it looked at, as they were. */
function Looked({ t, root }: { t: Turn; root: string }) {
  const [big, setBig] = useState<Turn["looked"][number] | null>(null);
  if (!t.looked?.length) return null;
  // One beside the other: how it was, and how it is.
  const pair = t.looked.some((l) => l.before), told = (l: Turn["looked"][number]) => `${pair ? (l.before ? "Before" : "Now") : l.at}`;
  const src = (shot: string) => `/api/shot?${new URLSearchParams({ root, name: shot })}`;
  return <>
    <ul className={`looked ${pair ? "pair" : ""}`}>{t.looked.map((l) => <li key={l.shot} className={l.phone ? "phone" : ""}><button title={`${l.at}, as it was`} onClick={() => setBig(l)}><img src={src(l.shot)} alt={`${l.at}, as it was`} loading="lazy" /></button><small className={l.wrong ? "bad" : ""}>{told(l)}{l.wrong > 0 && `, ${plural(l.wrong, "thing")} wrong`}</small></li>)}</ul>
    {big && <Dialog title={big.at} wide onClose={() => setBig(null)}><img className="big" src={src(big.shot)} alt="" /><div className="acts"><button className="yes" autoFocus onClick={() => setBig(null)}>Close</button></div></Dialog>}
  </>;
}

function Findings({ t, last, doing }: { t: Turn; last: boolean; doing: Doing }) {
  const list = t.findings!;
  const [on, setOn] = useState(() => new Set(list.flatMap((f, i) => (f.fix && f.level !== "low" ? [i] : []))));
  const flip = (i: number) => setOn((s) => { const n = new Set(s); if (!n.delete(i)) n.add(i); return n; });
  if (!list.length) return null;
  return <>
    <ul className="findings">{list.map((f, i) => <li key={i} className={f.level}>
      <label>{f.fix && last ? <input type="checkbox" checked={on.has(i)} onChange={() => flip(i)} /> : <i />}<b>{f.title}</b></label>
      <p>{f.why}</p>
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

function Actions({ t, doing }: { t: Turn; doing: Doing }) {
  const yes = (label: string, what: "approve" | "correct" = "approve") => <button className="yes" autoFocus onClick={() => doing.next(t.id, what)}>{label}</button>;
  const no = (label: string) => <button onClick={doing.leave}>{label}</button>;
  if (t.status === "running") return t.task === "update-now" ? null : <div className="acts"><button onClick={() => doing.stop(t.id)}><Icon name="stop" />Stop</button></div>;
  if (t.next) return null;
  if (t.plan) return <div className="acts">{yes("Make it")}{no("Leave it")}<small>Or say below what to change.</small></div>;
  if (t.limit) return <div className="acts">{yes("Change it in Loopar")}{no("Leave it")}<small>Then {t.app} goes on by itself.</small></div>;
  if (t.to) return <div className="acts">{yes("Bring it up to date")}{no("Not now")}</div>;
  if (t.diffs?.length && !t.applied && t.waits) return <div className="acts">{yes("Apply")}{no("Leave it")}<small>Or say below what to change.</small></div>;
  if (t.task === "install" && t.status === "done") return <div className="acts"><button className="yes" onClick={doing.site}>Open it</button></div>;
  if (t.applied && (t.task === "apply" || t.task === "build")) {
    const bad = t.checks?.some((c) => !c.ok);
    return <div className="acts">
      {bad ? t.corrects && yes("Correct it", "correct") : t.task === "apply" && <button className="yes" onClick={() => doing.push(t.app)}><Icon name="up" />Push</button>}
      {t.stale && <button onClick={doing.restart}><Icon name="again" />Restart the server</button>}
      <button onClick={() => doing.undo(t.app)}><Icon name="undo" />Undo</button>
    </div>;
  }
  return null;
}

const kindOf = (t: Turn, last: boolean) => (t.status === "running" ? "live" : t.status === "failed" || t.checks?.some((c) => !c.ok && t.applied) ? "bad" : last && t.waits ? "waits" : "done");

function One({ t, last, aside, looks, files, root, doing }: { t: Turn; last: boolean; aside: boolean; /** What was in front is told when it changes. */ looks: boolean; /** Those the conversation knows. */ files: string[]; root: string; doing: Doing }) {
  return <article className={`turn ${aside ? "aside" : ""} ${last ? "last" : ""}`}>
    <Diamond kind={kindOf(t, last)} />
    <h3>{aside && <small>In the framework</small>}{askedOf(t)}</h3>
    {t.look && looks && <button className="with" title={t.look.file} onClick={() => doing.open(t.look!.file, t.look!.from)}><Kind path={t.look.file} />{t.look.file.split("/").at(-1)}{linesOf(t.look)}</button>}
    <Steps t={t} />
    {t.error && <p className="bad words">{t.error}</p>}
    {t.status === "stopped" && <p className="words">{t.applied ? "Stopped. What was already written stays: undo it, if you don't want it." : "Stopped. Nothing was written."}</p>}
    {t.answer && <Words text={t.answer} files={files} onOpen={doing.open} />}
    <Looked t={t} root={root} />
    {t.plan && <Plan t={t} />}
    {t.findings && <Findings key={t.id} t={t} last={last} doing={doing} />}
    <Checks t={t} doing={doing} />
    {!!t.list?.length && <ul className="made">{t.list.slice(0, 40).map((x, i) => <li key={i}>{x}</li>)}</ul>}
    {!!t.diffs?.length && <ul className="diffs">{t.diffs.map((d) => <li key={d.path}><button onClick={() => (last && !t.applied ? doing.look(t.id, d.path) : doing.open(d.path, 0))}><Kind path={d.path} /><span>{t.app === FRAMEWORK ? d.path : d.path.replace(`apps/${t.app}/`, "")}</span><ins>+{d.added}</ins>{d.removed > 0 && <del>−{d.removed}</del>}</button></li>)}</ul>}
    {last && <Actions t={t} doing={doing} />}
  </article>;
}

export function Thread({ turns, root, doing }: { turns: Turn[]; root: string; doing: Doing }) {
  const box = useRef<HTMLDivElement>(null), near = useRef(true), last = turns.at(-1);
  // It stays at the end while you are there; it doesn't take you from what you read.
  useLayoutEffect(() => { const b = box.current; if (b && near.current) b.scrollTop = b.scrollHeight; }, [turns]);
  useLayoutEffect(() => { near.current = true; const b = box.current; if (b) b.scrollTop = b.scrollHeight; }, [last?.id]);
  const home = turns.find((t) => t.app !== FRAMEWORK);
  const files = [...new Set(turns.flatMap((t) => [...(t.seen ?? []), ...(t.diffs ?? []).map((d) => d.path), ...(t.look ? [t.look.file] : [])]))];
  const front = (t?: Turn) => (t?.look ? `${t.look.file} ${t.look.from} ${t.look.to}` : "");
  return <div className="thread" ref={box} onScroll={(e) => { const b = e.currentTarget; near.current = b.scrollHeight - b.scrollTop - b.clientHeight < 60; }}>
    {turns.map((t, i) => <One key={t.id} t={t} root={root} files={files} looks={front(t) !== front(turns[i - 1])} last={t === last} aside={!!home && t.app === FRAMEWORK && (!!t.back || turns.some((x) => x.back?.app === home.app))} doing={doing} />)}
  </div>;
}
