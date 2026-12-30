/** The window's page as files to serve: its code, its styles, its letters and the editor's workers (studio/window/page). */
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const TYPES: Record<string, string> = { ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8", ".ttf": "font/ttf", ".woff2": "font/woff2", ".svg": "image/svg+xml" };

export type Page = Record<string, { type: string; body: Uint8Array }>;

export async function buildPage(minify = true): Promise<Page> {
  const monaco = path.join(root, "node_modules/monaco-editor/esm/vs");
  const make = async (entrypoints: string[], naming: string, splitting: boolean) => {
    const made = await Bun.build({
      entrypoints, target: "browser", minify, splitting, publicPath: "/", loader: { ".ttf": "file", ".woff2": "file" },
      naming: { entry: naming, chunk: "part-[hash].[ext]", asset: "[name]-[hash].[ext]" },
      define: { "process.env.NODE_ENV": JSON.stringify(minify ? "production" : "development") },
    });
    if (!made.success) throw new AggregateError(made.logs, "The window's page can't be built");
    return made.outputs;
  };
  const outputs = [
    ...await make([path.join(root, "studio/window/page/main.tsx")], "app.[ext]", true),
    ...await make([path.join(monaco, "editor/editor.worker.js")], "worker-editor.[ext]", false),
    ...await make([path.join(monaco, "languages/features/typescript/ts.worker.js")], "worker-ts.[ext]", false),
  ];
  const page: Page = { "/": { type: TYPES[".html"]!, body: await Bun.file(path.join(root, "studio/window/page/index.html")).bytes() } };
  for (const o of outputs) page[`/${o.path.replace(/^\.?\//, "")}`] = { type: TYPES[path.extname(o.path)] ?? "application/octet-stream", body: new Uint8Array(await o.arrayBuffer()) };
  return page;
}

/** All of it in one file, for the program to carry (studio/window/assets.ts reads it). */
export async function pack(file: string) {
  const page = await buildPage(), index: Record<string, [type: string, from: number, length: number]> = {}, parts: Uint8Array[] = [];
  let at = 0;
  for (const [name, { type, body }] of Object.entries(page)) {
    const small = Bun.zstdCompressSync(body as Uint8Array<ArrayBuffer>, { level: 19 });
    index[name] = [type, at, small.length];
    parts.push(small);
    at += small.length;
  }
  const head = Buffer.from(JSON.stringify(index)), size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  await Bun.write(file, Buffer.concat([size, head, ...parts]));
}
