/**
 * The Buns of this machine's Loopars: ~/.loopar/bun/<version>/bun. Each
 * Loopar says which one it is made for (`packageManager` in its package.json)
 * and runs with that one, so bringing one up to date never changes another.
 * A version is here once, whoever uses it, and what is inside never changes.
 *
 * They come from npm (@oven/bun-<system>): a .tar.gz, with its sum.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { home, loopars, No, readJson, studioDir } from "./home.ts";

const FROM = process.env.LOOPAR_BUN_FROM || "https://registry.npmjs.org";
const store = () => path.join(home(), "bun");
export const bunFile = (version: string) => path.join(store(), version, "bun");
export const stored = () => { try { return fs.readdirSync(store()).filter((v) => /^\d+\.\d+\.\d+$/.test(v) && fs.existsSync(bunFile(v))).sort(Bun.semver.order); } catch { return []; } };

/**
 * The version a Loopar runs with. One that doesn't say an exact version: the
 * newest there is here that it accepts; if none, the first it accepts.
 */
export function wanted(root: string, here = stored()): string | null {
  const pkg = readJson(path.join(root, "package.json"));
  const exact = /^bun@(\d+\.\d+\.\d+)/.exec(pkg.packageManager ?? "")?.[1];
  if (exact) return exact;
  const range = pkg.engines?.bun ?? readJson(path.join(root, "packages/loopar/package.json")).engines?.bun;
  if (!range) return null;
  return here.findLast((v) => Bun.semver.satisfies(v, range)) ?? /\d+\.\d+\.\d+/.exec(range)?.[0] ?? null;
}

function flavor() {
  const { platform, arch } = process;
  if (!["darwin", "linux"].includes(platform) || !["x64", "arm64"].includes(arch)) throw new No(`There is no Bun for ${platform} ${arch} here. On Windows, use Loopar inside WSL.`);
  const musl = platform === "linux" && fs.readdirSync("/lib").some((f) => f.startsWith("ld-musl-")) ? "-musl" : "";
  if (arch === "arm64") return `${platform}-aarch64${musl}`;
  // Processors from before 2013 need the one without AVX2.
  const says = platform === "linux" ? fs.readFileSync("/proc/cpuinfo", "utf8") : Bun.spawnSync(["sysctl", "-n", "machdep.cpu.leaf7_features"]).stdout.toString();
  return `${platform}-x64${musl}${/avx2/i.test(says) ? "" : "-baseline"}`;
}

/** For what is ours: nothing of the folder it is used from (.env, bunfig.toml) counts. */
export const APART = ["--no-env-file", "--config=/dev/null"];

const says = (file: string, flag: string) => { try { return Bun.spawnSync([file, flag], { stderr: "ignore", env: { PATH: process.env.PATH } }).stdout.toString().trim(); } catch { return ""; } };

async function download(version: string, dir: string) {
  const at = `${FROM}/@oven/bun-${flavor()}/${version}`;
  const ask = async (url: string) => {
    const r = await fetch(url, { signal: AbortSignal.timeout(10 * 60_000) }).catch((e) => { throw new No(`Bun ${version} can't be brought: ${e.message}`); });
    if (!r.ok) throw new No(r.status === 404 ? `There is no Bun ${version} for this machine.` : `Bun ${version} can't be brought: ${url} answers ${r.status}.`);
    return r;
  };
  const { dist } = await (await ask(at)).json() as { dist: { tarball: string; integrity: string } };
  const bytes = await (await ask(dist.tarball)).bytes();
  if (`sha512-${new Bun.CryptoHasher("sha512").update(bytes).digest("base64")}` !== dist.integrity) throw new No(`What came isn't the Bun ${version} that was published. Nothing was changed.`);
  const packed = path.join(dir, "bun.tgz");
  fs.writeFileSync(packed, bytes);
  if (Bun.spawnSync(["tar", "-xzf", packed, "-C", dir]).exitCode) throw new No("Bun couldn't be unpacked.");
  fs.renameSync(path.join(dir, "package/bin/bun"), path.join(dir, "bun"));
  for (const f of ["bun.tgz", "package"]) fs.rmSync(path.join(dir, f), { recursive: true });
}

/** That version, brought if it isn't here. */
export async function bring(version: string, say: (what: string) => void = () => {}): Promise<string> {
  const file = bunFile(version);
  if (fs.existsSync(file)) return file;
  fs.mkdirSync(store(), { recursive: true, mode: 0o700 });
  const dir = fs.mkdtempSync(path.join(store(), ".new-"));
  try {
    // The one its own installer puts, when it is the same: copied, because `bun upgrade` changes it.
    const own = path.join(process.env.BUN_INSTALL || path.join(os.homedir(), ".bun"), "bin/bun");
    if (fs.existsSync(own) && says(own, "--version") === version && !/canary|debug/.test(says(own, "--revision"))) fs.copyFileSync(own, path.join(dir, "bun"));
    else { say(`Bringing Bun ${version}`); await download(version, dir); }
    fs.chmodSync(path.join(dir, "bun"), 0o755);
    if (says(path.join(dir, "bun"), "--version") !== version) throw new No(`Bun ${version} doesn't run on this machine.`);
    try { fs.renameSync(dir, path.dirname(file)); }
    // Another one brought it meanwhile.
    catch (e) { if (!fs.existsSync(file)) throw e; }
    return file;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** The Bun of a Loopar, ready to run it. */
export async function bunOf(root: string, say?: (what: string) => void) {
  const version = wanted(root);
  if (!version) throw new No("This Loopar is from before it ran on Bun: bring it up to date by hand (git pull), then come back.");
  return bring(version, say);
}

/** The versions nobody uses: no Loopar asks for them, and nothing runs with them nor will when the machine starts. */
export function unused() {
  const asked = new Set([Bun.version, wanted(studioDir()), ...loopars().map((root) => wanted(root))]);
  const services = [["/etc/systemd/system", /^loopar-.*\.service$/], [path.join(os.homedir(), "Library/LaunchAgents"), /^build\.loopar\..*\.plist$/]] as const;
  const said = [
    Bun.spawnSync(["ps", "-axww", "-o", "command="]).stdout.toString(),
    ...services.flatMap(([dir, name]) => { try { return fs.readdirSync(dir).filter((f) => name.test(f)).map((f) => fs.readFileSync(path.join(dir, f), "utf8")); } catch { return []; } }),
    ...loopars().map((root) => { try { return fs.readFileSync(path.join(root, ".loopar/supervisor-dump.json"), "utf8"); } catch { return ""; } }),
  ].join("\n");
  return stored().filter((v) => !asked.has(v) && !said.includes(bunFile(v)));
}

export function clean() {
  const gone = unused();
  for (const v of gone) fs.rmSync(path.dirname(bunFile(v)), { recursive: true });
  return gone;
}
