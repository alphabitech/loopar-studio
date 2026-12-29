#!/usr/bin/env bun
/**
 * `bun run release` — what is published of a version, in dist/: the program
 * for each system, packed, with its sums, its number and install.sh.
 * .github/workflows/release.yml makes it for each tag. Any system makes them all.
 */
import fs from "node:fs";
import path from "node:path";
import { compile } from "./compile.ts";
import { PACK } from "../src/window/assets.ts";
import pkg from "../package.json" with { type: "json" };

/** Baseline: they also run on processors from before 2013. */
const SYSTEMS: Record<string, string> = {
  "loopar-darwin-arm64": "bun-darwin-arm64",
  "loopar-darwin-x64": "bun-darwin-x64-baseline",
  "loopar-linux-x64": "bun-linux-x64-baseline",
  "loopar-linux-arm64": "bun-linux-arm64",
};

const root = path.join(import.meta.dirname, "..");
const dist = path.join(root, "dist");
const only = process.argv.slice(2);
fs.rmSync(dist, { recursive: true, force: true });
const sums: string[] = [];
for (const [name, target] of Object.entries(SYSTEMS)) {
  if (only.length && !only.includes(name)) continue;
  const dir = path.join(dist, name);
  fs.mkdirSync(dir, { recursive: true });
  await compile(path.join(dir, "loopar"), target);
  const file = `${name}.tar.gz`;
  if (Bun.spawnSync(["tar", "-czf", path.join(dist, file), "-C", dir, "loopar"], { env: { ...process.env, COPYFILE_DISABLE: "1" } }).exitCode) throw new Error(`${file} couldn't be packed`);
  fs.rmSync(dir, { recursive: true });
  const bytes = fs.readFileSync(path.join(dist, file));
  sums.push(`${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}  ${file}`);
  console.log(`✓ ${file}  ${Math.round(bytes.length / 1e6)} MB`);
}
fs.rmSync(path.join(dist, PACK), { force: true });
fs.writeFileSync(path.join(dist, "SHA256SUMS"), `${sums.join("\n")}\n`);
fs.writeFileSync(path.join(dist, "version.txt"), `${pkg.version}\n`);
fs.copyFileSync(path.join(root, "install.sh"), path.join(dist, "install.sh"));
