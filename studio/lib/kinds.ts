/**
 * What each thing of a Loopar's folder is, by where it is: the whole folder is
 * seen and worked on, and this says what of it a model may be told. Only by
 * the path: the page of the window uses it too.
 *
 *   code     the framework and the apps
 *   config   of a site or of the server: out of git, told without its keys
 *   secret   where keys are: a model is told that it is there, and of an .env its names
 *   data     what the sites keep: records, what was uploaded. Never told
 *   made     made by a program: libraries, builds, logs. What is wrong with it, state.ts says
 */
export type PathKind = "code" | "config" | "secret" | "data" | "made";

const MADE = /^(node_modules|\.git|dist|\.(?:loopar|turbo|cache|next|vite|DS_Store))$/;
/** With other names too, but only where a project has them: inside, it is a page or a module. */
const MADE_ABOVE = /^(coverage|logs|out|_to_delete|build)$/;
/** Of the server: copies of its sites, and what was uploaded to them. */
const KEPT = /^(backups|uploads|spaces)$/;
const LEFT = /\.(log|err|tgz|tsbuildinfo|bak|sock|pid|tmp)$|^(\.eslintcache|stats\.html)$/i;
const RECORDS = /\.(sqlite3?|db)([-.].*)?$|\.(dump|sql|sql\.gz)$/i;
const KEYS = /^\.env(\.|$)|\.(pem|key|p12|pfx|crt|cer|keystore|jks)$|^id_(rsa|ed25519|ecdsa)|^\.tracking-salt$|^\.(npmrc|netrc|pgpass)$/i;

export function kindOf(rel: string): PathKind {
  const parts = rel.split("/").filter(Boolean), last = parts.at(-1) ?? "";
  const top = parts[0] === "apps" ? parts[2] ?? "" : parts[0] ?? "";
  if (parts.some((p) => MADE.test(p)) || MADE_ABOVE.test(top) || LEFT.test(last)) return "made";
  if (KEPT.test(parts[0] ?? "")) return "data";
  if (/^\.env\.(example|sample)$/.test(last)) return "code";
  if (KEYS.test(last) || parts[0] === "certs") return "secret";
  if (RECORDS.test(last)) return "data";
  if (parts[0] === "config") return "config";
  if (parts[0] !== "sites") return "code";
  // Of a site, only what says how it is: anything else may be of somebody.
  if (parts.length <= 2) return "config";
  if (parts.length === 3) return /^(config|themes?)$/.test(last) || /\.(json|css|ts|js|md)$/.test(last) ? "config" : "data";
  return /^(config|themes?)$/.test(parts[2]!) ? "config" : "data";
}

/** It isn't in git: nothing but Studio keeps how it was. */
export const outOfGit = (rel: string) => ["config", "secret", "data"].includes(kindOf(rel));
/** A folder that a program makes again: it isn't worth keeping. */
export const madeAgain = (rel: string) => /(^|\/)(node_modules|coverage|\.turbo|\.cache|\.vite|\.next)$/.test(rel) || (/(^|\/)(dist|build)$/.test(rel) && kindOf(rel) === "made");
/** The app a file is in, "loopar" for the framework, or "" for what is of the server: its settings, its sites. */
export const partOf = (rel: string) => (["config", "data"].includes(kindOf(rel)) || /^(sites|config|certs)(\/|$)/.test(rel) ? "" : /^apps\/([^/]+)\/?/.exec(rel)?.[1] ?? "loopar");
