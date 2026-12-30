/** The conversations there were: those that knew a file, those of an app, or all. */
import { useState } from "react";
import { ago, nameOf, plural, type Brief, type Use } from "./api.ts";
import { Diamond, Icon } from "./pieces.tsx";

const NAMES: Record<string, string> = { analyze: "Check it", repair: "Repair it", update: "Bring it up to date", "update-now": "Bring it up to date" };
export const titleOf = (b: Brief) => b.title || b.summary || NAMES[b.task] || b.task;
const DID: Record<Use, string> = { changed: "Changed it", proposed: "Proposed a change of it", read: "Read it", asked: "Asked with it open" };
const last = (file: string) => file.split("/").at(-1)!;

export function Row({ b, file = "", onOpen, onRemove }: { b: Brief; file?: string; onOpen: (id: string) => void; onRemove?: (b: Brief) => void }) {
  const did = file ? b.files[file] : undefined, changed = Object.values(b.files).filter((u) => u === "changed").length, date = new Date(b.at);
  const more = did ? DID[did] : onRemove && changed ? `Changed ${plural(changed, "file")}` : "";
  return <li>
    <button onClick={() => onOpen(b.id)} title={titleOf(b)}><Diamond kind={b.status === "running" ? "live" : b.status === "failed" || b.failed ? "bad" : b.waits ? "waits" : "done"} /><span>{titleOf(b)}{more && <small>{more}</small>}</span><time dateTime={date.toISOString()} title={date.toLocaleString()}>{ago(b.at)} · {date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time></button>
    {onRemove && b.status !== "running" && <button className="remove" aria-label={`Delete "${titleOf(b)}"`} title="Delete it" onClick={() => onRemove(b)}><Icon name="trash" /></button>}
  </li>;
}

type Which = "file" | "app" | "all";
export function History({ list, app, file, onOpen, onRemove }: { list: Brief[]; app: string; file: string; onOpen: (id: string) => void; onRemove: (b: Brief) => void }) {
  const [asked, setWhich] = useState<Which>(app ? "app" : "all"), [text, setText] = useState("");
  const which: Which = asked === "file" && !file ? "app" : asked === "app" && !app ? "all" : asked;
  const ones: [Which, string][] = [...(file ? [["file", last(file)] as [Which, string]] : []), ...(app ? [["app", nameOf(app)] as [Which, string]] : []), ["all", "All"]];
  const words = text.trim().toLowerCase();
  const shown = list.filter((b) => (which === "file" ? file in b.files : which === "app" ? b.apps.includes(app) : true) && (!words || [titleOf(b), b.summary, ...Object.keys(b.files)].join(" ").toLowerCase().includes(words)));
  const groups = new Map<string, Brief[]>();
  for (const b of shown) { const k = which === "all" ? (b.app ? nameOf(b.app) : "This Loopar") : ""; groups.set(k, [...(groups.get(k) ?? []), b]); }
  return <div className="chats">
    {ones.length > 1 && <div className="pick" role="group" aria-label="Which">{ones.map(([id, name]) => <button key={id} aria-pressed={id === which} onClick={() => setWhich(id)}>{name}</button>)}</div>}
    <input type="search" placeholder="Find by its words or a file" aria-label="Find a conversation" value={text} onChange={(e) => setText(e.target.value)} />
    {[...groups].map(([name, of]) => <section key={name}>{name && <h4>{name}</h4>}<ul className="past">{of.map((b) => <Row key={b.id} b={b} file={which === "file" ? file : ""} onOpen={onOpen} onRemove={onRemove} />)}</ul></section>)}
    {!shown.length && <p className="empty">{words ? "None says that." : which === "file" ? "No conversation has known this file yet." : "Nothing has been asked yet."}</p>}
  </div>;
}
