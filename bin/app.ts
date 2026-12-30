/**
 * Studio as an app of the Mac: "Loopar Studio", in Applications, with its
 * icon. It is a window (app/main.m) that shows what the `loopar` program
 * serves, so making that program again is enough to have the new one in it.
 * It is made here, with the compiler that macOS brings with git.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { APP, appPath } from "../studio/window/app.ts";
import pkg from "../package.json" with { type: "json" };

const from = path.join(import.meta.dirname, "../studio/app");
const run = (command: string, args: string[]) => { const r = Bun.spawnSync([command, ...args], { stdout: "pipe", stderr: "pipe" }); return { ok: r.exitCode === 0, says: `${r.stdout}${r.stderr}`.trim() }; };
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

const plist = (program: string, made: string) => {
  const value = (v: unknown): string => (typeof v === "boolean" ? `<${v}/>` : Array.isArray(v) ? `<array>${v.map(value).join("")}</array>` : typeof v === "object" ? `<dict>${Object.entries(v as object).map(([k, x]) => `<key>${k}</key>${value(x)}`).join("")}</dict>` : `<string>${xml(String(v))}</string>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">${value({
    CFBundleName: APP, CFBundleDisplayName: APP, CFBundleIdentifier: "build.loopar.studio", CFBundleExecutable: APP, CFBundleIconFile: "icon", CFBundlePackageType: "APPL", CFBundleInfoDictionaryVersion: "6.0",
    CFBundleShortVersionString: pkg.version, CFBundleVersion: pkg.version, LSMinimumSystemVersion: "12.0", LSApplicationCategoryType: "public.app-category.developer-tools", NSPrincipalClass: "NSApplication", NSHighResolutionCapable: true,
    // Its page and the sites are of this machine, without a certificate.
    NSAppTransportSecurity: { NSAllowsLocalNetworking: true, NSAllowsArbitraryLoadsInWebContent: true },
    CFBundleDocumentTypes: [{ CFBundleTypeName: "Folder", CFBundleTypeRole: "Viewer", LSHandlerRank: "Alternate", LSItemContentTypes: ["public.folder"] }],
    LooparProgram: program, LooparMade: made,
  })}</plist>\n`;
};

/** Where it is, or why there is none. What didn't change isn't made again. */
export function makeApp(program: string): { at: string; made: boolean } | { why: string } {
  const made = new Bun.CryptoHasher("sha256").update(["main.m", "icon.icns"].map((f) => fs.readFileSync(path.join(from, f), "base64")).join()).update(fs.readFileSync(import.meta.path)).update(`${program} ${pkg.version}`).digest("hex").slice(0, 16);
  const there = appPath();
  if (there && run("/usr/bin/plutil", ["-extract", "LooparMade", "raw", path.join(there, "Contents/Info.plist")]).says === made) return { at: there, made: false };
  const clang = run("/usr/bin/xcrun", ["--find", "clang"]);
  if (!clang.ok) return { why: "the tools of Apple aren't here. Install them with  xcode-select --install  and build again" };

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "loopar-app-")), app = path.join(work, `${APP}.app`), inside = path.join(app, "Contents");
  try {
    for (const d of ["MacOS", "Resources"]) fs.mkdirSync(path.join(inside, d), { recursive: true });
    fs.copyFileSync(path.join(from, "icon.icns"), path.join(inside, "Resources/icon.icns"));
    fs.writeFileSync(path.join(inside, "Info.plist"), plist(program, made));
    const done = run("/usr/bin/xcrun", ["clang", "-fobjc-arc", "-O2", "-mmacosx-version-min=12.0", "-framework", "Cocoa", "-framework", "WebKit", path.join(from, "main.m"), "-o", path.join(inside, "MacOS", APP)]);
    if (!done.ok) return { why: `it doesn't compile here:\n${done.says.slice(0, 3000)}` };
    const signed = run("/usr/bin/codesign", ["--force", "--sign", "-", app]);
    if (!signed.ok) return { why: `it couldn't be signed: ${signed.says}` };
    // Where all are, if you may write there; else, in your own.
    const canWrite = (dir: string) => { try { fs.accessSync(dir, fs.constants.W_OK); return true; } catch { return false; } };
    const to = there ?? path.join(canWrite("/Applications") ? "/Applications" : path.join(os.homedir(), "Applications"), `${APP}.app`);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.rmSync(to, { recursive: true, force: true });
    const put = run("/usr/bin/ditto", [app, to]);
    if (!put.ok) return { why: `it couldn't be put in ${path.dirname(to)}: ${put.says}` };
    // So that its icon is seen at once.
    run("/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister", ["-f", to]);
    return { at: to, made: true };
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}
