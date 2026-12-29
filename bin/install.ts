#!/usr/bin/env bun
/**
 * `bun run build` — make Studio one program and put it on this
 * machine: ~/.loopar/bin/loopar, and `loopar` in the folder where Bun is,
 * which the terminal looks in already. Again, after changing or updating it.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { home } from "../src/loopar/instances.ts";
import { makeApp } from "./app.ts";
import { compile } from "./compile.ts";
import pkg from "../package.json" with { type: "json" };

const dir = path.join(home(), "bin");
const file = path.join(dir, "loopar");
const next = `${file}.new`;
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

console.log(`Making Loopar Studio ${pkg.version} one program…`);
try { await compile(next); } catch (e: any) { console.error(e.message); process.exit(1); }
let says = "";
try { says = execFileSync(next, ["--version"], { encoding: "utf8", timeout: 20_000 }).trim(); } catch (e: any) { says = String(e.message); }
if (says !== pkg.version) { fs.rmSync(next, { force: true }); console.error(`The program was made but doesn't run here: ${says}`); process.exit(1); }
// Over the one in use: whoever has it open keeps the old one.
fs.renameSync(next, file);
console.log(`✓ ${file}`);

if (process.platform === "darwin") {
  const app = makeApp(file);
  console.log("at" in app ? `✓ ${app.at}${app.made ? "  (keep it in the Dock: right click on its icon, Options)" : ""}` : `! Without its app of the Mac, it opens in your browser: ${app.why}`);
}

const onPath = (process.env.PATH || "").split(path.delimiter);
const bin = path.dirname(Bun.which("bun") || process.execPath);
const link = path.join(bin, "loopar");
const free = !fs.lstatSync(link, { throwIfNoEntry: false });
const real = (f: string) => { try { return fs.realpathSync(f); } catch { return ""; } };
if (!onPath.includes(dir) && onPath.includes(bin) && free && !Bun.which("loopar")) {
  try { fs.symlinkSync(file, link); console.log(`✓ ${link}`); } catch { /* it is told below */ }
}
// What the terminal opens with that name: another program may have it already.
const found = Bun.which("loopar");
if (found && real(found) === real(file)) console.log("\nOpen it from any folder with:  loopar");
else {
  const rc = path.basename(process.env.SHELL || "") === "bash" ? "~/.bashrc" : "~/.zshrc";
  if (found) console.log(`\n! In your terminal "loopar" is another program now: ${found}`);
  console.log(`\nSo that "loopar" is Studio, run this once:\n\n  echo 'export PATH="${dir}:$PATH"' >> ${rc} && source ${rc}\n\nMeanwhile, open it with:  ${file}`);
}
