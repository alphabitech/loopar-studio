/** The files of the page: inside the program, or made from the source when it runs from it (bin/page.ts). */
import path from "node:path";
import { COMPILED } from "../engine/loopar.ts";

export const PACK = "window.pack";
type Files = Map<string, { type: string; body: () => Uint8Array<ArrayBuffer> }>;

async function unpack(): Promise<Files> {
  const file = Bun.embeddedFiles.find((f) => /window.*\.pack$/.test((f as File).name));
  if (!file) throw new Error("This program was made without its window.");
  const all = Buffer.from(await file.arrayBuffer()), from = 4 + all.readUInt32LE(0);
  const index = JSON.parse(all.subarray(4, from).toString()) as Record<string, [string, number, number]>;
  return new Map(Object.entries(index).map(([name, [type, at, length]]) => {
    let body: Uint8Array<ArrayBuffer> | null = null;
    return [name, { type, body: () => (body ??= new Uint8Array(Bun.zstdDecompressSync(all.subarray(from + at, from + at + length)))) }];
  }));
}

async function make(): Promise<Files> {
  // By a name made here: it isn't part of the program.
  const { buildPage } = await import(path.join(import.meta.dirname, "../../bin/page.ts"));
  return new Map(Object.entries(await buildPage(false) as Record<string, { type: string; body: Uint8Array<ArrayBuffer> }>).map(([name, { type, body }]) => [name, { type, body: () => body }]));
}

let files: Promise<Files> | null = null;

export async function asset(name: string): Promise<Response | null> {
  files ??= COMPILED ? unpack() : make();
  const it = (await files).get(name);
  return it ? new Response(it.body(), { headers: {
    "content-type": it.type, "cache-control": "no-cache", "x-content-type-options": "nosniff",
    // Only what the page brings, and the site it shows.
    ...(name === "/" ? { "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; worker-src 'self' blob:; frame-src http://127.0.0.1:*; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'", "referrer-policy": "no-referrer" } : {}),
  } }) : null;
}
