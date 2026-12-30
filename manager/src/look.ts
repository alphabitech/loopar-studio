/** How each Loopar of this machine is, for the list and for the screen: what it is called, its state, and what has to be known. */
import path from "node:path";
import { wanted } from "./bun.ts";
import { isLoopar, No, readInstances, rootOf } from "./home.ts";
import { about, bootService, cutOff, run, server, type Server } from "./loopar.ts";

/** `cut`: it ran, and the machine went off. `falling`: it falls and is started again, over and over. */
export type State = "on" | "starting" | "stopping" | "falling" | "fallen" | "off" | "cut" | "gone";

export interface Seen {
  path: string;
  name: string;
  state: State;
  version: string;
  production: boolean;
  port: number;
  /** Where it answers the domains: ports of which there is one in the machine. */
  fronts: number[];
  bun: string | null;
  /** It starts with the machine. */
  boot: boolean;
  server: Server | null;
}

/** Its folder's name, with the one above when two are called the same. */
export const nameIn = (paths: string[], p: string) => (paths.some((x) => x !== p && path.basename(x) === path.basename(p)) ? path.join(path.basename(path.dirname(p)), path.basename(p)) : path.basename(p));

/** How each state is told. */
export const STATES: Record<State, [color: "green" | "yellow" | "red" | "gray", mark: string, words: string]> = {
  on: ["green", "●", "on"], starting: ["yellow", "●", "starting"], stopping: ["yellow", "●", "stopping"], falling: ["red", "✗", "falling"], fallen: ["red", "✗", "fallen"],
  off: ["gray", "○", "off"], cut: ["yellow", "○", "off, with the machine"], gone: ["yellow", "?", "its folder is gone"],
};

const RECENT = 2 * 60_000;

function stateOf(root: string, s: Server | null): State {
  if (!s) return cutOff(root) ? "cut" : "off";
  if (s.status === "online") return "on";
  if (s.status === "errored") return "fallen";
  if (s.status === "stopping") return "stopping";
  if (s.status !== "launching") return "off";
  return s.lastCrash && Date.now() - s.lastCrash.at < RECENT ? "falling" : "starting";
}
/** Something is wrong with it. */
export const broken = (state: State) => state === "fallen" || state === "falling";
/** It was asked to run, and it doesn't. */
export const down = (state: State) => broken(state) || state === "cut";

export async function look(root: string, name = path.basename(root)): Promise<Seen> {
  if (!isLoopar(root)) return { path: root, name, state: "gone", version: "", production: false, port: 0, fronts: [], bun: null, boot: false, server: null };
  const { version, production, port, fronts } = about(root), s = await server(root);
  return { path: root, name, state: stateOf(root, s), version, production, port, fronts, bun: wanted(root), boot: !!bootService(root), server: s };
}

export function lookAll() {
  const paths = readInstances().map((i) => i.path);
  return Promise.all(paths.map((p) => look(p, nameIn(paths, p))));
}

/** The one that is meant by a word: its name in the list, or its folder. */
export function found(word: string): string | null {
  const paths = readInstances().map((i) => i.path), named = paths.filter((p) => nameIn(paths, p) === word || path.basename(p) === word);
  if (named.length > 1) throw new No(`There are ${named.length} called ${word}: ${named.map((p) => nameIn(paths, p)).join(", ")}. Say which.`);
  return named[0] ?? (/[\\/.~]/.test(word) ? rootOf(word) : null);
}

/** Its repository has something that it doesn't. It is only asked: nothing of it changes. */
export async function hasNews(root: string) {
  const git = async (...args: string[]) => (await run("git", args, { cwd: root, more: { GIT_TERMINAL_PROMPT: "0", GIT_SSH_COMMAND: "ssh -oBatchMode=yes -oConnectTimeout=5" } })).trim();
  try {
    const [remote, ...branch] = (await git("rev-parse", "--abbrev-ref", "@{u}")).split("/");
    const last = (await git("ls-remote", remote!, `refs/heads/${branch.join("/")}`)).split(/\s/)[0];
    return !!last && !await git("merge-base", "--is-ancestor", last, "HEAD").then(() => true, () => false);
  } catch { return false; }
}
