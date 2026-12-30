/**
 * The apps and their repositories, without the server: what changed, a
 * commit of the files you choose, and the push. Loopar has the Git accounts
 * (one per owner on GitHub): when it runs, it says who signs and it pushes
 * (../loopar/contract.ts); with it down, git uses this machine's own.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { appDir, FRAMEWORK, installerOf, STUDIO, whole } from "./files.ts";
import { isStudio } from "../loopar/instances.ts";
import { call } from "./loopar.ts";

export interface AppInfo {
  name: string;
  version: string | null;
  git: boolean;
  changed: number;
  ahead: number;
  behind: number;
  branch: string | null;
}

export interface ChangedFile { path: string; flag: string; added: number; removed: number; untracked: boolean }

export async function git(cwd: string, args: string[], { env = {}, timeout = 20_000 }: { env?: Record<string, string>; timeout?: number } = {}): Promise<string> {
  return await new Promise((resolve, reject) => {
    execFile("git", ["-c", "core.quotePath=false", ...args], { cwd, timeout, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0", ...env } }, (err, out, stderr) => {
      if (err) reject(new Error(String(stderr || err.message).trim()));
      else resolve(String(out));
    });
  });
}
const quiet = (p: Promise<string>) => p.catch(() => "");

/** The version in an installer.json: `App.version`. */
export function versionIn(text: string | null) {
  try { return (JSON.parse(text || "")?.App?.version as string) || null; } catch { return null; }
}
const installer = (root: string, app: string) => { try { return fs.readFileSync(installerOf(root, app), "utf8"); } catch { return null; } };

/** The apps on disk. The framework isn't one of them. */
export function appNames(root: string) {
  try {
    return fs.readdirSync(path.join(root, "apps"), { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name !== FRAMEWORK && !e.name.startsWith(".") && fs.existsSync(path.join(root, "apps", e.name, "installer.json")))
      .map((e) => e.name).sort();
  } catch { return []; }
}

/** What has a repository of its own: the framework, each app, or Studio. */
export function reposOf(root: string) {
  if (isStudio(root)) return fs.existsSync(path.join(root, ".git")) ? [STUDIO] : [];
  let apps: string[] = [];
  try { apps = fs.readdirSync(path.join(root, "apps")).filter((n) => n !== FRAMEWORK && !n.startsWith(".") && fs.existsSync(path.join(root, "apps", n, ".git"))).sort(); } catch { /* none */ }
  return [...(fs.existsSync(path.join(root, ".git")) ? [FRAMEWORK] : []), ...apps];
}

export const appInfo = async (root: string, name: string): Promise<AppInfo> => ({ name, version: versionIn(installer(root, name)), ...await repoInfo(appDir(root, name)) });

/** Where a repository stands. `tracked`: without the files git doesn't know. */
export async function repoInfo(cwd: string, { tracked = false } = {}): Promise<Omit<AppInfo, "name" | "version">> {
  const info = { git: fs.existsSync(path.join(cwd, ".git")), changed: 0, ahead: 0, behind: 0, branch: null as string | null };
  if (!info.git) return info;
  const out = await quiet(git(cwd, ["status", "--porcelain=v2", "--branch", ...(tracked ? ["--untracked-files=no"] : [])]));
  for (const line of out.split("\n")) {
    if (line.startsWith("# branch.head ")) { const b = line.slice(14).trim(); info.branch = b === "(detached)" ? null : b; }
    else if (line.startsWith("# branch.ab ")) { const m = /\+(\d+) -(\d+)/.exec(line); info.ahead = Number(m?.[1] || 0); info.behind = Number(m?.[2] || 0); }
    else if (line && !line.startsWith("#")) info.changed++;
  }
  return info;
}

export async function changedFiles(root: string, app: string): Promise<ChangedFile[]> {
  const cwd = appDir(root, app);
  const stats = new Map<string, [number, number]>();
  for (const part of (await quiet(git(cwd, ["diff", "--numstat", "-z", "--no-renames", "HEAD"]))).split("\0")) {
    const m = /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(part);
    if (m) stats.set(m[3], [Number(m[1]) || 0, Number(m[2]) || 0]);
  }
  const files: ChangedFile[] = [];
  for (const line of (await git(cwd, ["status", "--porcelain", "-z", "--no-renames", "--untracked-files=all"])).split("\0")) {
    if (line.length < 4) continue;
    const file = line.slice(3), untracked = line.startsWith("??");
    let [added, removed] = stats.get(file) || [0, 0];
    if (untracked) { try { added = fs.readFileSync(path.join(cwd, file), "utf8").split("\n").length - 1; } catch { /* a folder */ } }
    files.push({ path: file, flag: line.slice(0, 2).trim() || "?", added, removed, untracked });
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

/** A file's before and after, for its diff. */
export async function versionsOf(root: string, app: string, file: string) {
  const cwd = appDir(root, app);
  const before = await git(cwd, ["show", `HEAD:${file}`]).catch(() => null);
  let after = "";
  try { after = fs.readFileSync(path.join(cwd, file), "utf8"); } catch { /* deleted */ }
  return { before, after };
}

// ─── the version ─────────────────────────────────────────────────────────────

export interface VersionState { committed: string | null; current: string | null; entities: boolean }

/** The version committed and the one on disk, and whether an entity changed (sites only migrate with a new version). */
export async function versionState(root: string, app: string, files: ChangedFile[]): Promise<VersionState> {
  // The framework's is raised where it is published (App Manager).
  if (whole(app)) return { committed: null, current: null, entities: false };
  const committed = versionIn(await git(appDir(root, app), ["show", "HEAD:installer.json"]).catch(() => null));
  return { committed, current: versionIn(installer(root, app)), entities: files.some((f) => /(^|\/)entities\/.*\.def\.ts$/.test(f.path)) };
}

export function nextVersion(version: string, step: "minor" | "patch") {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(version || "");
  if (!m) return null;
  return step === "minor" ? `${m[1]}.${Number(m[2]) + 1}.0` : `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}

/** Write the version where an installer keeps it: `App.version` and the App record. The rest stays letter by letter. */
export function setVersion(root: string, app: string, version: string) {
  const file = installerOf(root, app);
  const text = fs.readFileSync(file, "utf8");
  const json = JSON.parse(text);
  if (json.App) json.App.version = version;
  const record = json.documents?.[`App:${json.App?.name || app}`];
  if (record) record.version = version;
  const indent = /^\{\r?\n(\s+)"/.exec(text)?.[1] ?? "  ";
  fs.writeFileSync(file, JSON.stringify(json, null, indent) + (text.endsWith("\n") ? "\n" : ""));
}

// ─── what must not go up ─────────────────────────────────────────────────────

const SECRETS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "a private key"],
  [/\b(?:sk|rk)_live_\w{16,}/, "a live Stripe key"],
  [/\bsk-[A-Za-z0-9_-]{24,}/, "an AI provider key"],
  [/\bAKIA[0-9A-Z]{16}\b/, "an AWS key"],
  [/\b(?:ghp|gho|ghu|ghs)_\w{30,}|\bgithub_pat_\w{30,}/, "a GitHub token"],
  [/\bAIza[\w-]{35}\b/, "a Google key"],
  [/\bxox[abp]-[\w-]{20,}/, "a Slack token"],
];

/** Keys and passwords in what would go up: only what is new, by file. */
export async function secretsIn(root: string, app: string, files: string[]) {
  const found: string[] = [];
  for (const file of files) {
    if (/(^|\/)\.env(\.|$)/.test(file) && !/example|sample/.test(file)) { found.push(`${file}: an environment file`); continue; }
    const { before, after } = await versionsOf(root, app, file);
    const known = new Set((before || "").split("\n"));
    const fresh = after.split("\n").filter((l) => !known.has(l)).join("\n");
    for (const [re, what] of SECRETS) if (re.test(fresh)) found.push(`${file}: ${what}`);
  }
  return found;
}

// ─── commit and push ─────────────────────────────────────────────────────────

export interface Who { by: "loopar" | "machine"; name: string; email: string; account?: string; note?: string }

export const remoteOf = async (root: string, app: string) => (await quiet(git(appDir(root, app), ["remote", "get-url", "origin"]))).trim().replace(/\/\/[^@/]*@/, "//");

/** Who signs and pushes: the account Loopar has for that repository, else this machine's git. */
export async function whoPushes(root: string, app: string): Promise<Who> {
  let note = "";
  if (app !== STUDIO) try {
    const { account } = await call(root, "account", { app }, { timeoutMs: 8000 });
    if (account) return { by: "loopar", name: account.author.name, email: account.author.email, account: account.name };
    note = "Loopar has no Git account for it";
  } catch (e: any) { note = e?.code === "CORE_DOWN" ? "the server is down" : e?.code === "CORE_TIMEOUT" ? "restart the server so it can answer" : e.message; }
  const cwd = appDir(root, app);
  const [name, email] = await Promise.all([quiet(git(cwd, ["config", "user.name"])), quiet(git(cwd, ["config", "user.email"]))]);
  return { by: "machine", name: name.trim(), email: email.trim(), note };
}

export async function commit(root: string, app: string, { files, message, who }: { files: string[]; message: string; who: Who }) {
  const cwd = appDir(root, app);
  if (!files.length) throw new Error("Choose at least one file.");
  if (!message.trim()) throw new Error("The commit needs a message.");
  if (!who.name || !who.email) throw new Error("Git doesn't know who you are here. Start the server (Loopar has your Git account), or set user.name and user.email in git.");
  const branch = (await quiet(git(cwd, ["symbolic-ref", "-q", "--short", "HEAD"]))).trim();
  if (!branch) throw new Error(`apps/${app} is pinned to a version. Go back to the latest in App Manager › Versions before you commit.`);
  const as = ["-c", `user.name=${who.name}`, "-c", `user.email=${who.email}`];
  const write = { env: { GIT_OPTIONAL_LOCKS: "1" } };
  // `--` and literal paths: a file name is never an option nor a pattern.
  await git(cwd, ["--literal-pathspecs", "add", "-A", "--", ...files], write);
  // Only the chosen ones, even if something else was already staged.
  await git(cwd, ["--literal-pathspecs", ...as, "commit", "-m", message.trim(), "--only", "--", ...files], write);
  const sha = (await git(cwd, ["rev-parse", "--short", "HEAD"])).trim();
  // A commit that ships a new version is that version (App Manager › Versions).
  const version = versionIn(await quiet(git(cwd, ["show", "HEAD:installer.json"])));
  const tag = version ? `${app}@${version}` : null;
  let tagged: string | null = null;
  if (tag && !(await quiet(git(cwd, ["tag", "--list", tag]))).trim()) {
    await git(cwd, [...as, "tag", "-a", tag, "-m", `${app} ${version}`], write);
    tagged = tag;
  }
  return { sha, tag: tagged };
}

const DENIED = /\b403\b|permission to .* denied|authentication failed|could not read (username|password)|repository not found|permission denied/i;

export async function push(root: string, app: string, who: Who) {
  if (who.by === "loopar") return void await call(root, "push", { app }, { timeoutMs: 130_000 });
  const cwd = appDir(root, app);
  const branch = (await git(cwd, ["symbolic-ref", "--short", "HEAD"])).trim();
  const tracked = !!(await quiet(git(cwd, ["rev-parse", "--abbrev-ref", "@{u}"]))).trim();
  try { await git(cwd, ["push", "--follow-tags", ...(tracked ? [] : ["-u", "origin", branch])], { timeout: 120_000, env: { GIT_OPTIONAL_LOCKS: "1" } }); }
  catch (e: any) {
    if (DENIED.test(e.message)) throw new Error(`This machine's git can't push to that repository. ${who.note ? `(${who.note}.) ` : ""}The commit is done: push it with the server running, which has your Git accounts.\n\n${e.message}`);
    throw e;
  }
}
