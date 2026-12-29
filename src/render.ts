/**
 * Studio's screen — see work.ts.
 *
 *   the Loopars, and      │ loopar · up · development     [Model] [History]
 *   the apps of the one   │ model · $ of the month ■■■□□□
 *   chosen, with their    │ ─────────────────────────────────────────
 *   state                 │ what it has, how the work goes, what it found
 *                         │ or proposes, or what is about to be pushed
 *                         │ [✓ Approve] [✎ Say what to change] [✕ Leave it]
 *                         │ › what you need, or a command
 */
import fs from "node:fs";
import { A, clipLine, displayWidth, onlyColors, stripAnsi } from "./ui/term.ts";
import { state } from "./ui/state.ts";
import { barRows, buttonRows, clock, commonModal, cut, cut2, drawModal, fmtBytes, fmtCpu, fmtDur, headRows, hr, padCells, paintLog, since, wrapText, U, UO } from "./ui/draw.ts";
import { allCommands, studioState, COMMANDS, failing, proposed, selectedApp, versionNext, working, type StudioState, type PushState } from "./work.ts";
import { clashes, core, here, isUp, loopars, LOOPAR_COMMANDS, logState, type Here } from "./loopars.ts";
import { MAX_ATTEMPTS } from "./engine/flow.ts";
import { FRAMEWORK } from "./engine/files.ts";
import { money } from "./engine/settings.ts";
import { MACHINE, type FileDiff } from "./engine/files.ts";
import type { Session } from "./engine/session.ts";
import type { AppInfo } from "./engine/git.ts";
import { helpOf } from "./help.ts";

const FRAMES = ["◐", "◓", "◑", "◒"];
const spin = () => FRAMES[Math.floor(Date.now() / 300) % FRAMES.length];
const c = (color: string, text: string) => `${color}${text}${A.reset}`;
const dim = (t: string) => c(A.dim, t);
const width = (s: string) => displayWidth(stripAnsi(s));

/** A line of the body; `click` makes it a target. */
type Line = string | { text: string; click: string };
type Button = { label: string; color: string; action: string; disabled?: boolean };

/** Wrapped text, each line in `color`, after `lead` (its other lines aligned under it). */
const prose = (text: string, w: number, color = "", lead = ""): string[] => {
  const n = width(lead);
  return wrapText(text, Math.max(10, w - n)).map((l, i) => `${i ? " ".repeat(n) : lead}${color}${l}${color ? A.reset : ""}`);
};

/** What an app's row says at its right. */
function appNote(a: AppInfo, fails: Map<string, number>): [string, string] {
  const n = fails.get(a.name);
  if (n) return [`${n} error${n > 1 ? "s" : ""}`, A.red];
  if (!a.git) return ["no git", A.gray];
  if (a.changed) return [`${a.changed} changed`, A.yellow];
  if (a.behind) return [`${a.behind} to pull`, A.cyan];
  if (a.ahead) return [`${a.ahead} to push`, A.yellow];
  return ["clean", A.green];
}

/** How a Loopar is, in a mark and a word. */
function health(l: Here): [mark: string, word: string, color: string] {
  if (l.gone) return ["✖", "not there", A.red];
  if (l.busy) return [spin(), l.busy, A.yellow];
  if (!l.seen) return ["·", "…", A.gray];
  const st = core(l)?.status;
  if (st === "online") return ["●", "up", A.green];
  if (st === "launching") return [spin(), "starting", A.yellow];
  return st === "errored" ? ["✖", "fails", A.red] : ["○", "down", A.gray];
}

function sidebar(p: StudioState, sbW: number, bodyH: number) {
  const rows: { text: (sel: boolean) => string; action: string; sel: boolean }[] = [];
  const fails = failing();
  const live = p.history.find((s) => s.status === "running");
  const row = (name: string, note: string, color: string, lead: string, sel: boolean, bold = false) => {
    const room = sbW - 1 - width(lead) - displayWidth(note) - 1;
    const label = padCells(cut(name, room - 1), room);
    if (sel) return p.focus === "apps" ? `${A.inv} ${stripAnsi(lead)}${A.bold}${label}\x1b[22m${note} ${A.reset}` : `${A.primary}❯${A.reset}${lead}${A.bold}${label}${A.reset}${color}${note}${A.reset}`;
    return ` ${lead}${bold ? A.bold : ""}${label}${A.reset}${color}${note}${A.reset}`;
  };
  loopars().forEach((l, i) => {
    const [mark, word, color] = health(l);
    const note = isUp(l) && l.about ? `:${l.about.port}` : word;
    rows.push({ text: (sel) => row(l.name, note, isUp(l) ? A.dim : color, `${color}${mark}${A.reset} `, sel, true), action: `loopar-${i}`, sel: i === p.at && p.sel === 0 });
    if (i !== p.at) return;
    p.apps.forEach((a, k) => {
      const at = live?.app === a.name;
      const [n, cl] = at ? [spin(), A.yellow] : appNote(a, fails);
      rows.push({ text: (sel) => row(nameOf(a.name), n, cl, "  ", sel), action: `studio-app-${k + 1}`, sel: p.sel === k + 1 });
    });
    if (!p.loaded) rows.push({ text: () => `   ${dim("reading…")}`, action: "", sel: false });
  });
  const at = rows.findIndex((r) => r.sel);
  if (at < p.appsScroll) p.appsScroll = Math.max(0, at);
  if (at >= p.appsScroll + bodyH) p.appsScroll = at - bodyH + 1;
  p.appsScroll = Math.max(0, Math.min(p.appsScroll, rows.length - bodyH));
  const out = rows.slice(p.appsScroll, p.appsScroll + bodyH).map((r, i) => {
    if (r.action) state.buttonRegions.push({ x1: 1, x2: sbW, y1: i + 1, y2: i + 1, y: i + 1, action: r.action });
    return r.text(r.sel);
  });
  if (!rows.length) out.push(` ${dim("no Loopar yet")}`);
  return out;
}

/** Of the framework, so that it isn't taken for an app. */
const nameOf = (app: string) => (app === FRAMEWORK ? "framework" : app);

// ─── what the panel shows ────────────────────────────────────────────────────

const commands = (list: typeof COMMANDS, w: number) => list.map(([name, what, cost]) => `${A.primary}${name.padEnd(11)}${A.reset}${padCells(cut(what, w - 27), w - 26)}${cost === "free" ? A.green : A.yellow}${cost.padStart(14)}${A.reset}`);
const NO_MODEL = "There is no model yet: /push and the free checks of /analyze work without one. /model chooses it.";

function home(p: StudioState, w: number): Line[] {
  const app = selectedApp(p), l = here();
  if (!l) {
    return [`${A.bold}There is no Loopar on this list yet${A.reset}`, "", ...prose("Each Loopar adds itself when its server starts. One that hasn't started since you have Studio is added by its folder.", w, A.dim), "",
      ...commands(LOOPAR_COMMANDS.filter(([c]) => ["/install", "/add"].includes(c)), w)];
  }
  if (!app) return overview(p, l, w);
  return [
    `${A.bold}What do you want to do with ${app === FRAMEWORK ? "the framework" : app}?${A.reset}`,
    ...prose(app === FRAMEWORK ? "What changes here reaches every app of this Loopar. Pick a command, or say it in your own words below." : "Pick a command, or say it in your own words below.", w, A.dim), "",
    ...commands(COMMANDS.filter(([c]) => ["/analyze", "/repair", "/push", "/undo"].includes(c)), w),
    ...(p.model ? [] : ["", ...prose(NO_MODEL, w, A.yellow)]),
    ...attention(p, l, w, app),
  ];
}

/** The commands, as one is being written. */
function matching(p: StudioState, w: number): Line[] {
  const word = p.input.split(" ")[0]!;
  const found = allCommands().filter(([c]) => c.startsWith(word));
  return found.length ? commands(found, w) : [dim(`There is no ${word}`)];
}

function attention(p: StudioState, l: Here, w: number, only = ""): string[] {
  const notes: string[] = [];
  for (const x of proposed()) if (!only || only === x.app) notes.push(`${c(A.green, `? ${x.app || "a new app"}`)}  waits for your answer: ${cut(x.summary, Math.max(10, w - 50))}   ${c(A.primary, "h")}`);
  const down = !isUp(l) && l.seen && !l.busy;
  if (core(l)?.status === "errored") notes.push(`${c(A.red, "✖ Its server doesn't start")}  ${dim("l its log ·")} ${c(A.primary, "/repair <app>")} ${dim("finds why")}`);
  else if (down && only) notes.push(`${c(A.yellow, "▲ Its server is down")}  ${c(A.primary, "/start")}`);
  for (const [name, n] of failing()) if (!only || only === name) notes.push(`${c(A.red, `✖ ${name}`)}  its last check failed: ${n} error${n > 1 ? "s" : ""}   ${c(A.primary, `/repair ${name}`)}`);
  for (const a of p.apps) if ((!only || only === a.name) && a.git && !a.changed && a.ahead) notes.push(`${c(A.yellow, `▲ ${nameOf(a.name)}`)}  ${a.ahead} commit${a.ahead > 1 ? "s" : ""} not pushed   ${c(A.primary, `/push ${a.name}`)}`);
  if (!only) {
    for (const x of clashes(l)) notes.push(c(A.yellow, `▲ ${x}`));
    if (l.error) notes.push(c(A.yellow, `▲ ${l.error.split("\n")[0]}`));
    if (l.repo?.behind) notes.push(`${c(A.cyan, `↓ ${l.repo.behind} new commit${l.repo.behind > 1 ? "s" : ""} of Loopar`)}   ${c(A.primary, "/update")}`);
  }
  return notes.length ? ["", `${A.bold}Needs attention${A.reset}`, ...notes.slice(0, 8).flatMap((n) => (width(n) <= w ? [n] : prose(stripAnsi(n), w, A.yellow)))] : [];
}

/** A Loopar as a whole: its server, its processes and its sites. */
function overview(p: StudioState, l: Here, w: number): Line[] {
  if (l.gone) return [`${A.bold}${l.name}${A.reset}`, "", ...prose(`${l.path} isn't there any more. If it was moved, /add where it is now; /forget takes this one off the list.`, w, A.yellow)];
  const label = (t: string) => dim(t.padEnd(11));
  const me = core(l), [mark, word, color] = health(l);
  const out: Line[] = [];
  const a = l.about;
  const doors = a ? [`:${a.port}`, ...(a.edge ? [`:${a.edge.http}`, ...(a.edge.https ? [`:${a.edge.https}`] : [])] : [])].join(" ") : "";
  const row = (name: string, text: string) => out.push(cut2(`${label(name)}${text}`, w));
  row("Server", `${color}${mark} ${word}${A.reset}${isUp(l) ? dim(` for ${fmtDur(since(me?.startedAt))}`) : ""}  ${doors}${me?.crashes ? c(A.yellow, `  ${me.crashes} crash${me.crashes > 1 ? "es" : ""}`) : ""}`);
  row("Folder", l.path);
  if (a) row("Loopar", `${a.version}${l.repo?.branch ? dim(` · ${l.repo.branch}`) : ""}${l.repo?.changed ? c(A.yellow, ` · ${l.repo.changed} changed`) : ""}${l.repo?.behind ? c(A.cyan, ` · ${l.repo.behind} to bring`) : ""}`);

  const procs = (l.stats?.processes ?? []).filter((x) => x.status === "online" || x.status === "launching" || x.config?.autorestart !== false);
  if (procs.length) {
    out.push("", `${A.bold}Processes${A.reset}`);
    for (const x of procs) {
      const on = x.status === "online";
      const nums = on ? `${fmtCpu(x.cpu).padStart(6)} ${fmtBytes(x.rss).padStart(8)}` : "";
      out.push(`${padCells(`${on ? c(A.green, "●") : c(x.status === "errored" ? A.red : A.gray, "○")} ${cut(x.name, w - 34)}${on ? "" : `  ${dim(x.status)}`}`, w - 16)}${nums}`);
    }
  }
  if (a?.sites.length) {
    out.push("", `${A.bold}Sites${A.reset}`);
    const n = Math.min(24, Math.max(...a.sites.map((s) => s.name.length)));
    for (const s of a.sites.slice(0, 12)) out.push(cut2(`${s.on ? c(A.green, "●") : c(A.gray, "○")} ${padCells(cut(s.name, n), n)}  ${s.on ? dim(s.url) : dim("off")}`, w));
    if (a.sites.length > 12) out.push(dim(`  … ${a.sites.length - 12} more`));
  }
  out.push(...attention(p, l, w));
  if (!p.model) out.push("", ...prose(NO_MODEL, w, A.yellow));
  out.push("", dim("Choose an app on the left to work on it, or / for every command."));
  return out;
}

function logLines(w: number, view: number): string[] {
  const { lines, up } = logState();
  if (!lines.length) return [dim("Its log is empty.")];
  const end = Math.max(Math.min(view, lines.length), lines.length - up);
  return lines.slice(Math.max(0, end - view), end).map((l) => {
    const plain = stripAnsi(onlyColors(l.text));
    return `${l.at ? dim(`${l.at.slice(11, 19)} `) : "         "}${paintLog(plain)}${cut(plain, w - 10)}${A.reset}`;
  });
}

function diffLinesOf(d: FileDiff, w: number, max = Infinity): string[] {
  const shown = d.lines.slice(0, max);
  return [
    ...shown.map((l) => (l.t === "…" ? dim("  ⋯") : `${l.t === "+" ? A.green : l.t === "-" ? A.red : A.dim}${l.t} ${cut(l.s.replace(/\t/g, "  ").replace(/[\x00-\x1f\x7f-\x9f]/g, ""), w - 2)}${A.reset}`)),
    ...(d.lines.length > shown.length ? [dim(`  … ${d.lines.length - shown.length} lines more`)] : []),
  ];
}
const counts = (d: { added: number; removed: number }) => `${c(A.green, `+${d.added}`)} ${c(A.red, `−${d.removed}`)}`;

const TASK: Record<string, string> = { analyze: "/analyze", repair: "/repair", new: "/new" };
const LEVEL = { high: A.red, medium: A.yellow, low: A.gray };

function sessionLines(p: StudioState, s: Session, w: number): Line[] {
  const out: Line[] = [];
  const asked = s.task === "apply" ? `Write it: ${s.summary}` : s.task === "build" ? `Make it: ${s.summary}` : s.task === "update-now" ? "Update it" : s.title || [TASK[s.task], TASK[s.task] ? s.app : "", s.text].filter(Boolean).join(" ");
  out.push(...prose(asked, w, A.bold, `${A.primary}›${A.reset} `), "");

  const live = s.status === "running";
  // Once it is done, what counts is the result: of the steps, how many and what didn't pass.
  const steps = live ? s.steps : s.steps.filter((x) => x.note || x.state === "fail" || !["analyze", "repair", "change", "new"].includes(s.task));
  for (const x of steps) {
    const ms = x.ms ?? (x.state === "run" ? Date.now() - x.at : 0);
    const mark = x.state === "run" ? c(A.yellow, live ? spin() : "·") : x.state === "ok" ? c(A.green, "✓") : x.state === "warn" ? c(A.yellow, "▲") : c(A.red, "✖");
    const note = x.note ? `  ${x.state === "fail" ? A.red : A.dim}${x.note}${A.reset}` : "";
    out.push(`${mark}  ${padCells(cut2(`${x.state === "run" ? A.bold : ""}${x.label}${A.reset}${note}`, w - 12), w - 9)}${dim(ms >= 1000 ? fmtDur(ms / 1000).padStart(6) : "")}`);
  }
  if (live) return out;
  if (steps.length) out.push("");

  if (s.status === "stopped") out.push(...prose(s.task === "install" ? (fs.existsSync(String(s.given?.dir)) ? "Stopped. It is installed, but not started." : "Stopped. Nothing of it stays, and its folder is free again.") : s.applied ? "Stopped. What was already written stays: u undoes it." : "Stopped. Nothing was written.", w, A.yellow));
  if (s.error) out.push(...prose(s.error, w, A.red, `${A.red}✖${A.reset} `));
  if (s.answer) out.push(...prose(s.answer, w));

  if (s.plan) out.push(...planLines(s.plan, w));
  if (s.list?.length) {
    out.push("", `${A.bold}${s.task === "update" ? "What it brings" : "What was made"}${A.reset}`, ...s.list.slice(0, 40).map((x) => cut2(`${s.task === "update" ? c(A.cyan, "·") : c(A.green, "✓")} ${x}`, w)));
    if (s.list.length > 40) out.push(dim(`  … ${s.list.length - 40} more`));
  }

  for (const k of s.checks || []) {
    if (k.ok || (s.findings && s.task === "analyze" && s.findings.length)) continue;
    out.push("", c(A.red, `✖ ${k.name}: ${k.note || "failed"}`), ...k.problems.slice(0, 12).flatMap((x) => prose(`${x.file}${x.line ? `:${x.line}` : ""}  ${x.text}`, w - 3, A.dim, "   ")));
    if (!k.problems.length && k.output) out.push(...k.output.split("\n").slice(-8).map((l) => dim(`   ${cut(l, w - 3)}`)));
  }

  if (s.findings?.length && !s.changes) {
    out.push("");
    s.findings.forEach((f, i) => {
      const here = i === p.cursor && !p.typing;
      const click = `studio-finding-${i}`;
      const box = !f.fix ? c(A.gray, "·") : p.picked.has(i) ? c(A.green, "■") : c(A.gray, "□");
      const put = (text: string) => out.push({ text, click });
      prose(f.title, w - 6, A.bold, `${here ? c(A.primary, "❯") : " "} ${box} ${LEVEL[f.level]}${i + 1}${A.reset} `).forEach(put);
      prose(f.why, w - 6, "", "      ").forEach(put);
      if (f.file) put(`      ${dim(cut(`${f.file}${f.line ? `:${f.line}` : ""}`, w - 34))}${f.fix ? ` ${c(A.green, "can be fixed")}` : ` ${dim("your decision, or outside the app")}`}`);
    });
  } else if (s.findings && s.task === "analyze" && !s.checks?.some((k) => !k.ok)) out.push("", c(A.green, "✓ Nothing to fix."));

  // What it proposes; written already, only which files.
  for (const d of s.diffs || []) {
    out.push("", `${A.bold}${cut(d.path, w - 22)}${A.reset}  ${counts(d)}${d.created ? dim("  new") : ""}`);
    if (!s.applied) out.push(...diffLinesOf(d, w));
  }
  const took = s.endedAt ? fmtDur((s.endedAt - s.startedAt) / 1000) : "";
  out.push("", dim([took, s.cost ? money(s.cost) : "free", s.cost ? s.model : "", s.attempt ? `correction ${s.attempt} of ${MAX_ATTEMPTS - 1}` : ""].filter(Boolean).join(" · ")));
  return out;
}

/** What Loopar would make, before it is made. */
function planLines({ view: v, into }: NonNullable<Session["plan"]>, w: number): Line[] {
  const out: Line[] = [];
  const part = (title: string, list: string[]) => { if (list.length) out.push("", `${A.bold}${title}${A.reset}`, ...list.flatMap((x) => prose(x, w - 2, "", `${c(A.green, "+")} `))); };
  part("App", v.apps);
  part("Modules", v.modules);
  if (v.entities.length) {
    out.push("", `${A.bold}Entities${A.reset}`);
    for (const e of v.entities) {
      out.push(...prose(`${e.name}${e.purpose ? ` — ${e.purpose}` : ""}`, w - 2, "", `${e.new ? c(A.green, "+") : c(A.yellow, "~")} `));
      if (e.fields.length) out.push(...prose(e.fields.join(" · "), w - 4, A.dim, "    "));
    }
  }
  part("Pages", v.pages);
  if (v.needs?.length) out.push("", ...prose(`From now on it needs ${v.needs.join(", ")} installed too.`, w, A.yellow, `${A.yellow}▲${A.reset} `));
  for (const x of v.removes || []) out.push(...prose(`It takes away ${x}.`, w, A.red, `${A.red}▲${A.reset} `));
  if (v.next) out.push("", ...prose(`${into ? "Then I write" : "Later"}: ${v.next}`, w, A.dim));
  return out;
}

function pushLines(q: PushState, w: number): Line[] {
  const out: Line[] = [`${A.primary}›${A.reset} ${A.bold}/push ${q.app}${A.reset}`, ""];
  if (q.loading) return [...out, `${c(A.yellow, spin())}  ${dim("seeing what changed…")}`];
  if (q.done) {
    out.push(...q.done.flatMap((d) => prose(d, w, "", `${c(A.green, "✓")} `)));
    if (q.error) out.push("", ...prose(q.error, w, A.red, `${A.red}✖${A.reset} `));
    return out;
  }
  if (q.error) out.push(...prose(q.error, w, A.red, `${A.red}✖${A.reset} `), "");
  const on = q.files.filter((f) => f.on);
  const total = on.reduce((t, f) => ({ added: t.added + f.added, removed: t.removed + f.removed }), { added: 0, removed: 0 });
  const where = q.remote.replace(/^https:\/\//, "").replace(/\.git$/, "") || "no remote yet";
  if (!q.files.length) {
    out.push(...prose(q.ahead ? `Everything is committed: ${q.ahead} commit${q.ahead > 1 ? "s" : ""} to push to ${where}.` : `Nothing to commit or push: ${q.app} is as in ${where}.`, w));
  } else {
    out.push(cut2(`${A.bold}${on.length} of ${q.files.length} file${q.files.length > 1 ? "s" : ""}${A.reset}  ${counts(total)}  ${dim(`· to ${where}`)}`, w), "");
    // The files around the cursor: the rest of the room is for the change.
    const room = q.whole ? 1 : 8;
    const from = Math.max(0, Math.min(q.cursor - Math.floor(room / 2), q.files.length - room));
    if (from > 0) out.push(dim(`     ${from} above`));
    q.files.slice(from, from + room).forEach((f, k) => {
      const i = from + k;
      const mark = f.on ? c(A.green, "■") : c(A.gray, "□");
      const tag = f.untracked ? dim(" new") : f.flag.includes("D") ? c(A.red, " deleted") : "";
      const num = `${c(A.green, `+${f.added}`)} ${c(A.red, `−${f.removed}`)}`;
      const name = `${i === q.cursor ? c(A.primary, "❯") : " "} ${mark} ${i === q.cursor ? A.bold : f.on ? "" : A.dim}${cut(f.path, w - 28)}${A.reset}${tag}`;
      out.push({ text: `${padCells(name, w - width(num) - 1)}${num}`, click: `studio-file-${i}` });
    });
    if (from + room < q.files.length) out.push(dim(`     ${q.files.length - from - room} below`));
  }
  const next = versionNext(q);
  const v = q.version;
  const raised = v?.committed && v.current !== v.committed;
  out.push("");
  if (q.files.length) {
    if (v?.current) out.push(cut2(`${dim("Version ")} ${raised ? `${v.committed} → ${A.bold}${v.current}${A.reset} ${dim("already raised")}` : ""}${next ? `${raised ? "  → " : `${v.current} → `}${A.bold}${next}${A.reset}` : raised ? "" : v.current}${v.entities && next ? dim("  an entity changed: sites need a new version to migrate") : v.entities && !next && !raised ? c(A.yellow, "  an entity changed: without a new version, sites won't migrate") : ""}`, w));
    out.push(...prose(q.message || "(write it: e)", w, q.message ? A.bold : A.yellow, `${dim("Message ")} `));
  }
  if (q.who) out.push(cut2(`${dim("As      ")} ${q.who.name || c(A.yellow, "nobody: git has no name here")} ${dim(q.who.email ? `<${q.who.email}>` : "")} ${dim(q.who.by === "loopar" ? `· Git account ${q.who.account}` : `· this machine's git${q.who.note ? ` (${q.who.note})` : ""}`)}`, w));
  if (q.behind) out.push(...prose(`The repository has ${q.behind} commit${q.behind > 1 ? "s" : ""} you don't have: pull first in App Manager.`, w, A.yellow, `${A.yellow}▲${A.reset} `));
  if (q.secrets.length) out.push(...q.secrets.flatMap((x) => prose(`It looks like a secret — ${x}`, w, A.red, `${A.red}▲${A.reset} `)));
  else if (q.files.length && q.who) out.push(dim("✓ no keys or passwords seen in what changed"));
  if (q.files.length) {
    const f = q.files[q.cursor];
    out.push("", dim(`${f?.path} ${q.whole ? "" : "· Enter: whole"}`), ...(q.diff ? diffLinesOf(q.diff, w, q.whole ? Infinity : 14) : [dim(/\.\w+$/.test(f?.path || "") ? "…" : "not text")]));
  }
  return out;
}

function historyLines(p: StudioState, w: number): Line[] {
  if (!p.history.length) return [dim("Nothing yet.")];
  return [`${A.bold}What it did${A.reset}`, "", ...p.history.map((s, i) => {
    const mark = s.status === "failed" ? c(A.red, "✖") : s.status === "stopped" ? c(A.yellow, "■") : c(A.green, "✓");
    const what = s.task === "apply" ? `wrote: ${s.summary}` : s.task === "build" ? "made" : s.task === "update-now" ? "updated" : s.title || [TASK[s.task], s.text].filter(Boolean).join(" ");
    const when = new Date(s.startedAt).toLocaleDateString([], { month: "short", day: "numeric" });
    const left = `${i === p.cursor ? c(A.primary, "❯") : " "} ${mark} ${dim(`${when} ${clock(s.startedAt)}`)}  ${A.bold}${s.app}${A.reset} ${what}`;
    return `${padCells(cut2(left, w - 9), w - 8)}${dim((s.cost ? money(s.cost) : "free").padStart(7))}`;
  })];
}

// ─── its buttons ─────────────────────────────────────────────────────────────

function buttonsOf(p: StudioState): Button[] {
  const k = (label: string, key: string) => ` ${label} ${U}${key}${UO} `;
  const s = p.session, q = p.push;
  const leave: Button = { label: k("Back", "Esc"), color: "dark", action: "studio-home" };
  if (p.view === "push" && q) {
    if (q.loading) return [leave];
    if (q.done) return [...(q.error ? [{ label: k("↑ Try the push again", "y"), color: "green", action: "studio-push-again" }] : []), leave];
    const any = q.files.some((f) => f.on), off = !!q.busy;
    return [
      { label: q.busy ? ` ${spin()} ${q.busy}… ` : k(any ? "↑ Commit and push" : "↑ Push", "y"), color: "green", action: "push-send", disabled: off || (!any && !q.ahead) },
      ...(q.files.length ? [
        { label: k("Commit only", "c"), color: "dark", action: "push-commit", disabled: off || !any },
        { label: k("✎ Message", "e"), color: "dark", action: "push-message", disabled: off },
        { label: k("Version", "v"), color: "dark", action: "push-version", disabled: off },
        { label: k("Suggest with AI", "s"), color: "dark", action: "push-suggest", disabled: off || !any },
      ] : []), leave,
    ];
  }
  if (p.view === "home" && !selectedApp(p)) return hereButtons(k);
  if (p.view === "logs") return [{ label: k("Follow", "f"), color: "dark", action: "logs-follow", disabled: !logState().up }, { label: k("↻ Restart", "r"), color: "dark", action: "here-r" }, leave];
  if (p.view !== "session" || !s) return p.view === "history" ? [leave] : [];
  if (s.status === "running") return [...(s.task === "update-now" ? [] : [{ label: k("■ Stop", "x"), color: "red", action: "studio-stop" }]), { ...leave, label: k("Leave it working", "Esc") }];
  const say: Button = { label: k("✎ Say something", "Enter"), color: "dark", action: "studio-write" };
  if (s.plan) return [{ label: k("✓ Make it", "y"), color: "green", action: "studio-approve" }, { ...say, label: k("✎ Change it", "Enter") }, { ...leave, label: k("✕ Leave it", "Esc") }];
  if (s.limit) return [{ label: k("✓ Change it in Loopar", "y"), color: "green", action: "studio-approve" }, { ...say, label: k("✎ Say something", "Enter") }, { ...leave, label: k("✕ Leave it", "Esc") }];
  if (s.task === "update" && s.given?.to) return [{ label: k("↓ Update it", "y"), color: "green", action: "studio-approve" }, { ...leave, label: k("✕ Not now", "Esc") }];
  if (s.task === "install" && s.status === "done") return [{ label: k("Open it", "o"), color: "green", action: "here-o" }, leave];
  if (["install", "update", "update-now"].includes(s.task)) return [leave];
  if (s.applied && s.task === "build") return [{ label: k("⟲ Undo", "u"), color: "yellow", action: "studio-undo" }, { ...say, label: k("✎ Go on with it", "Enter") }, leave];
  if (s.changes?.length) return [{ label: k(s.task === "repair" && !isUp(here()) ? "✓ Apply and start it" : "✓ Apply", "y"), color: "green", action: "studio-approve" }, { ...say, label: k("✎ Change it", "Enter") }, { ...leave, label: k("✕ Leave it", "Esc") }];
  if (s.applied && s.task === "apply") {
    const bad = s.checks?.some((x) => !x.ok);
    return [
      ...(bad ? [{ label: k("Correct it", "f"), color: "green", action: "studio-correct", disabled: s.attempt + 1 >= MAX_ATTEMPTS }] : [{ label: k("↑ Push", "p"), color: "green", action: "studio-push" }]),
      { label: k("⟲ Undo", "u"), color: "yellow", action: "studio-undo" }, say, leave,
    ];
  }
  const fixable = s.findings?.some((f) => f.fix);
  return [...(fixable ? [{ label: k(`Fix ${p.picked.size || ""} chosen`.replace("  ", " "), "f"), color: "green", action: "studio-fix", disabled: !p.picked.size }] : []), say, leave];
}

/** What is done with a Loopar as a whole. */
function hereButtons(k: (label: string, key: string) => string): Button[] {
  const l = here();
  if (!l) return [{ label: k("⬇ Install one", "i"), color: "green", action: "here-i" }, { label: k("Add one", "a"), color: "dark", action: "here-a" }];
  if (l.gone) return [{ label: k("Take it off", "d"), color: "yellow", action: "here-d" }];
  const up = isUp(l), off = !!l.busy;
  return [
    up ? { label: k("■ Stop", "x"), color: "dark", action: "here-x", disabled: off } : { label: k("▶ Start", "s"), color: "green", action: "here-s", disabled: off },
    ...(up ? [{ label: k("↻ Restart", "r"), color: "dark", action: "here-r", disabled: off }, { label: k("Open", "o"), color: "dark", action: "here-o" }] : []),
    { label: k("Log", "l"), color: "dark", action: "here-l" }, { label: k("Terminal", "t"), color: "dark", action: "here-t" },
    { label: k("+ New app", "n"), color: "primary", action: "here-n" },
  ];
}

function hintOf(p: StudioState) {
  if (p.typing) return p.field === "message" ? "Enter keeps the message · Esc leaves it as it was" : p.view === "home" ? "Enter sends · / commands · ↑↓ what you asked · Esc or Tab the left side" : "Enter sends · Esc back to the keys";
  if (working(p)) return "you can leave it, or close this: it goes on · PgUp/PgDn scroll · Esc back";
  if (p.view === "home") return selectedApp(p) ? "↑↓ choose · Enter say what to do · / commands · p push · m model · ? keys · q quit" : "↑↓ choose · / commands · i install another · u update · m model · ? keys · q quit";
  if (p.view === "logs") return "↑↓ scroll · f follow · r restart · Esc back";
  if (p.view === "push") return p.push?.done ? "Esc back" : "↑↓ files · space in or out · Enter whole change · y push · c commit · Esc back";
  if (p.view === "history") return "↑↓ move · Enter open · Esc back";
  if (p.session?.findings?.length && !p.session.changes) return "↑↓ findings · space choose · f fix · Enter write · / commands · Esc back";
  if (p.session?.given?.to && p.session.task === "update") return "y update it · ↑↓ scroll · Esc not now";
  if (p.session?.limit) return "y change it in Loopar, and then go on here · Enter say another thing · Esc leave it";
  if (p.session?.plan) return "y make it · Enter say what to change · ↑↓ scroll · Esc leave it";
  if (p.session?.changes?.length) return "y apply · Enter say what to change · ↑↓ scroll · Esc leave it";
  if (p.session?.applied) return "u undo · p push · ↑↓ scroll · Enter write · Esc back";
  return "↑↓ scroll · Enter write · / commands · m model · h history · Esc back";
}

function draw(lines: string[], w0: number, height: number) {
  const p = studioState();
  const bodyH = Math.max(6, height - 2);
  const longest = Math.max(12, ...loopars().map((l) => l.name.length), ...p.apps.map((a) => a.name.length));
  const sbW = Math.min(32, Math.max(22, longest + 15), Math.floor(w0 * 0.3));
  const left = sidebar(p, sbW, bodyH);

  const x0 = sbW + 3;
  const w = Math.max(24, w0 - x0);
  const right: string[] = [];
  const tall = barRows(height) > 1 && height >= 30;

  // Head: the app and where it stands · the model and what it has cost.
  const l = here();
  const machine = p.view === "session" && p.where === MACHINE;
  const name = machine ? "A new Loopar" : (p.view === "session" && p.session?.app) || (p.view === "push" && p.push?.app) || (p.view === "session" && p.session?.task === "new" ? "A new app" : selectedApp(p));
  const info = p.apps.find((a) => a.name === name);
  const [note, color] = info ? appNote(info, failing()) : ["", ""];
  const mode = l?.about && !machine ? `${dim(" · ")}${l.about.mode === "production" ? c(A.green, "● production") : c(A.magenta, "● development")}` : "";
  const part = Math.min(1, p.config.monthly ? p.spent / p.config.monthly : 0);
  const filled = Math.round(part * 10);
  const one = `${A.bold}${name || l?.name || "Loopar"}${A.reset}${info?.version ? dim(` ${info.version}`) : ""}${note ? ` ${dim("·")} ${c(color, note)}` : ""}${name && l && !machine ? dim(` · in ${l.name}`) : ""}${mode}`;
  const two = p.model
    ? `${c(A.primary, p.model)} ${dim(`· ${money(p.spent)} of ${money(p.config.monthly)} this month`)} ${part >= 1 ? A.red : A.primary}${"■".repeat(filled)}${A.reset}${A.gray}${"■".repeat(10 - filled)}${A.reset}`
    : c(A.yellow, "no model yet");
  const head = [one, two];
  right.push(...headRows({
    left: [head[0]], leftW: width(head[0]), x0, y0: 1, width: w, tall: false,
    buttons: [{ label: ` Model `, color: "dark", action: "studio-model" }, { label: ` History `, color: "dark", action: "studio-history", disabled: !l }],
  }), cut2(head[1], w), `${A.gray}${"─".repeat(w)}${A.reset}`);

  // Below: its buttons and the line where you write.
  const buttons = buttonsOf(p);
  const rows = buttons.length ? buttonBlock(buttons, x0, w, tall) : null;
  const bottom = (rows ? rows.h + 1 : 0) + 1;
  const view = Math.max(1, bodyH - right.length - bottom);

  const choosing = p.typing && p.field === "ask" && p.input.startsWith("/");
  const body: Line[] = choosing ? matching(p, w) : p.view === "logs" ? logLines(w, view) : p.view === "push" && p.push ? pushLines(p.push, w)
    : p.view === "history" ? historyLines(p, w)
      : p.view === "session" && p.session ? sessionLines(p, p.session, w)
        : home(p, w);
  p.maxScroll = Math.max(0, body.length - view);
  // At work, the end; done, from the start. The cursor stays in sight.
  if (working(p) && p.view === "session") p.scroll = p.maxScroll;
  const mark = choosing ? -1 : p.view === "history" ? p.cursor + 2 : p.view === "session" && p.session?.findings?.length && !p.session.changes && !p.typing ? body.findIndex((l) => typeof l === "object" && l.click === `studio-finding-${p.cursor}`) : -1;
  if (mark >= 0) p.scroll = Math.min(Math.max(p.scroll, mark - view + 4), Math.max(0, mark - 1), p.maxScroll);
  p.scroll = Math.max(0, Math.min(p.scroll, p.maxScroll));
  for (let i = 0; i < view; i++) {
    const l = body[p.scroll + i];
    if (typeof l === "object") { const y = right.length + 1; state.buttonRegions.push({ x1: x0, x2: x0 + w - 1, y1: y, y2: y, y, action: l.click }); }
    right.push(l === undefined ? "" : typeof l === "string" ? l : l.text);
  }
  if (p.maxScroll && right.length) {
    const more = p.maxScroll - p.scroll;
    if (more) right[right.length - 1] = dim(`  ↓ ${more} line${more > 1 ? "s" : ""} more · PgDn`);
  }

  if (rows) { right.push(...rows.draw(right.length + 1), ""); }
  const label = p.field === "message" && p.typing ? "message › " : "› ";
  const room = Math.max(8, w - label.length - 1);
  const shown = displayWidth(p.input) > room ? `…${[...p.input].slice(-(room - 1)).join("")}` : p.input;
  right.push(p.typing
    ? `${A.primary}${label}${A.reset}${shown}\x1b[7m \x1b[27m${p.input ? "" : dim(p.view === "home" ? " a command, or what you need" : " say what to change, or ask")}`
    : dim(l ? "› Enter to write · / for a command" : ""));

  const sep = p.focus === "apps" ? A.primary : A.gray;
  for (let i = 0; i < bodyH; i++) lines.push(`${padCells(left[i] || "", sbW)}${sep}│${A.reset} ${cut2(right[i] || "", w)}`);
  lines.push(hr(w0));
  const icon = state.messageKind === "error" ? `${A.red}✗` : state.messageKind === "ok" ? `${A.green}✓` : `${A.gray}·`;
  const color2 = state.messageKind === "error" ? A.red : state.messageKind === "ok" ? A.green : A.dim;
  lines.push(state.message ? ` ${icon} ${color2}${state.message}${A.reset}` : ` ${dim(hintOf(p))}`);
}

export function render() {
  const w = process.stdout.columns || 100, h = process.stdout.rows || 30;
  state.buttonRegions = [];
  const lines: string[] = [];
  draw(lines, w, h);
  drawModal(lines, w, h, commonModal(helpOf));
  process.stdout.write(A.mouseKeep + A.clear + lines.slice(0, h).map((l) => clipLine(l, w)).join("\n"));
}

/** The buttons in as many rows as they need: a button cut off takes its key with it. */
function buttonBlock(buttons: Button[], x0: number, w: number, tall: boolean) {
  const groups: Button[][] = [[]];
  for (const b of buttons) {
    const row = [...groups.at(-1)!, b];
    if (groups.at(-1)!.length && buttonRows(row, { tall: false, maxW: w, dry: true }).width > w) groups.push([b]);
    else groups[groups.length - 1] = row;
  }
  const high = tall && groups.length === 1;
  return {
    h: high ? 3 : groups.length,
    draw: (y: number) => groups.flatMap((g, i) => buttonRows(g, { x0, y0: y + i, tall: high, maxW: w }).rows),
  };
}
