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

/**
 * Models that come ready, with their price in December 2026. Where it changes
 * with the hour (DeepSeek), the highest: the limit is never passed by surprise.
 */
export const PRESETS: Record<string, Preset> = {
  pro: { label: "DeepSeek V4 Pro", provider: "DeepSeek", key: "deepseek", model: "deepseek-v4-pro", baseURL: "https://api.deepseek.com", price: { input: 1.32, cached: 0.044, output: 3.96 } },
  flash: { label: "DeepSeek Flash", provider: "DeepSeek", key: "deepseek", model: "deepseek-flash", baseURL: "https://api.deepseek.com", price: { input: 0.3, cached: 0.006, output: 1.2 } },
  luna: { label: "GPT-6 Luna", provider: "OpenAI", key: "openai", model: "gpt-6-luna", baseURL: "https://api.openai.com/v1", price: { input: 0.1, cached: 0.01, output: 0.5, written: 0.125 }, sees: true },
};

export interface StudioConfig {
  /** A preset, or "other" with its own `other`. */
  use: string;
  other?: Preset;
  /** Another one for the framework, whose changes reach every app: as `use`. None: the same. */
  framework?: string;
  keys: Record<string, string>;
  /** Dollars. */
  monthly: number;
  perTask: number;
}

const configFile = () => path.join(home(), "studio.json");
const spendFile = () => path.join(home(), "studio-spend.jsonl");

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

export interface Chosen extends Preset { apiKey: string }

/** The model it works with, or null while there is none (or no key for it). */
export function chosen(config = readConfig(), app = ""): Chosen | null {
  const use = ((app === "loopar" || app === "@studio") && config.framework) || config.use;
  const preset = use === "other" ? config.other : PRESETS[use];
  const apiKey = preset && config.keys[preset.key];
  return preset && apiKey ? { ...preset, apiKey } : null;
}

/** It is given the pictures by itself: it takes them, and each one is a small part of a cent. Else, when it is asked. */
export const seesAll = (m: Preset | null) => !!m?.sees && m.price.input <= 1;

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

export const money = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);
