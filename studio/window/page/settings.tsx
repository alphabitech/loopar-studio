/** Settings: the models, how they work, and what they spend. Each thing is saved as it is changed; only a model that is added or edited, and a key, wait for their button. */
import { useEffect, useState, type ReactNode } from "react";
import { get, money, post, type ModelConfig, type ModelRow } from "./api.ts";
import { Dialog, Field, Icon } from "./pieces.tsx";

const TABS = ["Models", "Work", "Spending"] as const;
export type SettingsTab = (typeof TABS)[number];

export function Settings({ first = "Models", onClose, onSaved }: { first?: SettingsTab; onClose: () => void; onSaved: () => void }) {
  const [m, setM] = useState<ModelConfig | null>(null), [tab, setTab] = useState<SettingsTab>(first), [said, setSaid] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => { void get<ModelConfig>("model").then(setM, (e) => setSaid({ text: e.message, bad: true })); }, []);
  /** True when it was saved. */
  const save = async (what: "model" | "save-model" | "drop-model" | "key", body: Record<string, unknown>, text = "Saved") => {
    try { setM(await post<ModelConfig>(what, body)); setSaid({ text }); onSaved(); return true; } catch (e: any) { setSaid({ text: e.message, bad: true }); return false; }
  };
  const s = m && { m, save, say: (text: string, bad = false) => setSaid(text ? { text, bad } : null) };
  return <Dialog title="Settings" kind="settings" onClose={onClose}>
    <button className="shut" aria-label="Close" title="Close" onClick={onClose}><Icon name="close" /></button>
    <div className="sides">
      <div className="nav" role="tablist" aria-orientation="vertical">{TABS.map((t) => <button key={t} role="tab" aria-selected={t === tab} onClick={() => { setTab(t); setSaid(null); }}>{t}</button>)}</div>
      <div className="page" role="tabpanel" aria-label={tab}>{s && (tab === "Models" ? <Models {...s} /> : tab === "Work" ? <Work {...s} /> : <Spending {...s} />)}</div>
    </div>
    <p className={`said ${said?.bad ? "bad" : ""}`} role="status">{said?.text}</p>
  </Dialog>;
}

interface Part { m: ModelConfig; save: (what: "model" | "save-model" | "drop-model" | "key", body: Record<string, unknown>, text?: string) => Promise<boolean>; say: (text: string, bad?: boolean) => void }
const price = (n: number) => `$${Number.isInteger(Math.round(n * 1e6) / 1e4) ? n.toFixed(2) : String(Number(n.toFixed(4)))}`;
const Level = ({ p, of }: { p?: number; of: number }) => (p ? <span className="power" role="img" aria-label={`Level ${p} of ${of}`} title={`Level ${p} of ${of} with code`}>{Array.from({ length: of }, (_, i) => <i key={i} className={i < p ? "on" : ""} />)}</span> : <span className="faint" title="Nobody said how capable it is: it never goes up from it, nor to it">not said</span>);

function Models({ m, save, say }: Part) {
  const [edit, setEdit] = useState<ModelRow | "new" | null>(null), [key, setKey] = useState<{ slot: string; text: string } | null>(null), [sure, setSure] = useState(""), [trying, setTrying] = useState("");
  const tryIt = async (id: string) => { setTrying(id); say(""); try { say((await post<{ said: string }>("try-model", { id })).said); } catch (e: any) { say(e.message, true); } finally { setTrying(""); } };
  if (edit) return <One m={m} was={edit === "new" ? null : edit} onBack={() => { setEdit(null); say(""); }} onSave={async (b) => { if (await save("save-model", b, edit === "new" ? "Added" : "Saved")) setEdit(null); }} />;
  const slots = [...new Set(m.models.map((x) => x.key))];
  return <>
    <div className="top"><p>Who works in a new conversation, and who reviews when you turn it on. Prices in dollars, for a million tokens.</p><button className="button" onClick={() => { setEdit("new"); say(""); }}><Icon name="plus" />Add a model</button></div>
    <table className="list">
      <thead><tr><th>Model</th><th>With code</th><th className="n">Reads</th><th className="n">Writes</th><th className="c">Works</th><th className="c">Reviews</th><th /></tr></thead>
      {slots.map((slot) => {
        const rows = m.models.filter((x) => x.key === slot), has = m.has.includes(slot), local = slot === "local";
        return <tbody key={slot}>
          <tr className="of"><th colSpan={7}><div>
            <b>{rows[0]!.provider}</b>
            {local ? <small>It needs no key</small> : key?.slot === slot ? <form onSubmit={(e) => { e.preventDefault(); void save("key", { slot, key: key.text }, "Its key is saved").then((ok) => { if (ok) setKey(null); }); }}><input type="password" autoComplete="off" autoFocus aria-label={`Key of ${rows[0]!.provider}`} placeholder="Paste its key" value={key.text} onChange={(e) => setKey({ slot, text: e.target.value })} /><button className="link">Save</button><button type="button" className="link" onClick={() => setKey(null)}>Cancel</button></form>
              : has ? <small>Its key is saved <button className="link" onClick={() => setKey({ slot, text: "" })}>Change</button><button className="link" onClick={() => (sure === slot ? void save("key", { slot, key: "" }, "Its key is gone").then(() => setSure("")) : setSure(slot))}>{sure === slot ? "Yes, remove it" : "Remove"}</button></small>
                : <button className="link" onClick={() => setKey({ slot, text: "" })}>Add its key</button>}
          </div></th></tr>
          {rows.map((x) => { const can = has || local; return <tr key={x.id} className={can ? "" : "off"}>
            <td><b>{x.label}</b><small>{x.model}</small></td>
            <td><Level p={x.power} of={m.levels} /></td><td className="n">{price(x.price.input)}</td><td className="n">{price(x.price.output)}</td>
            <td className="c"><input type="radio" name="works" aria-label={`${x.label} works`} disabled={!can} checked={m.use === x.id} onChange={() => void save("model", { use: x.id }, `${x.label} works in new conversations`)} /></td>
            <td className="c"><input type="checkbox" aria-label={`${x.label} reviews`} disabled={!can} checked={m.reviewer === x.id} onChange={() => void save("model", { reviewer: m.reviewer === x.id ? "none" : x.id }, m.reviewer === x.id ? "Nobody reviews" : `${x.label} reviews, when you turn it on`)} /></td>
            <td className="do"><button className="link" disabled={!can || !!trying} title="Asks it for one word, and to use a tool" onClick={() => void tryIt(x.id)}>{trying === x.id ? "Trying" : "Try"}</button>{x.own && <><button className="link" onClick={() => { setEdit(x); say(""); }}>Edit</button><button className="link" onClick={() => (sure === x.id ? void save("drop-model", { id: x.id }, `${x.label} is gone`).then(() => setSure("")) : setSure(x.id))}>{sure === x.id ? "Yes" : "Delete"}</button></>}</td>
          </tr>; })}
        </tbody>;
      })}
    </table>
    <p className="fine">The keys are kept on this machine only, and each one goes to its provider and nowhere else. A provider receives the code that is read, never the records of a site.</p>
  </>;
}

function One({ m, was, onBack, onSave }: { m: ModelConfig; was: ModelRow | null; onBack: () => void; onSave: (b: Record<string, unknown>) => Promise<void> }) {
  const known = (slot: string) => m.providers.find((p) => p.id === slot);
  const [f, setF] = useState<Record<string, string>>(() => ({
    provider: was ? (known(was.key) ? was.key : "another") : m.providers[0]!.id, baseURL: was?.baseURL ?? m.providers[0]!.baseURL, label: was?.label ?? "", model: was?.model ?? "", input: was ? String(was.price.input) : "", cached: was && was.price.cached !== was.price.input ? String(was.price.cached) : "", output: was ? String(was.price.output) : "", power: String(was?.power ?? ""), key: "",
  })), [sees, setSees] = useState(!!was?.sees);
  const set = (k: string) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const p = known(f.provider!), free = f.provider === "another" || f.provider === "local", needs = f.provider !== "local" && !(p && m.has.includes(p.id));
  return <form className="one" onSubmit={(e) => { e.preventDefault(); void onSave({ ...f, sees, id: was?.id }); }}>
    <h3><button type="button" className="back" aria-label="Back" onClick={onBack}><Icon name="back" /></button>{was ? was.label : "Add a model"}</h3>
    <div className="two">
      <Field label="Provider"><select value={f.provider} onChange={(e) => setF((x) => ({ ...x, provider: e.target.value, baseURL: known(e.target.value)?.baseURL ?? "" }))}>{m.providers.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}<option value="another">Another one</option></select></Field>
      <Field label="Address of its API" note={free ? "One that speaks as OpenAI does" : ""}><input value={f.baseURL} readOnly={!free} onChange={set("baseURL")} placeholder="https://…/v1" spellCheck={false} /></Field>
      <Field label="Its id" note="As its provider writes it"><input value={f.model} onChange={set("model")} spellCheck={false} autoFocus={!was} /></Field>
      <Field label="Its name" note="As you want to see it. Empty: its id"><input value={f.label} onChange={set("label")} /></Field>
    </div>
    <div className="three">
      <Field label="Price of what it reads"><input inputMode="decimal" value={f.input} onChange={set("input")} placeholder="0.10" /></Field>
      <Field label="Read again" note="Empty: the same"><input inputMode="decimal" value={f.cached} onChange={set("cached")} /></Field>
      <Field label="Price of what it writes"><input inputMode="decimal" value={f.output} onChange={set("output")} placeholder="0.50" /></Field>
    </div>
    <p className="fine">In dollars, for a million tokens. They are what keeps your limit: copy them from its provider's page of prices.</p>
    <div className="two">
      <Field label="As capable with code as" note="For when one doesn't get it right and a stronger one of its provider goes on"><select value={f.power} onChange={set("power")}><option value="">I don't know</option>{m.models.filter((x) => !x.own).map((x) => <option key={x.id} value={x.power}>{x.label}</option>)}</select></Field>
      {needs && <Field label={`Key of ${p?.label ?? "its provider"}`} note="It is kept on this machine only."><input type="password" autoComplete="off" value={f.key} onChange={set("key")} /></Field>}
    </div>
    <label className="tick"><input type="checkbox" checked={sees} onChange={(e) => setSees(e.target.checked)} /><span>It takes pictures</span></label>
    <div className="acts"><button className="yes">{was ? "Save" : "Add it"}</button><button type="button" onClick={onBack}>Cancel</button></div>
  </form>;
}

const Card = ({ title, children }: { title: string; children: ReactNode }) => <section className="card"><h3>{title}</h3>{children}</section>;

function Work({ m, save }: Part) {
  const able = m.models.filter((x) => x.key === "local" || m.has.includes(x.key)), mine = m.models.find((x) => x.id === m.use);
  const above = mine?.power ? able.filter((x) => x.key === mine.key && (x.power ?? 0) > mine.power!).sort((a, b) => a.power! - b.power!) : [];
  const upTo = m.upTo === "none" || above.some((x) => x.id === m.upTo) ? m.upTo! : above.filter((x) => x.power! <= m.byItself).at(-1)?.id ?? "none";
  const list = (empty?: [string, string]) => <>{empty && <option value={empty[0]}>{empty[1]}</option>}{able.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</>;
  return <div className="cards">
    <Card title="Who works">
      <Field label="In a new conversation" note="You can change it in each one, below what you write."><select value={mine ? m.use : ""} onChange={(e) => void save("model", { use: e.target.value })}>{list(mine && able.includes(mine) ? undefined : ["", "Nobody yet"])}</select></Field>
      <Field label="On the framework" note="What changes there reaches every app."><select value={m.framework ?? "same"} onChange={(e) => void save("model", { framework: e.target.value })}>{list(["same", "The same"])}</select></Field>
    </Card>
    <Card title="Who reviews">
      <Field label="Reviewer" note={m.reviewer && m.reviewer === m.use ? "It is the same that works: one of another provider sees more." : "It works where you turn it on, with the eye below what you write."}><select value={m.reviewer ?? "none"} onChange={(e) => void save("model", { reviewer: e.target.value })}>{list(["none", "Nobody"])}</select></Field>
      <p className="fine">It looks once at what is proposed. What it proves with a test it corrects; the rest are notes for you.</p>
    </Card>
    <Card title="When it doesn't get it right">
      {above.length ? <>
        <Field label="After its tries"><select value={upTo} onChange={(e) => void save("model", { upTo: e.target.value })}><option value="none">Stay with it</option>{above.map((x) => <option key={x.id} value={x.id}>Go up to {x.label}</option>)}</select></Field>
        <Field label="Tries with the same model"><select value={m.tries} disabled={upTo === "none"} onChange={(e) => void save("model", { tries: e.target.value })}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></Field>
        <p className="fine">A try is a change that doesn't pass the checks, or that you say isn't right. With the review on it never goes up by itself.</p></>
        : <p className="fine">{mine ? `There is no stronger one of ${mine.provider} to go up to, so it stays with ${mine.label}.` : "Choose first who works."}</p>}
    </Card>
  </div>;
}

function Spending({ m, save }: Part) {
  const [f, setF] = useState({ monthly: String(m.monthly), perTask: String(m.perTask) });
  const amount = (k: "monthly" | "perTask") => ({ inputMode: "decimal" as const, value: f[k], onChange: (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value })), onKeyDown: (e: { key: string; currentTarget: HTMLElement }) => { if (e.key === "Enter") e.currentTarget.blur(); }, onBlur: () => { if (Number(f[k]) !== m[k]) void save("model", { [k]: f[k] }); } });
  const { total, models, apps } = m.spending, name = (id: string) => m.models.find((x) => x.model === id)?.label ?? id;
  const most = (rows: { name: string; cost: number; times: number }[], label: (s: string) => string) => <table className="list small"><tbody>{rows.map((r) => <tr key={r.name}><td><b>{label(r.name)}</b></td><td className="bar"><i style={{ width: `${Math.max(1, (r.cost / (rows[0]!.cost || 1)) * 100)}%` }} /></td><td className="n">{money(r.cost)}</td></tr>)}</tbody></table>;
  return <>
    <div className="month"><b>{money(total)}</b><span>of {money(m.monthly)} this month</span><meter min={0} max={1} value={Math.min(1, total / m.monthly)} high={0.8} /></div>
    <div className="cards">
      <Card title="The most it may spend">
        <Field label="In a month, in dollars"><input {...amount("monthly")} /></Field>
        <Field label="In each task, in dollars" note="It stops there, with what it has."><input {...amount("perTask")} /></Field>
      </Card>
      {total > 0 ? <><Card title="By model">{most(models, name)}</Card><Card title="By app">{most(apps, (a) => a || "The whole Loopar")}</Card></> : <Card title="This month"><p className="fine">Nothing yet. What each model and each app spends is told here.</p></Card>}
    </div>
    <p className="fine">It is reckoned with the prices of each model. What your provider charges is on its own page.</p>
  </>;
}
