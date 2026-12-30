/**
 * `loopar`, alone: the Loopars of this machine in a screen. What takes long or
 * asks something (install, update, repair, boot) is done by the same commands
 * as typed, and told here. Nothing leaves this screen: also the own terminal
 * of each is opened in it.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { A, enterScreen, exitScreen, stripAnsi } from "../ui/term.ts";
import { createDecoder } from "../ui/keys.ts";
import { openUrl } from "../ui/open-url.ts";
import { frame, WORKING, type One, type Region, type Talk, type View } from "../ui/frame.ts";
import { add } from "../ui/talk.ts";
import { APART, bunOf } from "./bun.ts";
import { forgetInstance, noteInstance, readInstances, rootOf, short } from "./home.ts";
import { lastWords, log, power, siteUrl } from "./loopar.ts";
import type { Answer, Face } from "./face.ts";
import { repair } from "./repair.ts";
import { broken, hasNews, lookAll } from "./look.ts";
import { clashes, cpu, disk, fronts, machine } from "./machine.ts";
import { CODE } from "./own.ts";
import * as jobs from "./jobs.ts";

/** As the others are called: ~/loopar, ~/loopar-2… */
function newFolder() {
  for (let n = 1; ; n++) { const name = n === 1 ? "~/loopar" : `~/loopar-${n}`; if (!fs.existsSync(full(name))) return name; }
}
const full = (dir: string) => dir.replace(/^~(?=\/|$)/, os.homedir());

interface Doing extends Talk { answer: ((a: Answer) => void) | null; stop: (() => void) | null; askedAt: number }

const DOING = { start: "starting", stop: "stopping", restart: "restarting" };

export async function screen(first: string | null): Promise<number> {
  const v: View & { ask: null | { text: string; title: string; yes: () => void }; input: null | { label: string; title: string; value: string; done: (value: string) => void } } = { all: [], shared: { is: null, disk: null, fronts: [], clashes: [] }, at: 0, tab: "log", inside: false, talk: null, log: [], up: 0, ask: null, input: null, keys: false, message: null, pressed: "" };
  /** What was seen of each: a repair stays in front of its Loopar. */
  const tabs = new Map<string, View["tab"]>();
  const busy = new Map<string, string>(), news = new Set<string>();
  /** The repairs, of each Loopar the last one: they go on while others are looked at. */
  const talks = new Map<string, Doing>();
  let seenUp = 0;
  let regions: Region[] = [], drawn: string[] = [], away = false, leave: (code: number) => void = () => {};
  const one = () => v.all[v.at];

  function draw() {
    if (away) return;
    const width = process.stdout.columns || 80, height = process.stdout.rows || 24, f = frame(v, width, height);
    regions = f.regions; seenUp = f.up;
    // Only the rows that changed: over a slow connection, that is what is felt.
    const out = f.rows.map((r, i) => (r === drawn[i] ? "" : `\x1b[${i + 1};1H${r}\x1b[K`)).join("");
    drawn = f.rows;
    if (out) process.stdout.write(`\x1b[?2026h${out}\x1b[?2026l`);
  }
  // It is where the keys are told: what went well doesn't stay.
  let telling: ReturnType<typeof setTimeout> | undefined;
  const say = (text: string, bad = false) => { v.message = { text, bad }; clearTimeout(telling); if (!bad) telling = setTimeout(() => { v.message = null; draw(); }, 4000); draw(); };
  const again = () => { drawn = []; process.stdout.write("\x1b[2J"); draw(); };

  // ─── how they are
  const words = new Map<string, { of: number; text: string }>();
  async function see() {
    const was = one()?.path ?? first, had = v.all.map((l) => l.path), all = await lookAll();
    v.all = all.map((l): One => {
      const at = l.server?.lastCrash?.at ?? 0;
      if (broken(l.state) && words.get(l.path)?.of !== at) words.set(l.path, { of: at, text: lastWords(l.path) });
      return { ...l, url: l.state === "gone" ? null : siteUrl(l.path), busy: busy.get(l.path) ?? (talks.get(l.path)?.over === false ? WORKING : ""), asks: !!talks.get(l.path)?.question, news: news.has(l.path), words: broken(l.state) ? words.get(l.path)?.text ?? "" : "" };
    });
    v.all.push(...[...coming.values()].filter((c) => !v.all.some((l) => l.path === c.path)));
    // One that wasn't there is the one that was just installed.
    const fresh = had.length ? v.all.findIndex((l) => !had.includes(l.path)) : -1, i = fresh >= 0 ? fresh : v.all.findIndex((l) => l.path === was);
    if (v.at >= 0 || fresh >= 0) v.at = i >= 0 ? i : Math.min(v.at, Math.max(0, v.all.length - 1));
    cpu();
    Object.assign(v.shared, { clashes: clashes(all), disk: disk(all.filter((l) => l.state !== "gone").map((l) => l.path)) });
    readMachine();
    readLog();
    draw();
  }
  /** Only while it is looked at: it has to be asked to other programs. */
  let asked = 0;
  function readMachine() {
    if (v.at >= 0) return;
    v.shared.is = machine();
    if (Date.now() - asked < 4000) return;
    asked = Date.now();
    const ports = [...new Set([80, 443, ...v.all.flatMap((l) => l.fronts)])].sort((a, b) => a - b);
    void fronts(ports, v.all).then((f) => { v.shared.fronts = f; draw(); });
  }
  /** Is there an update? Asked once, and again after what could have brought it. */
  const askNews = () => { for (const { path: p } of readInstances()) void hasNews(p).then((has) => (has ? news.add(p) : news.delete(p))); };
  function readLog() {
    const l = one();
    if (!l || l.state === "gone") { v.log = []; return; }
    const next = log(l.path, v.inside ? 512 * 1024 : 64 * 1024);
    // Looking back: it stays where it is.
    if (v.up && next.length > v.log.length) v.up += next.length - v.log.length;
    v.log = next;
  }
  /** What is seen of the one that is chosen, and whether the keys are for it. */
  const look = (tab: View["tab"], inside: boolean) => {
    const at = one()?.path ?? "";
    tabs.set(at, tab);
    Object.assign(v, { tab, inside, talk: tab === "repair" ? talks.get(at) ?? null : null, up: 0 });
    readMachine();
    readLog();
    draw();
  };
  const choose = (i: number) => { v.at = Math.max(-1, Math.min(v.all.length - 1, i)); look(tabs.get(one()?.path ?? "") ?? "log", false); };
  const move = (n: number) => { v.up = Math.max(0, Math.min(v.up + n, Math.max(0, v.log.length - 5))); draw(); };

  // ─── what is done with them
  async function turn(l: One, what: keyof typeof DOING) {
    if (busy.has(l.path)) return say(`${l.name} is ${busy.get(l.path)}.`);
    busy.set(l.path, DOING[what]);
    v.message = null;
    void see();
    try { await power(l.path, await bunOf(l.path), what); if (what !== "stop") say(`${l.name} is on${l.url ? `: ${l.url}` : ""}`); }
    catch (e: any) { say(`${l.name} doesn't ${what}: ${e.message}`, true); }
    busy.delete(l.path);
    await see();
  }
  // ─── what takes a while: told under the one it is of
  /** Those that are being installed: there is no Loopar there yet. */
  const coming = new Map<string, One>();
  function work(at: string, title: string, run: (face: Face) => Promise<unknown>) {
    const was = talks.get(at);
    if (was && !was.over) return look("repair", true);
    const t: Doing = { title, items: [], question: null, at: 0, input: "", stops: false, over: false, up: null, from: 0, answer: null, stop: null, askedAt: 0 };
    talks.set(at, t);
    let fresh = true;
    const face: Face = {
      alone: false,
      tell(item) {
        add(t.items, item);
        // What it says after working begins what has to be read.
        if (fresh && (item.kind === "diff" || (item.kind === "text" && item.as !== "mine"))) { t.from = t.items.length - 1; fresh = false; }
        draw();
      },
      ask: (q) => new Promise((done) => { Object.assign(t, { question: q, at: 0, input: q.secret ? "" : q.value ?? "", askedAt: Date.now(), answer: (a: Answer) => { Object.assign(t, { question: null, answer: null, input: "", up: null }); fresh = true; done(a); void see(); } }); void see(); }),
      stops(how) { t.stop = how; t.stops = !!how; draw(); },
    };
    const end = () => { t.over = true; t.stops = false; coming.delete(at); askNews(); void see(); };
    void run(face).then(end, (e: any) => { face.tell({ kind: "text", as: "error", text: e.message }); end(); });
    look("repair", true);
  }
  function answer(i: number) {
    const t = v.talk as Doing | null, o = t?.question?.options[i];
    // An Enter from before it asked isn't an answer.
    if (!t?.answer || Date.now() - t.askedAt < 400) return;
    if (t.input.trim()) t.answer({ said: t.question!.secret ? t.input : t.input.trim() }); else if (o) t.answer({ key: o.key });
  }
  const move2 = (n: number) => { const t = v.talk; if (t) { t.up = Math.max(0, seenUp + n); draw(); } };

  const ask = (title: string, text: string, yes: () => void) => { v.ask = { title, text, yes }; v.message = null; draw(); };
  const type = (title: string, label: string, value: string, done: (value: string) => void) => { v.input = { title, label, value, done }; v.message = null; draw(); };

  /** Its own terminal, in this same screen. What it says when it doesn't open is told here, and why. */
  async function enter(l: One) {
    try { await bunOf(l.path, (line) => say(line)); } catch (e: any) { return say(e.message, true); }
    const file = path.join(os.tmpdir(), `loopar-${process.pid}.txt`), errors = fs.openSync(file, "w", 0o600);
    away = true;
    process.stdout.write(`\x1b[?7h${A.mouseOff}`);
    process.stdin.setRawMode(false);
    const { status } = spawnSync(process.execPath, [...APART, path.join(CODE, "loopar.ts"), "console", l.path], { stdio: ["inherit", "inherit", errors], env: { ...process.env, LOOPAR_BACK: "Loopars" } });
    fs.closeSync(errors);
    const said = stripAnsi(fs.readFileSync(file, "utf8")).trim();
    fs.rmSync(file, { force: true });
    process.stdin.setRawMode(true);
    away = false;
    v.message = null;
    enterScreen(); again(); askNews(); void see();
    // Its terminal is code of it too: what it lacks stops both.
    if (status && said) work(l.path, "Repair", (face) => { face.tell({ kind: "text", as: "error", text: `Its terminal didn't open:\n${said.split("\n").slice(-12).join("\n")}` }); return repair(l.path, l.name, face); });
  }

  function install(given: string) {
    if (!given) return;
    const at = path.resolve(full(given)), name = path.basename(at);
    coming.set(at, { path: at, name, state: "off", version: "", production: false, port: 0, fronts: [], bun: null, boot: false, server: null, url: null, busy: WORKING, asks: false, news: false, words: "" });
    v.all.push(coming.get(at)!);
    v.at = v.all.length - 1;
    work(at, "Install", (face) => jobs.install(at, face));
  }

  const DO: Record<string, (l: One) => unknown> = {
    console: enter,
    power: (l) => {
      const stop = ["on", "starting", "falling"].includes(l.state);
      if (stop && l.production) return ask(`Stop ${l.name}?`, `It is in production: its sites stop answering.`, () => void turn(l, "stop"));
      return turn(l, stop ? "stop" : "start");
    },
    restart: (l) => turn(l, "restart"),
    repair: (l) => work(l.path, "Repair", (face) => repair(l.path, l.name, face)),
    halt: () => (v.talk as Doing | null)?.stop?.(),
    log: () => look("log", true),
    into: () => look(v.tab, true),
    open: async (l) => { if (!l.url) return say("It has no site yet.", true); say(await openUrl(l.url) ? `Opening ${l.url}` : `There is no browser here. Its address is ${l.url}`); },
    studio: (l) => work(l.path, "Studio", (face) => jobs.studio(l.path, face)),
    update: (l) => work(l.path, "Update", (face) => jobs.update(l.path, face)),
    boot: (l) => ask("With the machine", l.boot ? `${l.name} starts with the machine. Not any more?` : `Have ${l.name} start with the machine, and come back if it falls?${l.state === "on" ? " Its sites are down for a few seconds." : ""}`, () => work(l.path, "Boot", (face) => jobs.boot(l.path, l.name, !l.boot, face))),
    forget: (l) => ask(`Take ${l.name} off this list?`, `Nothing of it is deleted or stopped, and it comes back when it starts.`, () => { forgetInstance(l.path); void see(); }),
  };
  const ALWAYS: Record<string, () => unknown> = {
    install: () => type("New Loopar", "Folder for the new one:", newFolder(), install),
    add: () => type("Add a Loopar", "One that is on this machine already. Its folder:", "~/", (dir) => {
      const root = rootOf(full(dir));
      if (!root) return say(`There is no Loopar in ${dir}`, true);
      noteInstance(root); first = root; v.all = []; v.at = 0; void see(); say(`${short(root)} is in the list`);
    }),
    all: () => { const them = v.all.filter((l) => ["off", "cut", "fallen"].includes(l.state)); return them.length ? ask("Start all", `Start ${them.map((l) => l.name).join(", ")}?`, async () => { for (const l of them) await turn(l, "start"); }) : say("All of them are on."); },
    none: () => { const them = v.all.filter((l) => ["on", "starting", "falling"].includes(l.state)); return them.length ? ask("Stop all", `Stop ${them.map((l) => l.name + (l.production ? " (in production)" : "")).join(", ")}? Their sites stop answering.`, () => { for (const l of them) void turn(l, "stop"); }) : say("None of them is on."); },
    keys: () => { v.keys = !v.keys; draw(); },
    back: () => look(v.tab, false),
    yes: () => { const a = v.ask, i = v.input; v.ask = v.input = null; draw(); a?.yes(); i?.done(i.value.trim()); },
    no: () => { v.ask = v.input = null; draw(); },
    quit: () => {
      const under = v.all.filter((l) => talks.get(l.path)?.over === false && !talks.get(l.path)!.question && talks.get(l.path)!.title !== "Repair");
      return under.length ? ask("Quit?", `${under.map((l) => `${l.name}: its ${talks.get(l.path)!.title.toLowerCase()} is under way`).join(", ")}. It goes on by itself, but you won't see how it ends.`, () => leave(0)) : leave(0);
    },
  };
  function act(action: string): unknown {
    if (action.startsWith("one-")) return choose(Number(action.slice(4)));
    if (action.startsWith("answer-")) { const t = v.talk; v.inside = true; if (t) { t.input = ""; return answer(Number(action.slice(7))); } return; }
    if (ALWAYS[action]) return ALWAYS[action]();
    const l = one();
    if (!l || !DO[action]) return;
    if (coming.has(l.path) && !["repair", "halt", "log", "into"].includes(action)) return say(`${l.name} is still being installed.`);
    if (coming.has(l.path) && action === "repair") return look("repair", true);
    if (l.state === "gone" && action !== "forget") return say("Its folder isn't there any more. With - it goes off the list.", true);
    return DO[action](l);
  }

  // ─── the keys
  const BY: Record<string, string> = { "\r": "console", s: "power", r: "restart", a: "repair", l: "log", o: "open", e: "studio", u: "update", b: "boot", n: "install", i: "install", "+": "add", "-": "forget", S: "all", X: "none", "?": "keys", q: "quit" };
  function key(ch: string | null, seq: string): unknown {
    if (ch === "\x03") return leave(0);
    if (v.keys) return ch === "\r" || ch === "?" || ch === "q" || ch === " " || seq === "\x1b" ? act("keys") : undefined;
    if (v.input) {
      if (seq === "\x1b") return act("no");
      if (ch === "\r") return act("yes");
      if (ch === "\x7f" || ch === "\b") v.input.value = [...v.input.value].slice(0, -1).join("");
      else if (ch && ch >= " ") v.input.value += ch;
      return draw();
    }
    // Enter isn't a yes: it is what goes into the one that is chosen, and it could be on its way.
    if (v.ask) return ch === "y" || ch === "Y" ? act("yes") : ch === "n" || ch === "N" || seq === "\x1b" ? act("no") : undefined;
    v.message = null;
    const arrow = { "\x1b[A": -1, "\x1b[B": 1 }[seq], page = Math.max(5, (process.stdout.rows || 24) - 10);
    if (v.inside && v.tab === "repair") return keyIn(ch, seq, page);
    if (v.inside) {
      if (seq === "\x1b" || seq === "\x1b[D") return act("back");
      if (arrow) return move(-arrow);
      if (seq === "\x1b[5~") return move(page);
      if (seq === "\x1b[6~" || seq === " ") return move(-page);
      if (seq === "\x1b[H") return move(Infinity);
      if (seq === "\x1b[F") return move(-Infinity);
    } else if (arrow) return choose(v.at + arrow);
    if (seq === "\x1b[C" || seq === "\t") return act("into");
    const action = BY[ch ?? ""];
    return action ? act(action) : draw();
  }
  /** With a repair in front: what is written goes in its box, if it has one. */
  function keyIn(ch: string | null, seq: string, page: number): unknown {
    const t = v.talk as Doing | null, q = t?.question;
    if (seq === "\x1b" || (seq === "\x1b[D" && !q)) return act("back");
    // Without a box, the arrows are for what can be chosen.
    const list = !!q && !q.write && q.options.length > 1 && (seq === "\x1b[A" || seq === "\x1b[B");
    const up = list ? 0 : { "\x1b[A": 1, "\x1b[B": -1, "\x1b[5~": page, "\x1b[6~": -page, "\x1b[H": 1e6, "\x1b[F": -1e6 }[seq];
    if (up) return move2(up);
    if (!t) return;
    if (!q) return ch === "x" ? t.stop?.() : t.over && ch && BY[ch] ? act(BY[ch]) : ch === "l" ? act("log") : undefined;
    if (ch === "\r") return answer(t.at);
    const turn = { "\t": 1, "\x1b[C": 1, "\x1b[B": 1, "\x1b[Z": -1, "\x1b[D": -1, "\x1b[A": -1 }[seq];
    if (turn && !t.input) { t.at = (t.at + turn + q.options.length) % q.options.length; return draw(); }
    if (q.write) {
      if (ch === "\x7f" || ch === "\b") t.input = [...t.input].slice(0, -1).join("");
      else if (ch && ch >= " ") t.input += ch;
      return draw();
    }
    const i = q.options.findIndex((o) => o.key === ch?.toLowerCase());
    if (i >= 0) return answer(i);
  }
  function mouse(seq: string): unknown {
    const m = /^\x1b\[<(\d+);(\d+);(\d+)([Mm])$/.exec(seq);
    if (!m) return;
    const [b, x, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (b === 64 || b === 65) return v.keys || v.ask || v.input ? undefined : v.tab === "repair" ? move2(b === 64 ? 3 : -3) : move(b === 64 ? 3 : -3);
    if (b & 3) return;
    const there = regions.find((r) => y >= r.y1 && y <= r.y2 && x >= r.x1 && x <= r.x2)?.action ?? "", was = v.pressed;
    // It is done when it is let go over the same: one that slips off does nothing.
    v.pressed = m[4] === "M" ? there : "";
    if (m[4] === "m" && there && there === was) { v.message = null; act(there); }
    if (v.keys && m[4] === "m" && !there) act("keys");
    draw();
  }
  const onData = createDecoder((e) => {
    if (e.type === "mouse") return void mouse(e.seq);
    if (e.type === "key") return void key(e.ch, e.seq);
    const text = e.text.replace(/[\x00-\x1f\x7f]+/g, " ").trim(), t = v.inside ? v.talk : null;
    if (v.input) v.input.value += text; else if (t?.question?.write) t.input += text;
    draw();
  });

  // ─── from here on
  enterScreen();
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on("data", onData);
  process.stdout.on("resize", again);
  // However it ends, the terminal comes back usable.
  const restore = () => { if (!away) exitScreen(); try { process.stdin.setRawMode(false); } catch { /* it is gone */ } };
  process.on("exit", restore);
  process.on("SIGINT", () => {});
  for (const s of ["SIGTERM", "SIGHUP"] as const) process.on(s, () => process.exit(0));

  await see();
  askNews();
  const clock = setInterval(() => { if (v.talk && !v.talk.over && !v.talk.question) draw(); }, 500);
  const timer = setInterval(() => { if (!away) void see(); }, 1500), code = await new Promise<number>((done) => { leave = done; });
  clearInterval(timer);
  clearInterval(clock);
  process.exit(code);
}
