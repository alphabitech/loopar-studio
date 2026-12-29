/** The keys, for the `?` window. Everything the mouse does has a key: a new button gets its line here too. */
import { studioState } from "./work.ts";

type Keys = [key: string, what: string][];

const LEFT: Keys = [
  ["↑ ↓", "choose a Loopar or an app"],
  ["Enter", "say what to do"],
  ["/", "a command"],
  ["Tab", "left side / writing"],
  ["s x r", "start stop restart it"],
  ["o", "open its site"],
  ["w", "all this in a window"],
  ["l", "its log"],
  ["t", "its own terminal"],
  ["n", "a new app in it"],
  ["u", "bring it up to date"],
  ["p", "push the app"],
  ["i a d", "install · add · take off"],
  ["m h", "model · history"],
  ["F5", "read everything again"],
  ["q", "quit (Ctrl+C: always)"],
];

const WORK: Keys = [
  ["y", "approve · commit and push"],
  ["Enter", "write · send"],
  ["↑ ↓ PgDn", "history, scroll, move"],
  ["Space", "choose a finding or file"],
  ["f", "fix the chosen · correct"],
  ["u", "undo its change"],
  ["p", "push the app"],
  ["c e", "push: only commit, message"],
  ["v s", "push: version, AI message"],
  ["m h", "model · history"],
  ["x", "stop"],
  ["l", "the server's log"],
  ["Esc", "back (what works goes on)"],
  ["q", "quit (Ctrl+C: always)"],
];

export function helpOf() {
  return studioState().view === "home" ? { title: "The Loopars", keys: LEFT } : { title: "The work", keys: WORK };
}
