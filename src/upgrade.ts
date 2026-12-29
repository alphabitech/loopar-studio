/** `loopar upgrade`: the last version of Studio, over this one. install.sh does the same the first time. */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { COMPILED } from "./engine/loopar.ts";
import pkg from "../package.json" with { type: "json" };

/** Another place to bring it from (tests, a mirror). */
const FROM = process.env.LOOPAR_DOWNLOAD || "https://github.com/alphabitech/loopar-studio/releases/latest/download";

export const target = (platform = process.platform, arch = process.arch) => (["darwin", "linux"].includes(platform) && ["arm64", "x64"].includes(arch) ? `loopar-${platform}-${arch}` : "");

const newer = (a: string, b: string) => Bun.semver.order(a, b) > 0;

async function bring(name: string) {
  const r = await fetch(`${FROM}/${name}`, { signal: AbortSignal.timeout(10 * 60_000) }).catch((e) => { throw new Error(`It can't be reached: ${e.message}`); });
  if (!r.ok) throw new Error(r.status === 404 ? "There is no version published there yet." : `${FROM} answers ${r.status}.`);
  return r;
}

/** The code it ends with. */
export async function upgrade(file = process.execPath, compiled = COMPILED): Promise<number> {
  if (!compiled) { console.error("This one runs from its source: git pull, and bun run build."); return 1; }
  const name = target();
  if (!name) { console.error(`There is none made for ${process.platform} ${process.arch}: build it from the source.`); return 1; }
  let tmp = "";
  try {
    const last = (await (await bring("version.txt")).text()).trim();
    if (!/^\d+\.\d+\.\d+/.test(last)) throw new Error("What is published there isn't a version.");
    if (!newer(last, pkg.version)) { console.log(`Loopar Studio ${pkg.version} is the last one.`); return 0; }
    console.log(`Bringing Loopar Studio ${last} (this is ${pkg.version})…`);
    const [sums, packed] = await Promise.all([bring("SHA256SUMS").then((r) => r.text()), bring(`${name}.tar.gz`).then((r) => r.bytes())]);
    const said = sums.split("\n").find((l) => l.trim().endsWith(` ${name}.tar.gz`))?.split(/\s+/)[0];
    if (!said || said !== new Bun.CryptoHasher("sha256").update(packed).digest("hex")) throw new Error("What came isn't what was published. Nothing was changed.");
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "loopar-upgrade-"));
    fs.writeFileSync(path.join(tmp, "it.tar.gz"), packed);
    if (Bun.spawnSync(["tar", "-xzf", "it.tar.gz"], { cwd: tmp }).exitCode) throw new Error("It couldn't be unpacked.");
    const real = fs.realpathSync(file), next = `${real}.new`;
    fs.copyFileSync(path.join(tmp, "loopar"), next);
    fs.chmodSync(next, 0o755);
    const says = Bun.spawnSync([next, "--version"]).stdout.toString().trim();
    if (says !== last) { fs.rmSync(next, { force: true }); throw new Error("The new one doesn't run here. This one stays."); }
    // Over the one in use: whoever has it open keeps the old one.
    fs.renameSync(next, real);
    console.log(`✓ Loopar Studio ${last}`);
    return 0;
  } catch (e: any) {
    console.error(e.message);
    return 1;
  } finally { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); }
}
