/** What goes up of an app, and sending it: the same for the terminal and for the window. No AI. */
import fs from "node:fs";
import { appInfo, changedFiles, commit, nextVersion, push, remoteOf, setVersion, versionState, whoPushes, type ChangedFile, type VersionState, type Who } from "./git.ts";
import { installerOf } from "./files.ts";

export type Bump = "none" | "patch" | "minor";
export interface Ready { files: (ChangedFile & { on: boolean })[]; version: VersionState; bump: Bump; remote: string; ahead: number; behind: number }

export async function prepare(root: string, app: string): Promise<Ready> {
  const [files, info, remote] = await Promise.all([changedFiles(root, app), appInfo(root, app), remoteOf(root, app)]);
  const version = await versionState(root, app, files);
  return {
    // New files that look like notes or leftovers aren't chosen for you.
    files: files.map((f) => ({ ...f, on: !(f.untracked && !/\.(ts|tsx|js|jsx|css|json|md|svg|png|jpe?g|webp|gif|woff2?)$/i.test(f.path)) && !/(^|\/)(\.DS_Store|\.env.*)$/.test(f.path) })),
    version, remote, ahead: info.ahead, behind: info.behind,
    // Sites only migrate an entity with a new version.
    bump: version.entities && version.current === version.committed ? "minor" : "none",
  };
}

export interface Send { files: string[]; message: string; bump: Bump; version: VersionState | null; ahead: number; behind: number; remote: string; /** Only the commit. */ only?: boolean; who?: Who | null }

/** Why it can't be sent, or "". */
export function refusal({ files, ahead, behind, remote, only }: Pick<Send, "files" | "ahead" | "behind" | "remote" | "only">, changed: number) {
  if (!files.length && (only || !ahead)) return changed ? "Choose at least one file." : "There is nothing to commit or push.";
  if (!only && behind) return `The repository has ${behind} commit${behind > 1 ? "s" : ""} you don't have: pull first (App Manager). You can commit now and push later.`;
  if (!only && !remote) return "It has no remote repository: connect it in the desk, App Manager › Publish.";
  return "";
}

/** Commit what was chosen, and push it. What was done is told as it happens: a push that fails leaves the commit. */
export async function send(root: string, app: string, s: Send, doing: (what: string) => void = () => {}): Promise<{ done: string[]; error: string }> {
  const done: string[] = [];
  const installer = installerOf(root, app);
  const next = s.files.length && s.bump !== "none" ? nextVersion(s.version?.current || "", s.bump) : null;
  let before: string | null = null;
  try {
    const who = s.who ?? await whoPushes(root, app);
    if (s.files.length) {
      doing("committing");
      if (next) { before = fs.readFileSync(installer, "utf8"); setVersion(root, app, next); }
      const files = next && !s.files.includes("installer.json") ? [...s.files, "installer.json"] : s.files;
      const { sha, tag } = await commit(root, app, { files, message: s.message, who });
      before = null;
      done.push(`Commit ${sha} · ${s.message}`);
      if (tag) done.push(`Version ${tag}`);
    }
    if (!s.only) {
      doing(`pushing${who.by === "loopar" ? ` with ${who.account}` : ""}`);
      await push(root, app, who);
      done.push(`Pushed to ${s.remote.replace(/^https:\/\//, "").replace(/\.git$/, "")}`);
    }
    return { done, error: "" };
  } catch (e: any) {
    // The version goes back with the commit that didn't happen.
    if (before !== null) fs.writeFileSync(installer, before);
    return { done, error: String(e?.message || e) };
  }
}
