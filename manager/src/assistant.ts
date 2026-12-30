/** The assistant's model, as Loopar Studio has it: it is asked, and told, to its plugin. */
import { APART, bring, wanted } from "./bun.ts";
import { home, No, studioDir } from "./home.ts";
import { env } from "./loopar.ts";
import { studioHere } from "./own.ts";

export interface Preset { id: string; label: string; provider: string; key: string; price: { input: number; output: number } }
export interface Assistant {
  /** The one that is chosen, if its key is here. */
  ready: string | null;
  use: string;
  other?: { label: string; model: string; baseURL: string; price: { input: number; output: number } };
  /** The providers whose key is here. */
  has: string[];
  monthly: number;
  spent: number;
  presets: Preset[];
}

async function plugin(what: string, said = ""): Promise<Assistant> {
  const bun = await bring(wanted(studioDir()) ?? Bun.version);
  const p = Bun.spawn([bun, ...APART, `${studioDir()}/index.js`, "model", what], { cwd: home(), env: env(bun), stdin: new Blob([said]), stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code) throw new No(err.trim() || "This Loopar Studio is from before: loopar studio upgrade");
  const is = JSON.parse(out);
  if (!Array.isArray(is.presets)) throw new No("This Loopar Studio is from before: loopar studio upgrade");
  return is;
}
/** null: Loopar Studio isn't here. */
export const assistant = async () => (studioHere() ? plugin("--json") : null);
export const setAssistant = (given: object) => plugin("--set", JSON.stringify(given));
