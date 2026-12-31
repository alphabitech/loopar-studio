/** What is asked over the page: the model, another Loopar, and whether you are sure. */
import { useEffect, useState } from "react";
import { ago, get, money, post, type Gone, type ModelConfig } from "./api.ts";
import { Dialog, Field } from "./pieces.tsx";

export function Model({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [m, setM] = useState<ModelConfig | null>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  useEffect(() => { void get<ModelConfig>("model").then((c) => { setM(c); setF({ use: c.use || "luna", monthly: String(c.monthly), framework: c.framework || "same", upTo: c.upTo || "", apiKey: "", label: c.other?.label ?? "", model: c.other?.model ?? "", baseURL: c.other?.baseURL ?? "", input: c.other ? String(c.other.price.input) : "", output: c.other ? String(c.other.price.output) : "" }); }, (e) => setError(e.message)); }, []);
  if (!m) return <Dialog title="The model" onClose={onClose}><p>{error || "Reading"}</p></Dialog>;
  const set = (k: string) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const preset = m.presets.find((p) => p.id === f.use), has = m.has.includes(preset?.key ?? "other");
  const above = preset ? m.presets.filter((p) => p.key === preset.key && p.power > preset.power).sort((a, b) => a.power - b.power) : [];
  const upTo = f.upTo === "none" || above.some((p) => p.id === f.upTo) ? f.upTo : m.byItself.find((id) => above.some((p) => p.id === id)) ?? "none";
  const save = async () => { try { await post("model", { use: f.use, monthly: f.monthly, framework: f.framework, upTo: f.upTo, apiKey: f.apiKey, other: f.use === "other" ? f : undefined }); onSaved(); onClose(); } catch (e: any) { setError(e.message); } };
  return <Dialog title="The model" onClose={onClose}>
    <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <p className="fine order">From the least to the most capable with code. In dollars, a million tokens that it reads and that it writes.</p>
      <div className="models" role="radiogroup" aria-label="Model">{[...m.presets, { id: "other", label: "Another", provider: "Any that speaks as OpenAI does", price: null, power: 0 }].map((p) => <label key={p.id}><input type="radio" name="use" value={p.id} checked={f.use === p.id} onChange={set("use")} /><b>{p.label}</b>{p.power > 0 && <span className="power" role="img" aria-label={`Level ${p.power} of ${m.presets.length}`} title={`Level ${p.power} of ${m.presets.length}`}>{m.presets.map((_, i) => <i key={i} className={i < p.power ? "on" : ""} />)}</span>}<small>{p.provider}{p.price && `, ${money(p.price.input)} and ${money(p.price.output)}`}</small></label>)}</div>
      {f.use === "other" && <div className="two">
        <Field label="Its name"><input value={f.label} onChange={set("label")} /></Field><Field label="Its id" note="As its provider writes it"><input value={f.model} onChange={set("model")} /></Field>
        <Field label="Address of its API"><input value={f.baseURL} onChange={set("baseURL")} placeholder="https://" /></Field><span />
        <Field label="Price of what it reads" note="Dollars per million tokens"><input inputMode="decimal" value={f.input} onChange={set("input")} /></Field><Field label="Price of what it writes" note="Dollars per million tokens"><input inputMode="decimal" value={f.output} onChange={set("output")} /></Field>
      </div>}
      <Field label="Its key" note={has ? "There is one saved: empty keeps it." : "It is saved on this machine only, and only goes to its provider."}><input type="password" autoComplete="off" value={f.apiKey} onChange={set("apiKey")} /></Field>
      <div className="two">
        <Field label="At most, dollars a month"><input inputMode="decimal" value={f.monthly} onChange={set("monthly")} /></Field>
        {<Field label="For the framework"><select value={f.framework} onChange={set("framework")}><option value="same">The same</option>{m.presets.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}{m.other && <option value="other">{m.other.label}</option>}</select></Field>}
      </div>
      {above.length > 0 && <Field label="When it doesn't get it right" note="After two tries, a stronger one goes on in that conversation, with the same key. The limits are the same."><select value={upTo} onChange={set("upTo")}><option value="none">Stay with it</option>{above.map((p) => <option key={p.id} value={p.id}>Go up to {p.label}</option>)}</select></Field>}
      <p className="fine">The provider receives the code it reads, never the records of a site.</p>
      {error && <p className="bad">{error}</p>}
      <div className="acts"><button className="yes">Save</button><button type="button" onClick={onClose}>Cancel</button></div>
    </form>
  </Dialog>;
}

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
