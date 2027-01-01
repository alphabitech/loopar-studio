/** What is asked over the page: another Loopar, and whether you are sure. */
import { useEffect, useState } from "react";
import { ago, get, post, type Gone } from "./api.ts";
import { Dialog, Field } from "./pieces.tsx";

export function Another({ onClose, onStarted, onAdded }: { onClose: () => void; onStarted: () => void; onAdded: (path: string) => void }) {
  const [dir, setDir] = useState(""), [port, setPort] = useState(""), [door, setDoor] = useState(false), [there, setThere] = useState("~/"), [error, setError] = useState(""), [mine, setMine] = useState(false);
  useEffect(() => { void get<{ dir: string; port: number; door: boolean }>("install").then((d) => { setDir(d.dir); setPort(String(d.port)); setDoor(d.door); }, (e) => setError(e.message)); }, []);
  const go = async () => {
    try { if (mine) onAdded((await post<{ path: string }>("add", { dir: there })).path); else { await post("install", { dir, port }); onStarted(); } onClose(); }
    catch (e: any) { setError(e.message); }
  };
  return <Dialog title="Another Loopar" onClose={onClose}>
    <div className="pick" role="group" aria-label="Which"><button aria-pressed={!mine} onClick={() => { setMine(false); setError(""); }}>Install a new one</button><button aria-pressed={mine} onClick={() => { setMine(true); setError(""); }}>One that is here already</button></div>
    <form onSubmit={(e) => { e.preventDefault(); void go(); }}>
      {mine ? <Field label="Its folder" note="Each one adds itself when its server starts. The folder of Loopar Studio can be opened too, to work on it."><input value={there} onChange={(e) => setThere(e.target.value)} spellCheck={false} /></Field> : <>
        <Field label="In which folder"><input value={dir} onChange={(e) => setDir(e.target.value)} spellCheck={false} /></Field>
        <Field label="Its port" note={door ? "Another one has this machine's port 80, so it answers on its own." : ""}><input inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value)} /></Field>
        <p className="fine">It is brought with git, with all it uses and the Bun it asks for, and started. It takes a few minutes.</p></>}
      {error && <p className="bad">{error}</p>}
      <div className="acts"><button className="yes">{mine ? "Add it" : "Install"}</button><button type="button" onClick={onClose}>Cancel</button></div>
    </form>
  </Dialog>;
}

export interface Question { title: string; text: string; yes: string; go: () => void; /** Another way to do it. */ or?: { yes: string; go: () => void } }
export function Sure({ q, onClose }: { q: Question; onClose: () => void }) {
  return <Dialog title={q.title} onClose={onClose}><p>{q.text}</p><div className="acts"><button className="yes" autoFocus onClick={() => { onClose(); q.go(); }}>{q.yes}</button>{q.or && <button onClick={() => { onClose(); q.or!.go(); }}>{q.or.yes}</button>}<button onClick={onClose}>Cancel</button></div></Dialog>;
}

/** What was deleted, and how the settings were before each change. */
export function Trash({ root, onClose, onBack, onError }: { root: string; onClose: () => void; onBack: () => void; onError: (e: unknown) => void }) {
  const [all, setAll] = useState<Gone[] | null>(null), [sure, setSure] = useState(false);
  const read = () => get<Gone[]>("trash", { root }).then(setAll, onError);
  useEffect(() => { void read(); }, [root]);
  const back = (g: Gone) => void post("put-back", { root, id: g.id }).then(() => { onBack(); void read(); }, onError);
  const some = !!all?.length;
  return <Dialog title="Trash" onClose={onClose}>
    <p>{some ? "What was deleted here, and how each setting was before it was changed. It stays 30 days." : all ? "It is empty. What you delete here stays in it 30 days." : ""}</p>
    {some && <ul className="trash">{all.map((g) => <li key={g.id}><span title={g.path}>{g.path}{g.dir ? "/" : ""}<small>{g.why === "before" ? "before a change" : "deleted"}, {ago(g.at)}</small></span><button onClick={() => back(g)}>{g.why === "before" ? "Go back to it" : "Put it back"}</button></li>)}</ul>}
    <div className="acts"><button className="yes" autoFocus onClick={onClose}>Close</button>{some && <button onClick={() => { if (!sure) return setSure(true); void post("empty", { root }).then(() => { setSure(false); void read(); }, onError); }}>{sure ? "Yes, empty it for good" : "Empty it"}</button>}</div>
  </Dialog>;
}
