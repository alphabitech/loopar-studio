/**
 * Studio's own model, key and spending limit. They belong to whoever
 * uses this machine, not to a site: kept in ~/.loopar (only that user can
 * read it), outside every repository, so Studio works with the server
 * down and the key never reaches a tenant or a commit.
 */
import fs from "node:fs";
import path from "node:path";
import type { Usage } from "../lib/read-chat.ts";
import { home } from "../loopar/instances.ts";

/** Dollars per million tokens. `written`: keeping something in the cache, where it isn't the price of reading it. */
export interface Price { input: number; cached: number; output: number; written?: number }
export interface Preset { label: string; provider: string; key: string; model: string; baseURL: string; price: Price; /** It takes pictures. */ sees?: boolean }
/** `power`: its place among those of the list, the strongest the highest: by what public benchmarks of code say of them in December 2026, not by their price nor their name. They are written in that order. */
export interface Listed extends Preset { power: number }

/**
 * Models that come ready, with their price in December 2026. Where it changes
 * with the hour (DeepSeek), the highest: the limit is never passed by surprise.
 */
export const PRESETS: Record<string, Listed> = {
  pro: { label: "DeepSeek V4 Pro", provider: "DeepSeek", key: "deepseek", model: "deepseek-v4-pro", baseURL: "https://api.deepseek.com", price: { input: 1.32, cached: 0.044, output: 3.96 }, power: 1 },
  luna: { label: "GPT-6 Luna", provider: "OpenAI", key: "openai", model: "gpt-6-luna", baseURL: "https://api.openai.com/v1", price: { input: 0.1, cached: 0.01, output: 0.5, written: 0.125 }, sees: true, power: 2 },
  flash: { label: "DeepSeek Flash", provider: "DeepSeek", key: "deepseek", model: "deepseek-flash", baseURL: "https://api.deepseek.com", price: { input: 0.3, cached: 0.006, output: 1.2 }, sees: true, power: 3 },
  sol: { label: "GPT-6.2 Sol", provider: "OpenAI", key: "openai", model: "gpt-6.2-sol", baseURL: "https://api.openai.com/v1", price: { input: 2, cached: 0.1, output: 10, written: 2.5 }, sees: true, power: 4 },
  astra: { label: "GPT-6.3 Astra", provider: "OpenAI", key: "openai", model: "gpt-6.3-astra", baseURL: "https://api.openai.com/v1", price: { input: 8, cached: 0.4, output: 40, written: 10 }, sees: true, power: 5 },
};

/** Whose models may be added, besides any other that speaks as OpenAI does: where it is asked, and the name of its key. */
export const PROVIDERS: Record<string, { label: string; baseURL: string }> = {
  openai: { label: "OpenAI", baseURL: "https://api.openai.com/v1" },
  deepseek: { label: "DeepSeek", baseURL: "https://api.deepseek.com" },
  anthropic: { label: "Anthropic", baseURL: "https://api.anthropic.com/v1" },
  google: { label: "Google", baseURL: "https://generativelanguage.googleapis.com/v1beta/openai" },
  xai: { label: "xAI", baseURL: "https://api.x.ai/v1" },
  mistral: { label: "Mistral", baseURL: "https://api.mistral.ai/v1" },
  openrouter: { label: "OpenRouter", baseURL: "https://openrouter.ai/api/v1" },
  local: { label: "This machine", baseURL: "http://localhost:11434/v1" },
};

/** One that the user added. */
export interface Own extends Preset { id: string; power?: number }

export interface StudioConfig {
  /** One of the list, or of `models`. */
  use: string;
  models?: Own[];
  /** The one that could be added when it was only one: its id is "other". */
  other?: Preset;
  /** Another one for the framework, whose changes reach every app: as `use`. None: the same. */
  framework?: string;
  /** The strongest that may go on by itself when another doesn't get it right (ladder.ts): one of the list, or "none". */
  upTo?: string;
  /** Times one may be wrong about the same thing before that. */
  tries?: number;
  /** Who reviews what is proposed, when it is asked for in a conversation: as `use`. */
  reviewer?: string;
  keys: Record<string, string>;
  /** Dollars. */
  monthly: number;
  perTask: number;
}

const configFile = () => path.join(home(), "studio.json");
const spendFile = () => path.join(home(), "studio-spend.jsonl");

export const TRIES = 3;
const DEFAULTS: StudioConfig = { use: "", keys: {}, monthly: 15, perTask: 1 };

export function readConfig(): StudioConfig {
  try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(configFile(), "utf8")) }; }
  catch { return { ...DEFAULTS, keys: {} }; }
}

export function writeConfig(next: StudioConfig) {
  fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  const tmp = `${configFile()}.${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, configFile());
}

/** Every model by its id: those that come, and those that were added. */
export function everyModel(config: StudioConfig): Record<string, Preset & { power?: number; own?: boolean }> {
  return { ...PRESETS, ...(config.other ? { other: { ...config.other, own: true } } : {}), ...Object.fromEntries((config.models ?? []).map(({ id, ...m }) => [id, { ...m, own: true }])) };
}

const hostOf = (url: string) => { try { return new URL(url).hostname; } catch { return ""; } };
/** The name its key is kept by: one for each provider. */
export const slotOf = (baseURL: string) => { const host = hostOf(baseURL); return /^(localhost|127\.0\.0\.1)$/.test(host) ? "local" : Object.keys(PROVIDERS).find((id) => hostOf(PROVIDERS[id]!.baseURL) === host) ?? host; };

export interface Chosen extends Preset { id: string; apiKey: string }

/** The one that is chosen in Settings, for that part. */
export const usual = (config: StudioConfig, app = "") => ((app === "loopar" || app === "@studio") && config.framework) || config.use;

/** What runs in this machine needs none. */
export const keyOf = (config: StudioConfig, m: Preset) => config.keys[m.key] || (m.key === "local" ? "local" : "");

/** The model it works with, or null while there is none (or no key for it). `use`: another one, for this conversation. */
export function chosen(config = readConfig(), app = "", use = ""): Chosen | null {
  const one = (id: string) => {
    const preset = everyModel(config)[id], apiKey = preset && keyOf(config, preset);
    return preset && apiKey ? { ...preset, id, apiKey } : null;
  };
  return (use && one(use)) || one(usual(config, app));
}

/** Those there is a key for. */
export const ready = (config = readConfig()) => Object.entries(everyModel(config)).filter(([, p]) => keyOf(config, p)).map(([id, p]) => ({ id, label: p.label, price: p.price }));

/** It is given the pictures by itself: it takes them, and each one is a small part of a cent. Else, when it is asked. */
export const seesAll = (m: Preset | null) => !!m?.sees && m.price.input <= 2;

// ─── spending ────────────────────────────────────────────────────────────────

export const costOf = (price: Price, { input, output, cached = 0, written = 0 }: Usage) =>
  ((Math.max(0, input - cached - written) * price.input) + (written * (price.written ?? price.input)) + (cached * price.cached) + (output * price.output)) / 1e6;

const monthOf = (at: Date) => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}`;

/** One line per turn: two of them at once can't write over each other. */
export function noteSpend(entry: { app: string; task: string; model: string; usage: Usage; cost: number }) {
  fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  fs.appendFileSync(spendFile(), `${JSON.stringify({ month: monthOf(new Date()), at: Date.now(), ...entry })}\n`, { mode: 0o600 });
}

/** Dollars spent this month, in every project of this machine. */
export function spentThisMonth(now = new Date()) {
  const month = monthOf(now);
  let sum = 0;
  let text = "";
  try { text = fs.readFileSync(spendFile(), "utf8"); } catch { return 0; }
  for (const line of text.split("\n")) {
    if (!line.includes(month)) continue;
    try { const e = JSON.parse(line); if (e.month === month) sum += Number(e.cost) || 0; } catch { /* a line cut in half */ }
  }
  return sum;
}

/** Where this month's went: by model and by app, the most first. */
export function spending(now = new Date()) {
  const month = monthOf(now), models = new Map<string, { cost: number; times: number }>(), apps = new Map<string, { cost: number; times: number }>();
  let text = "", total = 0;
  try { text = fs.readFileSync(spendFile(), "utf8"); } catch { /* nothing yet */ }
  const add = (to: typeof models, name: string, cost: number) => { const was = to.get(name) ?? { cost: 0, times: 0 }; to.set(name, { cost: was.cost + cost, times: was.times + 1 }); };
  for (const line of text.split("\n")) {
    if (!line.includes(month)) continue;
    try { const e = JSON.parse(line), cost = Number(e.cost) || 0; if (e.month !== month) continue; total += cost; add(models, String(e.model || ""), cost); add(apps, String(e.app || ""), cost); } catch { /* a line cut in half */ }
  }
  const list = (m: typeof models) => [...m].map(([name, x]) => ({ name, ...x })).sort((a, b) => b.cost - a.cost);
  return { total, models: list(models), apps: list(apps) };
}

export const money = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);
