/**
 * Studio as it is installed: a folder with its code in one file, its page
 * and what says its version and its Bun. No Bun inside: it runs on one of
 * those that `loopar` keeps, so it is the same for every system.
 */
import fs from "node:fs";
import path from "node:path";
import { pack } from "./page.ts";
import { PACK } from "../studio/window/assets.ts";
import pkg from "../package.json" with { type: "json" };

const root = path.join(import.meta.dirname, "..");

export async function makeStudio(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  // Its name says that it is this one (studio/engine/loopar.ts, PACKED).
  const made = await Bun.build({ entrypoints: [path.join(root, "studio/index.ts")], target: "bun", format: "esm", minify: { syntax: true, whitespace: true }, splitting: false });
  if (!made.success) throw new AggregateError(made.logs, "Studio can't be built");
  await Bun.write(path.join(dir, "index.js"), made.outputs[0]!);
  await pack(path.join(dir, PACK));
  fs.writeFileSync(path.join(dir, "package.json"), `${JSON.stringify({ name: "loopar-studio", version: pkg.version, private: true, type: "module", packageManager: pkg.packageManager }, null, 2)}\n`);
}
