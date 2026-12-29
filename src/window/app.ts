/** Studio as an app of the Mac (bin/app.ts makes it): where it is, and opening it. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const APP = "Loopar Studio";

/** Where it is on this Mac, or null. */
export const appPath = () => (process.platform === "darwin" ? ["/Applications", path.join(os.homedir(), "Applications")].map((d) => path.join(d, `${APP}.app`)).find((a) => fs.existsSync(a)) ?? null : null);

/** Bring it to the front, at that Loopar. False when there is none, or this terminal is of another machine. */
export function openApp(at = "") {
  const app = process.env.SSH_CONNECTION ? null : appPath();
  return !!app && spawnSync("/usr/bin/open", ["-a", app, ...(at ? [at] : [])], { stdio: "ignore" }).status === 0;
}
