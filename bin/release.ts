#!/usr/bin/env bun
/**
 * `bun run release` — what is published of a version, in dist/: Studio packed,
 * with its sum and its number, and install.sh. The manager isn't packed: it is
 * brought from this repository. .github/workflows/release.yml makes it for each tag.
 */
import fs from "node:fs";
import path from "node:path";
import { makeStudio } from "./pack.ts";
import pkg from "../package.json" with { type: "json" };

const root = path.join(import.meta.dirname, ".."), dist = path.join(root, "dist"), dir = path.join(dist, "studio"), name = "loopar-studio.tar.gz";
fs.rmSync(dist, { recursive: true, force: true });
await makeStudio(dir);
if (Bun.spawnSync(["tar", "-czf", path.join(dist, name), "-C", dir, "."], { env: { ...process.env, COPYFILE_DISABLE: "1" } }).exitCode) throw new Error(`${name} couldn't be packed`);
fs.rmSync(dir, { recursive: true });
const bytes = fs.readFileSync(path.join(dist, name));
fs.writeFileSync(path.join(dist, "SHA256SUMS"), `${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}  ${name}\n`);
fs.writeFileSync(path.join(dist, "version.txt"), `${pkg.version}\n`);
fs.copyFileSync(path.join(root, "install.sh"), path.join(dist, "install.sh"));
console.log(`✓ ${name}  ${(bytes.length / 1e6).toFixed(1)} MB`);
