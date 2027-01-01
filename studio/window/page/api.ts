/** Asking the window's server, and what it answers (../server.ts). */
import type { ChangedFile, VersionState, Who, AppInfo } from "../../engine/git.ts";
import type { Found, Hit, Listed } from "../../engine/browse.ts";
import type { Releasing } from "../../engine/release.ts";
import type { Fact } from "../../engine/state.ts";
import type { Gone } from "../../engine/trash.ts";
import type { FileDiff } from "../../engine/files.ts";
import type { Finding, Session } from "../../engine/session.ts";
import type { Use } from "../../engine/talk.ts";
import type { CodeTypes, CheckResult, Site } from "../../loopar/contract.ts";

export type { Releasing, Use, AppInfo, Fact, Found, Gone, Hit, Listed, CheckResult, ChangedFile, CodeTypes, FileDiff, Finding, Site };
export type Turn = Omit<Session, "changes" | "given"> & { waits: boolean; corrects: boolean; to: string | null; dir: string | null; /** Of the last one: the model of the conversation, a stronger one that would correct it by itself, and one you may ask for. */ using?: string; by?: string; higher?: string; /** How many times the price of the one in use. */ times?: number; /** That one is who reviews: with it, nobody would. */ alone?: boolean };
export interface Brief { id: string; app: string; apps: string[]; /** The files it knew, and the most it did with each. */ files: Record<string, Use>; task: string; title: string; status: Session["status"]; at: number; summary: string; waits: boolean; applied: boolean; failed: number }
export interface Loopar {
  path: string; name: string; folder: string; gone: boolean; error: string; busy: string; version: string; mode: "development" | "production" | null; locked: boolean; port: number | null; sites: Site[];
  server: { status: string; since: number | null; crashes: number; cpu: number | null; rss: number } | null; behind: number; /** Why the framework isn't changed in it, or "". */ coreShut: string; clashes: string[]; /** It is the folder of Studio itself. */ studio: boolean;
}
/** Its name, what it does, and if it is of working on Loopar itself. */
export type Command = [string, string, boolean?];
export interface State { version: string; loopars: Loopar[]; preview: number; model: { label: string; framework: string } | null; /** Those with a key, and the ones that are chosen. */ models: { id: string; label: string; price: { input: number; output: number } }[]; /** Who reviews, or "". */ reviewer: string; usual: { app: string; framework: string }; spent: number; monthly: number; commands: Command[]; extensions: string[]; machine: Turn | null }
export interface Pushing { files: (ChangedFile & { on: boolean })[]; version: VersionState; bump: "none" | "patch" | "minor"; remote: string; ahead: number; behind: number; who: Who; secrets: string[]; versions: { patch: string | null; minor: string | null }; message: string }
export interface ModelRow { id: string; own: boolean; label: string; provider: string; key: string; model: string; baseURL: string; price: { input: number; cached: number; output: number }; sees?: boolean; /** Its level with code, when it is known. */ power?: number }
interface Spent { name: string; cost: number; times: number }
export interface ModelConfig { use: string; monthly: number; framework?: string; upTo?: string; tries: number; perTask: number; reviewer?: string; /** The providers there is a key of. */ has: string[]; /** Up to which level one may go on by itself, while nobody chose. */ byItself: number; levels: number; models: ModelRow[]; providers: { id: string; label: string; baseURL: string }[]; spending: { total: number; models: Spent[]; apps: Spent[] } }

export const FRAMEWORK = "loopar";
export const STUDIO = "@studio";
export const MACHINE = "@machine";

export class Refused extends Error { declare code: string; constructor(message: string, code = "") { super(message); this.code = code; } }

async function answer(r: Response) {
  if (r.status === 403) throw new Refused("This window isn't let in any more. Open it again: loopar studio", "CLOSED");
  const v = await r.json();
  if (!r.ok) throw new Refused(v?.error || `It answered ${r.status}`, v?.code);
  return v;
}
const gone = () => { throw new Refused("Studio isn't answering. Open the window again: loopar studio", "GONE"); };

export const get = <T>(what: string, q: Record<string, string> = {}): Promise<T> => fetch(`/api/${what}?${new URLSearchParams(q)}`).catch(gone).then(answer);
export const post = <T>(what: string, /** A file goes as it is. */ body: unknown = {}): Promise<T> => fetch(`/api/${what}`, { method: "POST", headers: { "content-type": body instanceof Blob ? "application/octet-stream" : "application/json", "x-studio": "1" }, body: body instanceof Blob ? body : JSON.stringify(body) }).catch(gone).then(answer);

export const money = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);
export function ago(at: number) {
  const s = (Date.now() - at) / 1000;
  return s < 60 ? "just now" : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : new Date(at).toLocaleDateString([], { month: "short", day: "numeric" });
}
export function lasting(ms: number) {
  const s = Math.round(ms / 1000);
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : s < 86400 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min` : `${Math.floor(s / 86400)} d`;
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** With its port, when it isn't the usual one. */
export const hostOf = (s: Site) => { try { return new URL(s.url).host; } catch { return s.domain; } };
export const nameOf = (app: string) => (app === FRAMEWORK ? "the framework" : app === STUDIO ? "Studio" : app);
