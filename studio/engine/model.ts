/** Which models there are and which one works: how it is told, and how it is changed. A key goes in and never comes out. */
import { FRAMEWORK } from "./files.ts";
import { BY_ITSELF, triesOf } from "./ladder.ts";
import { chosen, everyModel, keyOf, PRESETS, PROVIDERS, readConfig, slotOf, spending, writeConfig, type Own, type StudioConfig } from "./settings.ts";

export function modelInfo() {
  const config = settled(readConfig()), { keys, other: _, models: __, ...rest } = config, spent = spending();
  return {
    ...rest, tries: triesOf(config), has: Object.keys(keys).filter((k) => keys[k]), ready: chosen(config)?.label ?? null, spending: spent, spent: spent.total,
    /** Up to which level one goes on by itself, while nobody chose. */
    byItself: BY_ITSELF, levels: Math.max(...Object.values(PRESETS).map((p) => p.power)),
    models: Object.entries(everyModel(config)).map(([id, { own, ...p }]) => ({ id, own: !!own, ...p })),
    providers: Object.entries(PROVIDERS).map(([id, p]) => ({ id, ...p })),
  };
}

/** The one that was added when it could be only one is another of the list, with the key of its provider. */
function settled(config: StudioConfig): StudioConfig {
  const { other, ...rest } = config, keys = { ...config.keys };
  if (!other) return { ...rest, keys };
  const key = slotOf(other.baseURL) || "other";
  if (key !== "other" && keys.other) { keys[key] ||= keys.other; delete keys.other; }
  return { ...rest, keys, models: [...(config.models ?? []), { ...other, id: "other", key, provider: PROVIDERS[key]?.label ?? other.provider }] };
}

const wholeKey = (v: unknown) => { const key = String(v ?? "").trim(); if (key.length < 8 || /\s/.test(key)) throw new Error("That isn't a whole key."); return key; };

/** Changes what is given, and nothing else. It throws with what is wrong, and then nothing changes. */
export function setModel(b: Record<string, any>) {
  const config = settled(readConfig()), all = everyModel(config), next: StudioConfig = { ...config, keys: { ...config.keys } };
  if ("monthly" in b) { const n = Number(b.monthly); if (!(n > 0 && n <= 1000)) throw new Error("The limit is an amount in dollars, like 15."); next.monthly = n; }
  if ("use" in b) {
    const m = all[String(b.use)];
    if (!m) throw new Error("Choose one of the list.");
    next.use = String(b.use);
    if (b.apiKey) next.keys[m.key] = wholeKey(b.apiKey);
    if (!keyOf(next, m)) throw new Error("Paste its key.");
  }
  if ("framework" in b) next.framework = b.framework && b.framework !== "same" ? String(b.framework) : undefined;
  if (next.framework && !chosen(next, FRAMEWORK)) throw new Error("The one for the framework has no key yet.");
  if ("reviewer" in b) {
    next.reviewer = b.reviewer && b.reviewer !== "none" ? String(b.reviewer) : undefined;
    if (next.reviewer && chosen(next, "", next.reviewer)?.id !== next.reviewer) throw new Error("The reviewer has no key yet.");
  }
  if ("tries" in b) { const n = Number(b.tries); if (![1, 2, 3, 4, 5].includes(n)) throw new Error("It tries from one to five times."); next.tries = n; }
  if ("perTask" in b) { const n = Number(b.perTask); if (!(n > 0 && n <= next.monthly)) throw new Error("The limit of each task is an amount in dollars, not over that of the month."); next.perTask = n; }
  if ("upTo" in b) { if (b.upTo && b.upTo !== "none" && !all[b.upTo]) throw new Error("Choose one of the list."); next.upTo = b.upTo || undefined; }
  writeConfig(next);
  return modelInfo();
}

/** One more model, or one of those that were added, as it is now. */
export function saveModel(b: Record<string, any>) {
  const config = settled(readConfig()), models = config.models ?? [], text = (v: unknown) => String(v ?? "").trim(), was = models.find((m) => m.id === b.id);
  if (b.id && !was) throw new Error("That one comes with Studio: add another with what you want.");
  const amount = (v: unknown) => { const n = Number(v); if (text(v) === "" || !(n >= 0)) throw new Error("Its prices are needed, in dollars per million tokens: without them your limit can't be kept."); return n; };
  const known = PROVIDERS[text(b.provider)], baseURL = (known && b.provider !== "local" ? known.baseURL : text(b.baseURL)).replace(/\/+$/, ""), model = text(b.model), label = text(b.label) || model;
  if (!model) throw new Error("Write its id, as its provider writes it.");
  if (!/^https:\/\/\S+$|^http:\/\/(localhost|127\.0\.0\.1)[:/]\S*$/.test(baseURL)) throw new Error("Its address starts with https://");
  const key = slotOf(baseURL), power = Number(b.power), taken = everyModel(config);
  if (Object.entries(taken).some(([id, m]) => id !== b.id && m.key === key && m.model === model)) throw new Error(`${model} is in the list already.`);
  let id = was?.id ?? `my-${model.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40)}`;
  for (let n = 2; !was && taken[id]; n++) id = `${id.replace(/-\d+$/, "")}-${n}`;
  const input = amount(b.input), one: Own = {
    id, label, provider: PROVIDERS[key]?.label ?? key, key, model, baseURL, price: { input, cached: text(b.cached) === "" ? input : amount(b.cached), output: amount(b.output) },
    ...(b.sees ? { sees: true } : {}), ...(Object.values(PRESETS).some((p) => p.power === power) ? { power } : {}),
  };
  if (text(b.key)) config.keys[key] = wholeKey(b.key);
  writeConfig({ ...config, models: was ? models.map((m) => (m === was ? one : m)) : [...models, one], ...(config.use ? {} : keyOf(config, one) ? { use: id } : {}) });
  return modelInfo();
}

export function dropModel(id: string) {
  const config = settled(readConfig()), models = config.models ?? [];
  if (!models.some((m) => m.id === id)) throw new Error("That one comes with Studio.");
  if (config.use === id) throw new Error("It is the one that works: choose another first.");
  const without = (v?: string) => (v === id ? undefined : v);
  writeConfig({ ...config, models: models.filter((m) => m.id !== id), framework: without(config.framework), reviewer: without(config.reviewer), upTo: without(config.upTo) });
  return modelInfo();
}

/** The key of a provider; empty, it is taken away. */
export function setKey(slot: string, key: string) {
  const config = settled(readConfig()), all = everyModel(config);
  if (!Object.values(all).some((m) => m.key === slot)) throw new Error("There is no model of that provider.");
  if (key.trim()) config.keys[slot] = wholeKey(key);
  else {
    if (all[config.use]?.key === slot) throw new Error("The one that works needs it: choose another first.");
    delete config.keys[slot];
    if (all[config.reviewer ?? ""]?.key === slot) config.reviewer = undefined;
    if (all[config.framework ?? ""]?.key === slot) config.framework = undefined;
  }
  writeConfig(config);
  return modelInfo();
}
