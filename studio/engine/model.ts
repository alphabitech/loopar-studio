/** Which model it works with: how it is told, and how it is changed. For the window and for the manager's screen; the key goes in and never comes out. */
import { FRAMEWORK } from "./files.ts";
import { BY_ITSELF } from "./ladder.ts";
import { chosen, PRESETS, readConfig, spentThisMonth, writeConfig, type StudioConfig } from "./settings.ts";

export function modelInfo() {
  const config = readConfig(), { keys, ...rest } = config;
  return { ...rest, has: Object.keys(keys).filter((k) => keys[k]), ready: chosen(config)?.label ?? null, byItself: Object.keys(PRESETS).filter((id) => PRESETS[id]!.power <= BY_ITSELF).sort((a, b) => PRESETS[b]!.power - PRESETS[a]!.power), spent: spentThisMonth(), presets: Object.entries(PRESETS).map(([id, p]) => ({ id, label: p.label, provider: p.provider, key: p.key, price: p.price, power: p.power })) };
}

/** It throws with what is wrong, and then nothing changes. */
export function setModel(b: Record<string, any>) {
  const config = readConfig(), use = String(b.use);
  if (use !== "other" && !PRESETS[use]) throw new Error("Choose one of the list.");
  const monthly = Number(b.monthly);
  if (!(monthly > 0 && monthly <= 1000)) throw new Error("The limit is an amount in dollars, like 15.");
  const next: StudioConfig = { ...config, use, monthly, keys: { ...config.keys } };
  if (use === "other") {
    const o = b.other ?? {}, n = (v: unknown) => { const x = Number(v); if (v === "" || !(x >= 0)) throw new Error("Its prices are needed, in dollars per million tokens: without them the limit can't be kept."); return x; };
    if (!o.label || !o.model) throw new Error("It needs a name, and its provider's id.");
    if (!/^https:\/\/\S+$|^http:\/\/(localhost|127\.0\.0\.1)[:/]\S*$/.test(o.baseURL || "")) throw new Error("Its address starts with https://");
    next.other = { label: String(o.label), provider: String(o.label), key: "other", model: String(o.model), baseURL: String(o.baseURL), price: { input: n(o.input), cached: n(o.input), output: n(o.output) } };
  }
  const slot = use === "other" ? "other" : PRESETS[use]!.key;
  if (b.apiKey) { if (String(b.apiKey).trim().length < 8) throw new Error("That isn't a whole key."); next.keys[slot] = String(b.apiKey).trim(); }
  if (!next.keys[slot]) throw new Error("Paste its key.");
  if ("framework" in b) next.framework = b.framework && b.framework !== "same" ? String(b.framework) : undefined;
  if (next.framework && !chosen(next, FRAMEWORK)) throw new Error("The one for the framework has no key yet: choose it as the model once, with its key.");
  if ("upTo" in b) { if (b.upTo && b.upTo !== "none" && !PRESETS[b.upTo]) throw new Error("Choose one of the list."); next.upTo = b.upTo || undefined; }
  writeConfig(next);
  return modelInfo();
}
