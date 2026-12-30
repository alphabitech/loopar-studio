/**
 * The screen of the Loopars, drawn as the own terminal of each: blocks at the
 * left (there its sections, here the Loopars), and at the right the head of
 * the one that is chosen, with what can be done, over what it says or its
 * repair. Only draws what it is given (../src/screen.ts), and says where each
 * thing can be pressed.
 */
import type { Item, Question } from "../src/face.ts";
import type { Line } from "../src/loopar.ts";
import { short } from "../src/home.ts";
import { broken, type Seen } from "../src/look.ts";
import { buttonRow, cells, field, head, isTall, key, over, pill, type Button, type Color, type Region } from "./buttons.ts";
import { cut, fmtBytes, fmtDur, padCells, paintLog, wrap } from "./draw.ts";
import type { Assistant } from "../src/assistant.ts";
import { formBox, type Form } from "./form.ts";
import type { Clash, Front, Machine, Part } from "../src/machine.ts";
import { talkLines } from "./talk.ts";
import { A, clipLine, displayWidth, onlyColors, PRIMARY_BG, stripAnsi } from "./term.ts";

export type { Region };
export interface One extends Seen { url: string | null; busy: string; /** A repair of it waits for an answer. */ asks: boolean; news: boolean; words: string }

/** A repair, as it is told. */
export interface Talk {
  /** What is being done. */
  title: string;
  items: Item[];
  question: Question | null;
  /** The option that is chosen, and what is being written. */
  at: number;
  input: string;
  /** Its work can be stopped. */
  stops: boolean;
  over: boolean;
  /** Lines from the end; null: where what was told last begins. */
  up: number | null;
  /** The first thing of what was told last. */
  from: number;
}

/** What all of them share. */
export interface Shared { is: Machine | null; disk: Part | null; fronts: Front[]; clashes: Clash[]; /** The model of the assistant; null: Loopar Studio, that brings it, isn't here. */ ai?: Assistant | null }

export interface View {
  all: One[];
  shared: Shared;
  /** The one that is chosen; -1: the machine. */
  at: number;
  tab: "log" | "repair";
  /** Where the keys go: choosing a Loopar, or what is at the right. */
  inside: boolean;
  talk: Talk | null;
  log: Line[];
  /** Lines from the end, looking back in the log. */
  up: number;
  ask: { text: string; title: string } | null;
  input: { label: string; title: string; value: string } | null;
  form: Form | null;
  keys: boolean;
  message: { text: string; bad: boolean } | null;
  pressed: string;
}

/** Of one with something under way that isn't starting or stopping it. */
export const WORKING = "working";

export const KEYS: [string, string][] = [
  ["↑ ↓", "choose a Loopar, or the machine"], ["Enter", "go into its terminal"], ["→ ←", "to the panel, and back"],
  ["s", "start it, or stop it"], ["r", "restart it"], ["a", "repair, with the assistant"], ["l", "its log"], ["o", "open its site"],
  ["e", "its apps, in Loopar Studio"], ["u", "bring it up to date"], ["b", "have it start with the machine, or not"], ["m", "the model of the assistant"],
  ["n", "a new one"], ["+", "add one that is here"], ["-", "take it off the list"], ["S  X", "start all, stop all"], ["q", "quit: what runs goes on"],
];

/** Its state in a chip, as the sections of its own terminal have them. */
function badge(l: One): [text: string, sgr: string] {
  if (l.asks) return ["ASKS", "47;30"];
  if (l.busy) return ["◐", "43;30"];
  return ({ on: ["UP", "42;30"], starting: ["BOOT", "43;30"], stopping: ["STOP", "43;30"], falling: ["DOWN", "41;97"], fallen: ["DOWN", "41;97"], off: ["OFF", "100;97"], cut: ["CUT", "43;30"], gone: ["GONE", "43;30"] } as const)[l.state] as [string, string];
}

/** The column of the Loopars: what is above and below stays, and they are blocks while they fit. */
function railOf(v: View, w: number, height: number, regions: Region[]): string[] {
  const rows: string[] = Array.from({ length: height }, () => ""), tall = isTall(height), n = tall ? 3 : 1;
  const block = (y: number, high: number, sgr: string, label: string, action: string, chip = "") => {
    const back = `\x1b[${v.pressed === action ? `7;${sgr}` : sgr}m`, blank = " ".repeat(w), chipW = cells(chip);
    for (let i = 0; i < high && y + i < height; i++) {
      const mid = high === 1 ? `${padCells(` ${label}`, w - chipW)}${chip}` : i === 1 ? padCells(` ${label}`, w) : i === 0 && chip ? `${" ".repeat(w - chipW)}${chip}` : blank;
      rows[y + i] = ` ${back}${mid.replaceAll(A.reset, `${A.reset}${back}`)}${A.reset}`;
    }
    regions.push({ x1: 1, x2: w + 1, y1: y + 1, y2: y + high, action });
  };
  const foot = height - n - 1 - (tall ? 1 : 0), whole = foot - n - 2, blocks = tall && v.all.length * 4 + 3 <= whole, each = blocks ? 4 : 1, room = whole - each, fit = Math.max(1, Math.floor((room + (blocks ? 1 : 0)) / each));
  const item = (y: number, on: boolean, name: string, action: string, chip: string) => block(y, blocks ? 3 : 1, on ? `${PRIMARY_BG};97` : "48;5;236;37", on ? `${A.bold}${name}\x1b[22m` : name, action, chip);
  item(0, v.at < 0, "MACHINE", "one--1", worry(v.shared) ? `\x1b[43;30m ⚠ ${A.reset}` : "");
  const from = Math.max(0, Math.min(v.at - Math.floor(fit / 2), v.all.length - fit));
  v.all.slice(from, from + fit).forEach((l, k) => {
    const i = from + k, on = i === v.at, [text, sgr] = badge(l), chip = `${l.news && (blocks || w >= 16) ? `\x1b[45;97m ↑ ${A.reset}` : ""}\x1b[${sgr}m ${text} ${A.reset}`;
    const name = cut(l.name.toUpperCase(), blocks ? w - 2 : Math.max(3, w - 2 - cells(chip)));
    item((k + 1) * each, on, name, `one-${i}`, chip);
  });
  block(foot - n - (tall ? 1 : 0), n, "44;97", key("+ ", "N", "ew"), "install");
  rows[foot] = ` ${A.bold}?${A.reset}${A.dim} all keys${A.reset}`;
  regions.push({ x1: 1, x2: w + 1, y1: foot + 1, y2: foot + 1, action: "keys" });
  const quit = key("", "Q", "uit"), lead = " ".repeat(Math.max(0, Math.floor((w - 6) / 2)));
  block(foot + 1, n, "100;97", lead + quit, "quit");
  return rows;
}

const dollars = (n: number) => (n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);
const share = (p: Part) => (p.total ? (p.used / p.total) * 100 : 0);
/** What has to be known of the machine, in a few words. */
const worry = (s: Shared) => (s.clashes.some((c) => c.now) ? "two of them are in the same port" : s.disk && share(s.disk) >= 90 ? `its disk is at ${Math.round(share(s.disk))}%` : "");

/** What the machine has, how much of it each one takes, and who is in the ports where only one fits. */
function sharedRows(v: View, width: number, room: number, y: number, x: number, regions: Region[]): string[] {
  const { is, disk, fronts, clashes } = v.shared, out: string[] = [], bw = Math.max(6, Math.min(20, width - 40)), title = (t: string) => `${A.bold}${A.gray}${t}${A.reset}`;
  const bar = (pct: number) => { const n = Math.round((Math.max(0, Math.min(100, pct)) / 100) * bw); return `${pct >= 90 ? A.red : pct >= 70 ? A.yellow : A.green}${"█".repeat(n)}${A.gray}${"░".repeat(bw - n)}${A.reset} ${`${Math.round(pct)}%`.padStart(4)}`; };
  const row = (k: string, pct: number | null, more: string) => out.push(`${A.dim}${k.padEnd(8)}${A.reset}${pct == null ? `${A.dim}reading…${A.reset}` : `${bar(pct)}  ${A.dim}${more}${A.reset}`}`);
  const of = (p: Part) => `${fmtBytes(p.used)} of ${fmtBytes(p.total)}`;
  row("cpu", is?.cpu ?? null, is ? `${is.cpus} CPU${is.cpus === 1 ? "" : "s"} · load ${is.load.toFixed(1)}` : "");
  if (is) row("memory", share(is.mem), of(is.mem));
  if (is?.swap) row("swap", share(is.swap), of(is.swap));
  if (disk) row("disk", share(disk), `${of(disk)} · ${fmtBytes(disk.total - disk.used)} free`);
  const { ai } = v.shared, at = y + out.length;
  if (ai?.ready) row("model", ai.monthly ? (ai.spent / ai.monthly) * 100 : 0, `${ai.ready} · ${dollars(ai.spent)} of ${dollars(ai.monthly)} this month`);
  else if (ai !== undefined) out.push(`${A.dim}${"model".padEnd(8)}${A.reset}${A.yellow}none yet${A.reset}${A.dim}: the assistant that repairs works with one of yours${A.reset}`);
  if (ai !== undefined) regions.push({ x1: x, x2: x + width - 1, y1: at, y2: at, action: "model" });

  const ports = [title("PORTS")];
  for (const f of fronts) {
    const who = [...f.loopars.map((n) => `${f.loopars.length > 1 ? A.yellow : A.green}${n}${A.reset}`), ...f.others.map((n) => `${A.yellow}${n}${A.reset}`), ...(f.hidden ? [`${A.yellow}another program, of another user${A.reset}`] : [])];
    ports.push(`${`:${f.port}`.padEnd(8)}${who.join(", ") || `${A.dim}no one${A.reset}`}`);
  }
  for (const c of clashes) wrap(`${c.now ? "⚠ " : "· "}${c.text}`, width).forEach((l) => ports.push(`${c.now ? A.yellow : A.dim}${l}${A.reset}`));

  // Each one, in the order of the column; what doesn't fit, from the right.
  const longest = Math.max(6, ...v.all.map((l) => l.name.length)), cols = [{ w: 6, of: "CPU" }, { w: 8, of: "MEMORY" }, { w: 6, of: "PORT" }, { w: 9, of: "" }], fits: typeof cols = [];
  let left = width - Math.min(longest, 24);
  for (const c of cols) if (left >= c.w + 2) { fits.push(c); left -= c.w + 2; } else break;
  const name = Math.min(24, longest), most = Math.max(1, ...v.all.map((l) => l.server?.rss ?? 0)), all = { cpu: 0, rss: 0, on: 0 };
  const line = (cells: string[]) => fits.map((c, i) => `  ${i < 3 ? " ".repeat(Math.max(0, c.w - displayWidth(stripAnsi(cells[i] ?? "")))) + (cells[i] ?? "") : cells[i] ?? ""}`).join("");
  const table = [`${title("LOOPAR".padEnd(name))}${A.bold}${A.gray}${line(cols.map((c) => c.of))}${A.reset}`], lines: { row: string; at: number }[] = [];
  v.all.forEach((l, at) => {
    const on = l.state === "on" || l.state === "starting", s = l.server;
    if (on) { all.on++; all.cpu += s?.cpu ?? 0; all.rss += s?.rss ?? 0; }
    const twin = v.all.some((o) => o !== l && o.port === l.port && l.port), fill = Math.round(((s?.rss ?? 0) / most) * 8);
    const row = line([on && s?.cpu != null ? `${s.cpu.toFixed(1)}%` : "—", on && s?.rss ? fmtBytes(s.rss) : "—", l.port ? `${twin ? A.yellow : ""}:${l.port}${twin ? A.reset : ""}` : "", on ? `${A.magenta}${"▇".repeat(Math.max(1, fill))}${A.reset}` : broken(l.state) ? `${A.red}down${A.reset}` : `${A.dim}${l.state === "gone" ? "gone" : l.version ? "off" : "new"}${A.reset}`]);
    lines.push({ at, row: `${on ? A.bold : A.dim}${padCells(cut(l.name, name), name)}${A.reset}${on ? row : `${A.dim}${row}${A.reset}`}` });
  });
  const free = room - out.length - 1 - table.length - (all.on > 1 ? 1 : 0) - 1 - ports.length, shown = free >= lines.length ? lines : [...lines].sort((a, b) => Number(!!v.all[b.at]!.server?.pid) - Number(!!v.all[a.at]!.server?.pid) || a.at - b.at).slice(0, Math.max(1, free - 1));
  // Where not all fits, what goes wrong is what has to be seen.
  const tight = free < 2;
  if (tight) out.push("", ...ports);
  if (v.all.length) {
    out.push("", ...table);
    for (const l of shown) { regions.push({ x1: x, x2: x + width - 1, y1: y + out.length, y2: y + out.length, action: `one-${l.at}` }); out.push(l.row); }
    if (shown.length < lines.length) out.push(`${A.dim}and ${lines.length - shown.length} more${A.reset}`);
    if (all.on > 1) out.push(`${A.dim}${"all".padEnd(name)}${line([`${all.cpu.toFixed(1)}%`, fmtBytes(all.rss)])}${A.reset}`);
  }
  return tight ? out : [...out, "", ...ports];
}

/** What it asks, and where it is answered. */
function questionRows(t: Talk, inside: boolean, { x, y, width, pressed, regions }: { x: number; y: number; width: number; pressed: string; regions: Region[] }): string[] {
  const q = t.question!, rows = q.text ? wrap(q.text, width).map((l) => `${A.bold}${l}${A.reset}`) : [];
  const buttons = q.options.map((o, i): Button => ({ label: o.label, action: `answer-${i}`, color: i === t.at && !t.input && inside ? (o.key === "y" ? "green" : "primary") : "dark" }));
  if (buttonRow(buttons, { x, y, tall: false, max: width }).width <= width) rows.push(...buttonRow(buttons, { x, y: y + rows.length, tall: false, max: width, pressed, regions }).rows);
  else for (const b of buttons) rows.push(...buttonRow([{ ...b, label: cut(b.label, width) }], { x, y: y + rows.length, tall: false, max: width, pressed, regions }).rows);
  if (q.write) { if (rows.length) rows.push(""); rows.push(field(t.input, width, q.write, q.secret)); }
  return rows;
}

/** `up`: how far back it is seen, once it is known how much there is. */
export function frame(v: View, width: number, height: number): { rows: string[]; regions: Region[]; up: number; /** Where the panel at the side begins; 0: there is none. */ side: number } {
  const regions: Region[] = [], one = v.all[v.at], tall = isTall(height);
  // In a row, the name has its state beside it.
  const longest = Math.max(7, ...v.all.map((l) => l.name.length)), rowed = !tall || v.all.length * 4 + 3 > height - 10;
  const w = Math.max(11, Math.min(rowed ? 24 : 20, Math.floor(width / 4), longest + (rowed ? 9 : 3))), x = w + 5, pw = width - w - 4;
  const rail = railOf(v, w, height, regions), panel: string[] = [], put = (...lines: string[]) => { for (const l of lines) panel.push(clipLine(l, pw)); };
  const hr = (text = "") => `${A.gray}${text ? `── ${text} ` : ""}${"─".repeat(Math.max(0, pw - (text ? displayWidth(text) + 4 : 0)))}${A.reset}`;
  const at = () => panel.length + 1, area = { x, width: pw, pressed: v.pressed, regions };
  let up = v.up, hint = "", side = 0;

  if (v.at < 0) {
    const { is } = v.shared, on = v.all.filter((l) => l.state === "on").length, bad = worry(v.shared), off = v.all.some((l) => ["off", "cut", "fallen"].includes(l.state));
    put(...head([`${A.bold}MACHINE${A.reset}  ${pill(` ${on} of ${v.all.length} on `, on ? "green" : "gray")}`, is ? `${A.dim}${cut(is.name, 24)} · ${is.what} · up ${fmtDur(is.uptime)}${A.reset}` : "", bad ? `${A.yellow}⚠ ${bad}${A.reset}` : `${A.dim}What all of them share${A.reset}`], [
      { label: key("▶ ", "S", "tart all"), color: "green", action: "all", off: !off }, { label: `■ Stop all ${key("", "X")}`, color: "yellow", action: "none", off: !on }, { label: key("✦ ", "M", "odel"), color: "primary", action: "model" },
    ], { ...area, y: at(), tall }), hr(), "");
    put(...sharedRows(v, pw, height - panel.length - 2, at(), x, regions));
    panel.length = Math.min(panel.length, Math.max(0, height - 2));
    for (let i = regions.length; i--;) if (regions[i]!.x1 >= x && regions[i]!.y2 > panel.length) regions.splice(i, 1);
    up = 0;
    hint = "↑↓ choose · S start all · X stop all · n new · + add · q quit";
  } else if (!one) {
    put(`${A.bold}Loopar${A.reset}`, `${A.dim}There is no one on this machine yet.${A.reset}`, "", hr(), "");
    put(...head(["", "", ""], [{ label: key("+ ", "N", "ew Loopar"), color: "blue", action: "install" }, { label: `+ Add one that is here`, color: "dark", action: "add" }], { ...area, y: at(), tall }));
    hint = "n new · + add · q quit";
  } else {
    // ─── what it is, and what can be done with it
    const s = one.server, ago = (t?: number | null) => (t ? fmtDur(Date.now() - t) : ""), on = one.state === "on", runs = on || one.state === "starting", bad = broken(one.state);
    const [text, color] = (one.busy && (one.busy !== WORKING || !one.version) ? [`◐ ${one.busy}`, "yellow"] : { on: ["● online", "green"], starting: ["◐ starting", "yellow"], stopping: ["◐ stopping", "yellow"], falling: ["✖ falling", "red"], fallen: ["✖ fallen", "red"], off: ["■ stopped", "gray"], cut: ["■ stopped with the machine", "yellow"], gone: ["its folder is gone", "yellow"] }[one.state]) as [string, Color];
    const n = s?.crashes ?? 0, alert = bad ? `${A.red}${one.state === "fallen" ? `⚠ fell ${ago(s?.lastCrash?.at)} ago, ${n} times, and it isn't tried any more` : `⚠ it falls when it starts, ${n} time${n === 1 ? "" : "s"} so far`}${A.reset}`
      : one.news ? `${A.magenta}↑ there is an update for it${A.reset}` : one.state === "cut" && !one.boot ? `${A.yellow}⚠ it doesn't start with the machine${A.reset}` : "";
    const left = [`${A.bold}${one.name.toUpperCase()}${A.reset}  ${pill(` ${text} `, color)}${one.port ? ` ${A.bold}:${one.port}${A.reset}` : ""}`,
      one.state === "gone" || !one.version ? `${A.dim}${short(one.path)}${A.reset}` : `${one.production ? `${A.green}● production` : `${A.magenta}● development`}${A.reset}${A.dim} · ${one.version} · Bun ${one.bun ?? "?"}${on ? ` · ${fmtBytes(s?.rss)} · up ${ago(s?.startedAt)}` : ""}${A.reset}`,
      alert || (!one.version && one.state !== "gone" ? `${A.dim}It is being installed${A.reset}` : "") || `${A.dim}${short(one.path)}${one.boot ? " · starts with the machine" : ""}${A.reset}`];
    put(...head(left, !one.version && one.state !== "gone" ? [] : one.state === "gone" ? [{ label: "− Take it off", color: "yellow", action: "forget" }] : [
      { label: "⏎ Enter", color: "blue", action: "console" },
      runs || one.state === "falling" ? { label: key("■ ", "S", "top"), color: "yellow", action: "power" } : { label: key("▶ ", "S", "tart"), color: "green", action: "power" },
      { label: key("↻ ", "R", "estart"), color: "primary", action: "restart", off: !runs && !bad },
    ], { ...area, y: at(), tall }), hr());

    // ─── its log, or its repair
    if (one.state !== "gone") {
      const tabs = buttonRow([{ label: key("", "L", "og"), color: v.tab === "log" ? "primary" : "dark", action: "log" }, { label: `${v.talk && v.talk.title !== "Repair" ? v.talk.title : key("Rep", "a", "ir")}${one.asks ? " ◆" : bad ? " ✖" : ""}`, color: v.tab === "repair" ? "primary" : bad ? "red" : "dark", action: "repair" }], { x, y: at(), tall: false, pressed: v.pressed, regions });
      put(...head([tabs.rows[0]!], [
        { label: key("↗ ", "O", "pen"), color: "white", action: "open", off: !on }, { label: key("✎ Studio ", "e"), color: "dark", action: "studio" },
        { label: key("↑ ", "U", "pdate"), color: one.news ? "magenta" : "dark", action: "update" }, { label: `${key("", "B", "oot")} ${one.boot ? "on" : "off"}`, color: "dark", action: "boot" },
      ], { ...area, y: at(), tall: false }));
    }
    const t = v.tab === "repair" ? v.talk : null, top = panel.length, high = Math.max(0, height - 2 - top);
    const logRows = (w: number, room: number) => {
      const end = Math.max(0, v.log.length - v.up), lines = v.log.slice(Math.max(0, end - room), end);
      if (!lines.length && one.state !== "gone") return [`${A.dim}It hasn't said anything yet.${A.reset}`];
      return lines.map((l) => { const said = onlyColors(l.text), c = paintLog(stripAnsi(said)); return clipLine(`${A.dim}${l.at.slice(11, 19).padEnd(8)}${A.reset} ${c}${c ? stripAnsi(said) : said}${A.reset}`, w); });
    };
    /** What is told, and under it what it asks: a column of its own, `room` tall. */
    const talkRows = (t: Talk, w: number, room: number, x: number, y: number) => {
      const asked = t.question ? questionRows(t, v.inside, { x, width: w, pressed: v.pressed, y: 1, regions: [] }).length + 1 : 0, seen = Math.max(1, room - asked);
      const { lines, at: starts } = talkLines(t.items, w), most = Math.max(0, lines.length - seen);
      // Longer than what fits: from its beginning, since it is read downwards.
      up = Math.min(most, t.up ?? Math.max(0, lines.length - (starts[t.from] ?? lines.length) - seen));
      const out = lines.slice(Math.max(0, lines.length - up - seen), lines.length - up);
      while (out.length < room - asked) out.push("");
      // In a short terminal, what doesn't fit isn't there to be pressed either.
      out.length = Math.max(0, room - asked);
      if (t.question) out.push("", ...questionRows(t, v.inside, { x, width: w, pressed: v.pressed, y: y + out.length + 1, regions }));
      return out;
    };
    if (t && one.version && pw >= 90) {
      // With room, beside its log: what happens is seen while it is put right.
      const sw = Math.max(46, Math.round(pw * 0.55)), lw = pw - sw - 3, sx = x + lw + 3, { ai } = v.shared;
      side = sx;
      const what = t.question ? pill(" it asks you ", "white") : t.over ? pill(" done ", "gray") : pill(" ◐ working ", "yellow");
      const bar = head([`${A.bold}${(t.title === "Repair" ? "Assistant" : t.title).toUpperCase()}${A.reset}  ${what}`], [{ label: key("✕ Hide ", "l"), color: "dark", action: "log" }], { x: sx, y: top + 2, width: sw, tall: false, pressed: v.pressed, regions });
      const right = ["", ...bar, t.title === "Repair" && ai?.ready ? `${A.dim}${ai.ready} · ${dollars(ai.spent)} of ${dollars(ai.monthly)} this month${A.reset}` : "", ""];
      right.push(...talkRows(t, sw, high - right.length, sx, top + 1 + right.length));
      const left = ["", ...logRows(lw, high - 1)], line = v.inside ? A.primary : A.gray;
      for (let i = 0; i < high; i++) put(`${padCells(clipLine(left[i] ?? "", lw), lw)} ${line}│${A.reset} ${clipLine(right[i] ?? "", sw)}`);
    } else {
      put("");
      put(...(t ? talkRows(t, pw, high - 1, x, top + 2) : v.tab === "log" ? logRows(pw, high - 1) : []));
    }
    panel.length = Math.min(panel.length, Math.max(0, height - 2));
    for (let i = regions.length; i--;) if (regions[i]!.x1 >= x && regions[i]!.y2 > height - 2) regions.splice(i, 1);

    const q = t?.question;
    hint = !v.inside ? `↑↓ choose · ⏎ enter · ${runs || one.state === "falling" ? "s stop · r restart" : "s start"} · ${q ? "→ answer it" : bad ? "a repair" : "→ panel"} · l log · e Studio · n new`
      : q ? `${t.input ? "⏎ send" : `⏎ ${q.options[t.at]?.label ?? ""}`}${q.options.length > 1 && !t.input ? " · Tab the next" : ""} · ${q.write ? "PgUp PgDn scroll" : "↑↓ change"} · Esc back, it waits`
      : t ? `↑↓ scroll · ${t.stops ? "x stop · " : ""}${t.over ? (t.title === "Repair" ? "a look again · " : "a repair · ") : ""}Esc back${t.over ? "" : ", it goes on"}` : "↑↓ PgUp PgDn scroll · End the last · Esc back";
  }
  while (panel.length < height - 2) put("");
  put(hr(up ? `${up} line${up > 1 ? "s" : ""} below` : ""));
  put(v.message ? `${v.message.bad ? `${A.red}✗` : `${A.green}✓`} ${cut(v.message.text.replace(/\s*\n\s*/g, "  "), pw - 2)}${A.reset}` : `${A.dim}${cut(hint, pw)}${A.reset}`);

  const line = v.inside ? A.primary : A.gray;
  const rows = Array.from({ length: height }, (_, i) => clipLine(`${padCells(rail[i] ?? "", w + 2)}${line}│${A.reset} ${panel[i] ?? ""}`, width));
  if (v.keys) over(rows, { title: "Keys", border: A.primary, keys: KEYS, buttons: [], hint: "Esc / Enter / ? close" }, width, height, v.pressed, regions);
  else if (v.ask) over(rows, { title: v.ask.title, border: A.yellow, body: v.ask.text, buttons: [{ label: key("✓ ", "Y", "es"), color: "green", action: "yes" }, { label: key("✗ ", "N", "o"), color: "red", action: "no" }], hint: "Y yes · N / Esc no" }, width, height, v.pressed, regions);
  else if (v.form) over(rows, formBox(v.form, width, height), width, height, v.pressed, regions);
  else if (v.input) over(rows, { title: v.input.title, border: A.primary, body: v.input.label, input: v.input.value, buttons: [{ label: "✓ Go on", color: "green", action: "yes" }, { label: "Cancel", color: "gray", action: "no" }], hint: "Enter go on · Esc cancel" }, width, height, v.pressed, regions);
  return { rows, regions, up, side };
}
