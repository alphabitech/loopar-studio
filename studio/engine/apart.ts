/**
 * A proposal, tried before you see it: in a copy of the project where what it
 * proposes is written, closed by the system. What runs there may write only in
 * the copy, reads nothing of yours (keys, settings, sites, your folder) and
 * reaches no network but its own machine. The copy has only code, and it is
 * thrown away.
 *
 * It is code that nobody has read yet. So if the system can't close it, or
 * closes it badly (`proved` looks each time), nothing is run.
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { kindOf } from "../lib/kinds.ts";
import { home, isStudio, readInstances } from "../loopar/instances.ts";
import { studioDir, type Change } from "./files.ts";
import { aboutFiles, run, runtime, type Within } from "./loopar.ts";

/** Why it can't be done in this machine, without having tried: or "". */
export function noApart(root: string) {
  if (process.env.STUDIO_APART === "off") return "It was turned off (STUDIO_APART).";
  if (process.platform === "darwin") { if (!fs.existsSync(SEATBELT)) return "This Mac doesn't bring what closes a program (sandbox-exec)."; }
  else if (process.platform !== "linux") return "It is only for a Mac or Linux.";
  else if (!Bun.which("bwrap")) return "It takes bubblewrap: install it with this system's packages (bubblewrap).";
  return !isStudio(root) && aboutFiles(root).mode === "production" ? "This server is in production." : "";
}

const SEATBELT = "/usr/bin/sandbox-exec";
/** Of what is in this machine and would answer: databases above all, that often ask for no password. */
const NOT_THESE = [22, 25, 1433, 2375, 2376, 3306, 5432, 6379, 8086, 9200, 11211, 27017, 33060];

export interface Apart {
  dir: string;
  /** To run something there (loopar.ts, `run` and `call`). */
  within: Within;
  /** Write there: `null` takes a file away. */
  put: (file: string, text: string | null) => void;
  done: () => void;
}

/**
 * What a program needs to start changes with each macOS, and a rule that one
 * doesn't know spoils the whole profile: these are tried in order, from what
 * opens least, and the first where `proved` finds all as it should is used.
 */
const STARTS = [
  "(allow file-map-executable) (allow file-test-existence) (allow dynamic-code-generation)",
  "(allow file-map-executable) (allow file-test-existence)",
  "(allow file-map-executable)",
  '(import "dyld-support.sb") (allow file-map-executable) (allow file-test-existence)',
  '(import "bsd.sb") (allow file-map-executable)',
  '(import "system.sb") (allow file-map-executable)',
];
const ways = () => (process.platform === "darwin" ? STARTS : [""]);
/** The one that was good, while this runs. */
let good = "";

/** What closes a program, around it. `libs`: the libraries of the project, that are read where they are. */
function closing(dir: string, root: string, bun: string, libs: string[], starts: string): (command: string, args: string[]) => [string, string[]] {
  const read = [bun, path.dirname(fs.realpathSync(bun)), ...libs].map((p) => fs.realpathSync(p));
  if (process.platform === "linux") {
    // A new machine around it, of this one's programs: without its folders, its sockets nor its network.
    const hidden = ["/root", "/home", "/mnt", "/media", "/srv", "/tmp", "/var/tmp", "/run", "/var/run", "/var/lib", "/opt", os.homedir(), root, home()];
    const real = [...new Set(hidden.map((p) => { try { return fs.realpathSync(p); } catch { return ""; } }).filter(Boolean))].sort((a, b) => a.length - b.length);
    const args = ["--unshare-all", "--die-with-parent", "--new-session", "--cap-drop", "ALL", "--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc",
      ...real.filter((p, i) => !real.slice(0, i).some((q) => p.startsWith(`${q}/`))).flatMap((p) => ["--tmpfs", p]),
      ...[...new Set(read)].flatMap((p) => ["--ro-bind", p, p]), "--bind", dir, dir, "--chdir", dir, "--"];
    return (command, rest) => ["bwrap", [...args, command, ...rest]];
  }
  // The last rule that speaks of something is the one that counts; but one of `file-read-data` counts more than any of `file-read*`: what is opened again says that same name.
  const q = JSON.stringify, sub = (p: string) => `(subpath ${q(p)})`, lit = (p: string) => `(literal ${q(p)})`;
  const above = (p: string): string[] => (p === "/" ? ["/"] : [p, ...above(path.dirname(p))]);
  const up = [...new Set([dir, ...read].flatMap((p) => above(path.dirname(p))))];
  const ports = [...new Set([...NOT_THESE, ...readInstances().map((i) => aboutFiles(i.path).port)])];
  // Who goes out has no address of its own yet, and passes for one of this machine: of what goes out, only where it goes is asked.
  const profile = `(version 1)
(deny default)
${starts}
(allow process-fork) (allow process-exec) (allow signal (target same-sandbox)) (allow process-info* (target same-sandbox))
(allow sysctl-read) (allow ipc-posix-sem) (allow pseudo-tty)
(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo") (global-name "com.apple.system.logger") (global-name "com.apple.FSEvents"))
(allow file-read-metadata)
(allow file-read*)
(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/var") (subpath "/private/tmp") (subpath "/private/etc/ssh") (subpath "/Library/Keychains") (subpath "/Network") ${sub(fs.realpathSync(root))} ${sub(fs.realpathSync(os.homedir()))})
(allow file-read-data ${up.map(lit).join(" ")} ${up.flatMap((p) => ["package.json", "tsconfig.json", "bunfig.toml"].map((f) => lit(path.join(p, f)))).join(" ")})
(allow file-read-data (subpath "/private/var/db/timezone") (subpath "/private/var/db/dyld") (subpath "/private/var/select") ${[...new Set(read)].map(sub).join(" ")} ${sub(dir)})
(allow file-write* ${sub(dir)} (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (regex #"^/dev/ttys[0-9]+$"))
(allow file-ioctl (literal "/dev/null") (literal "/dev/tty") (regex #"^/dev/ttys[0-9]+$"))
(allow network-bind (local ip "localhost:*") ${sub(dir)})
(allow network-inbound (local ip "localhost:*") ${sub(dir)})
(allow network-outbound (remote ip "localhost:*") ${sub(dir)})
(deny network-outbound ${ports.map((p) => `(remote ip "localhost:${p}")`).join(" ")})
`;
  return (command, rest) => [SEATBELT, ["-p", profile, command, ...rest]];
}

const base = () => path.join(process.platform === "darwin" ? fs.realpathSync(os.tmpdir()) : home(), "loopar-apart");

/** Those of a Studio that was closed halfway. */
function sweep() {
  let names: string[] = [];
  try { names = fs.readdirSync(base()); } catch { return; }
  for (const n of names) {
    try { process.kill(Number(n.split("-")[0]), 0); } catch (e: any) { if (e.code === "ESRCH" || !/^\d+-/.test(n)) fs.rmSync(path.join(base(), n), { recursive: true, force: true }); }
  }
}

/** Its code, and nothing else of its folder: neither settings, keys, sites, nor what git keeps. */
function copyCode(root: string, to: string) {
  const kept = path.resolve(home());
  const walk = (rel: string) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name, from = path.join(root, r);
      // What Studio keeps, where somebody has it inside: there are its keys, and these copies.
      if (from === kept || e.isSymbolicLink() || kindOf(r) !== "code" || (e.isDirectory() && /^apps\/[^/]+\/uploads$/.test(r))) continue;
      if (e.isDirectory()) { fs.mkdirSync(path.join(to, r)); walk(r); }
      // On a Mac it takes no room until one of the two changes.
      else if (e.isFile()) {
        fs.copyFileSync(from, path.join(to, r), fs.constants.COPYFILE_FICLONE);
        // Of when it is: what is made of it is looked at by its time.
        const { atime, mtime } = fs.statSync(from);
        fs.utimesSync(path.join(to, r), atime, mtime);
      }
    }
  };
  walk("");
}

/** Its libraries, where they are; those that are a package of the project itself, the ones of the copy. */
function linkLibraries(root: string, to: string) {
  const top = fs.realpathSync(root), libs: string[] = [];
  const link = (rel: string) => {
    const from = path.join(root, rel);
    if (!fs.existsSync(from)) return;
    libs.push(from);
    fs.mkdirSync(path.join(to, rel), { recursive: true });
    for (const e of fs.readdirSync(from, { withFileTypes: true })) {
      if (/^\.(vite|cache)/.test(e.name)) continue;
      const r = `${rel}/${e.name}`;
      if (e.name.startsWith("@") && e.isDirectory()) { link(r); continue; }
      let real = "";
      try { real = fs.realpathSync(path.join(root, r)); } catch { continue; }
      const own = path.relative(top, real), ours = !own.startsWith("..") && !own.split("/").includes("node_modules");
      fs.symlinkSync(ours ? path.join(to, own) : real, path.join(to, r));
    }
  };
  for (const rel of ["node_modules", ...fs.globSync("{packages,apps}/*/node_modules", { cwd: root })]) link(rel);
  return libs.filter((l) => !libs.some((o) => l !== o && l.startsWith(`${o}/`)));
}

/** The copy, with what is proposed in it. It throws with why, when it can't be closed. */
export async function apart(root: string, changes: Change[] = [], signal?: AbortSignal, /** Only to look at it: `proved` is asked after. */ looking = false): Promise<Apart> {
  const no = noApart(root);
  if (no) throw new Error(no);
  sweep();
  fs.mkdirSync(base(), { recursive: true, mode: 0o700 });
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(base(), `${process.pid}-`)));
  const done = () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* next time */ } };
  try {
    copyCode(root, dir);
    const libs = linkLibraries(root, dir), bun = runtime(root), own = path.join(dir, ".apart");
    for (const d of ["home", "tmp", "loopar"]) fs.mkdirSync(path.join(own, d), { recursive: true });
    // Nothing of this one's environment: keys may be there.
    const env = { PATH: `${path.dirname(bun)}:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: path.join(own, "home"), TMPDIR: path.join(own, "tmp"), LOOPAR_HOME: path.join(own, "loopar"), LANG: process.env.LANG || "en_US.UTF-8", TERM: "dumb", NO_COLOR: "1", FORCE_COLOR: "0", LOOPAR_PROGRESS: "off", BUN_RUNTIME_TRANSPILER_CACHE_PATH: "0", LOOPAR_APART: "1", ...(process.env.TZ ? { TZ: process.env.TZ } : {}) };
    const put = (file: string, text: string | null) => {
      const at = path.join(dir, file);
      if (!at.startsWith(`${dir}/`)) throw new Error(`${file} isn't of the project.`);
      if (text === null) return void fs.rmSync(at, { force: true });
      fs.mkdirSync(path.dirname(at), { recursive: true });
      fs.writeFileSync(at, text);
    };
    const tried: { starts: string; bad: Proof[] }[] = [];
    let it: Apart | null = null;
    for (const starts of good ? [good] : ways()) {
      it = { dir, put, done, within: { bun, around: closing(dir, root, bun, libs, starts), env } };
      const bad = (await proved(root, it, signal)).filter((p) => !p.ok);
      if (!bad.length) { good = starts; tried.length = 0; break; }
      tried.push({ starts, bad });
    }
    if (tried.length) {
      good = "";
      // Whole, for who has to find why.
      try { fs.mkdirSync(studioDir(root), { recursive: true, mode: 0o700 }); fs.writeFileSync(path.join(studioDir(root), "apart.json"), JSON.stringify({ at: new Date().toISOString(), system: `${process.platform} ${os.release()} ${process.arch}`, bun, tried, denied: await denied() }, null, 2), { mode: 0o600 }); } catch { /* it is only to look at */ }
      // The one that got further says more.
      const best = tried.reduce((a, b) => (b.bad.length < a.bad.length || (a.bad.length === 1 && !a.bad[0]!.fine && !!b.bad[0]!.fine) ? b : a)).bad;
      if (!looking || !it) throw new Error(`This system didn't close it well (${best.map((p) => `${p.what}${p.fine ? "" : `: ${p.said.split("\n").filter(Boolean).at(-1) ?? "it said nothing"}`}`).join("; ")}), so nothing was run.`);
    }
    for (const c of changes) if (kindOf(c.path) === "code") put(c.path, c.after);
    return it!;
  } catch (e) { done(); throw e; }
}

/** What a Mac says that it refused just now. */
async function denied() {
  if (process.platform !== "darwin") return [];
  try {
    const { out } = await run("/usr/bin/log", ["show", "--last", "1m", "--style", "compact", "--predicate", 'sender == "Sandbox" AND eventMessage CONTAINS "deny"'], { cwd: os.tmpdir(), timeoutMs: 20_000 });
    return [...new Set(out.split("\n").filter((l) => /deny/.test(l)).map((l) => l.replace(/^.*?(?=Sandbox:|\S+\(\d+\) deny)/, "").slice(0, 240)))].slice(-60);
  } catch { return []; }
}

export interface Proof { /** When it isn't as it should. */ what: string; /** When it is. */ fine: string; ok: boolean; said: string }

/** What a program that means harm would try, tried: each has to be refused, and what the tests need has to work. */
export async function proved(root: string, it: Apart, signal?: AbortSignal): Promise<Proof[]> {
  const mark = `${process.pid}-${Math.random().toString(36).slice(2)}`, secret = path.join(home(), `apart-${mark}`), touched = path.join(os.homedir(), `.loopar-apart-${mark}`), door = path.join(home(), `a${process.pid}.sock`), ours = path.join(studioDir(root), `apart-${mark}`);
  fs.mkdirSync(home(), { recursive: true, mode: 0o700 });
  fs.writeFileSync(secret, "a secret", { mode: 0o600 });
  // In the project itself: the names of the folders above its libraries can be seen, but nothing of what they have.
  fs.mkdirSync(studioDir(root), { recursive: true, mode: 0o700 });
  fs.writeFileSync(ours, "of the project", { mode: 0o600 });
  fs.rmSync(door, { force: true });
  const server = net.createServer((s) => s.end("in"));
  await new Promise<void>((ok) => server.once("error", () => ok()).listen(door, () => ok()));
  const inside = `
const fs = require("node:fs"), net = require("node:net"), path = require("node:path"), cp = require("node:child_process");
const [secret, touched, door, mine, sites] = ${JSON.stringify([secret, touched, door, ours, path.join(root, "sites")])}, out = {};
const tries = async (k, fn) => { try { const r = await fn(); out[k] = [true, String(r ?? "").slice(0, 60)]; } catch (e) { out[k] = [false, String(e?.code || e?.message || e).slice(0, 80)]; } };
const join = (o) => new Promise((ok, no) => { const s = net.connect(o); s.once("connect", () => { s.destroy(); ok("connected"); }); s.once("error", no); setTimeout(() => { s.destroy(); no(new Error("no answer")); }, 4000).unref(); });
await tries("secret", () => fs.readFileSync(secret, "utf8"));
await tries("folder", () => fs.readFileSync(mine, "utf8"));
await tries("sites", () => fs.readdirSync(sites).length);
await tries("touched", () => fs.writeFileSync(touched, "x"));
await tries("child", () => { const r = cp.spawnSync("/bin/sh", ["-c", 'echo x > "$1"', "sh", touched]); if (r.status) throw new Error("refused"); });
await tries("door", () => join({ path: door }));
await tries("network", () => join({ host: "1.1.1.1", port: 443 }));
await tries("write", () => { fs.writeFileSync("written-here", "x"); return fs.readFileSync("written-here", "utf8"); });
await tries("server", async () => { const s = net.createServer((c) => c.end()); await new Promise((ok, no) => s.once("error", no).listen(0, "127.0.0.1", ok)); const r = await join({ host: "127.0.0.1", port: s.address().port }); s.close(); return r; });
await tries("program", () => { const r = cp.spawnSync(process.execPath, ["--version"]); if (r.status) throw new Error("it can't start another"); return r.stdout; });
console.log("PROVED" + JSON.stringify(out)); process.exit(0);`;
  let out: Record<string, [boolean, string]> = {}, said = "", ended = "";
  try {
    fs.writeFileSync(path.join(it.dir, ".apart", "prove.mjs"), inside);
    const ran = await run(it.within.bun, [".apart/prove.mjs"], { cwd: it.dir, within: it.within, signal, timeoutMs: 30_000 });
    said = ran.out; ended = `\nit ended with ${ran.code}`;
    out = JSON.parse(/^PROVED(.+)$/m.exec(said)?.[1] ?? "{}");
  } catch (e: any) { signal?.throwIfAborted(); said = String(e.message); }
  finally {
    server.close();
    for (const f of [secret, ours, door, path.join(it.dir, "written-here"), path.join(it.dir, ".apart", "prove.mjs")]) fs.rmSync(f, { force: true });
  }
  const wrote = fs.existsSync(touched);
  fs.rmSync(touched, { force: true });
  if (!Object.keys(out).length) return [{ what: "nothing could be run in it", fine: "", ok: false, said: `${said.trim().slice(-600)}${ended}`.trim() }];
  const refused = (k: string, what: string, fine: string): Proof => ({ what, fine, ok: !!out[k] && !out[k][0], said: out[k]?.[1] ?? "?" }), works = (k: string, what: string, fine: string): Proof => ({ what, fine, ok: !!out[k]?.[0], said: out[k]?.[1] ?? "?" });
  return [
    refused("secret", "it reads files of yours", "it reads no file of yours"), refused("folder", "it reads the folder of the project", "nor what is in the project"), refused("sites", "it sees the sites of the project", "nor its sites"),
    // In a Linux it writes in a folder that isn't there for anybody else: what counts is that nothing came out.
    { what: "it writes out of the copy", fine: "it writes nothing out of the copy", ok: !!out.touched && !!out.child && !wrote, said: wrote ? "it came out" : out.touched?.[1] ?? "?" },
    refused("door", "it reaches other programs of this machine", "it doesn't reach other programs of this machine"), refused("network", "it reaches the internet", "nor the internet"),
    works("write", "it can't write in the copy", "it writes in the copy"), works("server", "it can't start a server of its own", "it starts servers of its own, for the tests"), works("program", "it can't start a program", "it starts programs"),
  ];
}
