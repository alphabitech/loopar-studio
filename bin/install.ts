#!/usr/bin/env bun
/**
 * `bun run build` — for who works on this: `loopar` becomes the one of this
 * folder, and Studio, made from it, its plugin (~/.loopar/plugins/studio); on
 * a Mac, with its app. Again after changing Studio; what is in manager/ is
 * used as it is.
 */
import fs from "node:fs";
import path from "node:path";
import { home } from "../manager/src/home.ts";
import { putStudio } from "../manager/src/own.ts";
import { noteStudio } from "../studio/loopar/instances.ts";
import { makeApp } from "./app.ts";
import { makeStudio } from "./pack.ts";
import pkg from "../package.json" with { type: "json" };

// What it is made with may have changed since the last time.
const deps = Bun.spawnSync([process.execPath, "install", "--frozen-lockfile"], { cwd: path.join(import.meta.dirname, ".."), stdio: ["ignore", "ignore", "pipe"] });
if (deps.exitCode) { console.error(`What Loopar Studio is made with couldn't be installed:\n${deps.stderr.toString().trim()}`); process.exit(1); }

const sh = Bun.spawnSync(["sh", path.join(import.meta.dirname, "../install.sh")], { stdio: ["ignore", "inherit", "inherit"] });
if (sh.exitCode) process.exit(sh.exitCode);

const dir = fs.mkdtempSync(path.join(home(), ".studio-"));
try { await makeStudio(dir); await putStudio(dir); }
catch (e: any) { fs.rmSync(dir, { recursive: true, force: true }); console.error(`Loopar Studio couldn't be made: ${e.message}`); process.exit(1); }
// Who builds it works on it: Studio also opens this folder.
if (fs.existsSync(path.join(import.meta.dirname, "../.git"))) noteStudio(path.join(import.meta.dirname, ".."));
console.log(`✓ Loopar Studio ${pkg.version}`);

if (process.platform === "darwin") {
  const app = makeApp(path.join(home(), "bin/loopar"));
  console.log("at" in app ? `✓ ${app.at}${app.made ? "  (keep it in the Dock: right click on its icon, Options)" : ""}` : `! Without its app of the Mac, it opens in your browser: ${app.why}`);
}
