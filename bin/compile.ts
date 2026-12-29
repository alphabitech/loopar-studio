/** Studio as one program: its code and the Bun that runs it. For this machine (install.ts) or another (release.ts). */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { signForMac } from "./sign.ts";

export function compile(out: string, target = "") {
  // What is in the folder it is used from (.env, bunfig.toml) is of that folder, not of it.
  const made = Bun.spawnSync([process.execPath, "build", "--compile", "--minify-syntax", "--no-compile-autoload-dotenv", "--no-compile-autoload-bunfig", ...(target ? [`--target=${target}`] : []), path.join(import.meta.dirname, "../src/index.ts"), "--outfile", out], { stdio: ["ignore", "ignore", "pipe"] });
  if (made.exitCode) throw new Error(String(made.stderr));
  // macOS only runs what is signed as it is; a signature without a name is enough for what doesn't come through a browser.
  if (target.includes("darwin-x64")) signForMac(out);
  else if (process.platform === "darwin" && !target) {
    try { execFileSync("codesign", ["--verify", out], { stdio: "ignore" }); }
    catch { try { execFileSync("codesign", ["--force", "--sign", "-", out], { stdio: "ignore" }); } catch { /* it says so when it is run */ } }
  }
}
