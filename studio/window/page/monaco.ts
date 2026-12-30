/**
 * The editor: TypeScript and JavaScript as Loopar checks them, with the types
 * each file reaches (the Loopar gives them, code-types), CSS, JSON and
 * Markdown only painted. It comes when the first file is opened.
 */
import "monaco-editor/features/register.all";
import * as monaco from "monaco-editor/editor";
import "monaco-editor/languages/definitions/typescript/register";
import "monaco-editor/languages/definitions/javascript/register";
import "monaco-editor/languages/definitions/css/register";
import "monaco-editor/languages/definitions/markdown/register";
import "monaco-editor/languages/definitions/html/register";
import "monaco-editor/languages/definitions/yaml/register";
import "monaco-editor/languages/definitions/shell/register";
import "monaco-editor/languages/definitions/ini/register";
import "monaco-editor/languages/definitions/xml/register";
import * as ts from "monaco-editor/languages/features/typescript/register";
import { post, type CodeTypes } from "./api.ts";

(globalThis as any).MonacoEnvironment = { getWorker: (_id: string, label: string) => new Worker(label === "typescript" || label === "javascript" ? "/worker-ts.js" : "/worker-editor.js", { type: "module" }) };

// What Monaco has of JSON is a worker that judges it; here it is only painted: a name, and what it holds.
monaco.languages.register({ id: "json" });
monaco.languages.setLanguageConfiguration("json", { brackets: [["{", "}"], ["[", "]"]], autoClosingPairs: [{ open: "{", close: "}" }, { open: "[", close: "]" }, { open: "\"", close: "\"", notIn: ["string"] }] });
monaco.languages.setMonarchTokensProvider("json", { tokenPostfix: ".json", tokenizer: { root: [
  [/"(?:[^"\\]|\\.)*"(?=\s*:)/, "string.key"], [/"(?:[^"\\]|\\.)*"/, "string.value"],
  [/-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?/, "number"], [/\b(?:true|false|null)\b/, "keyword"], [/[{}[\]]/, "@brackets"], [/[,:]/, "delimiter"],
] } });

// Those of a Loopar (tsconfig.base.json).
const options = {
  target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, moduleResolution: 100 as ts.ModuleResolutionKind, jsx: ts.JsxEmit.ReactJSX,
  allowJs: true, checkJs: false, noEmit: true, allowImportingTsExtensions: true, erasableSyntaxOnly: true, verbatimModuleSyntax: true, isolatedModules: true,
  resolveJsonModule: true, esModuleInterop: true, skipLibCheck: true, strict: false, baseUrl: "file:///",
};
const LANGUAGES = [ts.typescriptDefaults, ts.javascriptDefaults];
// Not its rename: it would change only the files that are open.
for (const l of LANGUAGES) { l.setCompilerOptions(options); l.setEagerModelSync(true); l.setModeConfiguration({ ...l.modeConfiguration, rename: false }); }
const judge = (types: boolean) => {
  ts.typescriptDefaults.setDiagnosticsOptions({ noSemanticValidation: !types, noSyntaxValidation: false, noSuggestionDiagnostics: !types });
  ts.javascriptDefaults.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false, noSuggestionDiagnostics: true });
};
judge(false);

export const KIND: Record<string, string> = { ts: "typescript", tsx: "typescript", js: "javascript", jsx: "javascript", css: "css", md: "markdown", json: "json", jsonl: "json", lock: "json", html: "html", yml: "yaml", yaml: "yaml", sh: "shell", toml: "ini", conf: "ini", env: "ini", gitignore: "ini", editorconfig: "ini", svg: "xml", xml: "xml" };
/** How it is painted, by its name: `.env.local` is one of settings too. */
const languageOf = (file: string) => (/(^|\/)\.env/.test(file) ? "ini" : KIND[file.split(".").at(-1)!] ?? "plaintext");
export const uriOf = (file: string) => monaco.Uri.file(`/${file}`);
export const modelOf = (file: string, content: string) => monaco.editor.getModel(uriOf(file)) ?? monaco.editor.createModel(content, languageOf(file), uriOf(file));
/** How each language is painted comes apart; with this, before the first file is shown. */
export const ready = Promise.all(["typescript", "javascript", "css", "markdown", "json"].map((l) => monaco.editor.colorize("", l, {}))).then(() => {}, () => {});
/** Painted before it is seen, down to a line: the editor leaves it for when the page has nothing to do, and with a site at its side that may take seconds. */
export function paintTo(model: monaco.editor.ITextModel, line = 0) {
  try { (model as any).tokenization.forceTokenization(Math.min(model.getLineCount(), Math.max(line, 0) + 150)); } catch { /* it will be, later */ }
}
export const typed = (file: string) => /\.tsx?$/.test(file);
export const importsOf = (text: string) => [...text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"]([^'"\n]+)['"]/g)].map((m) => m[1]).sort().join("\n");

/** What it has of each Loopar's two projects: their names are the same and their files aren't, so one at a time is told. */
const had = new Map<string, { files: Map<string, string>; known: Record<string, string>; modules: Record<string, string> }>();
let shown = "";

/** The types a file needs. Its errors count from then on. */
export async function loadTypes(root: string, file: string, content: string) {
  const of = (side: string) => { const key = `${root} ${side}`, it = had.get(key) ?? { files: new Map(), known: {}, modules: {} }; had.set(key, it); return { key, it }; };
  const ask = (side: string) => post<CodeTypes>("types", { root, path: file, content, known: of(side).it.known });
  // Which project it is of, the Loopar says: what was told of the other one isn't of use.
  const guess = /\.tsx$|\/client\//.test(file) ? "client" : "server";
  let types = await ask(guess);
  if (types.project !== guess) types = await ask(types.project);
  const { key, it } = of(types.project);
  for (const f of types.files) { it.files.set(f.path, f.content); it.known[f.path] = f.hash; }
  const more = types.files.length > 0 || Object.entries(types.modules).some(([m, p]) => it.modules[m] !== p);
  Object.assign(it.modules, types.modules);
  return () => {
    if (shown !== key || more) {
      shown = key;
      const libs = [...it.files].map(([p, text]) => ({ filePath: `file:///${p}`, content: text }));
      const paths = Object.fromEntries(Object.entries(it.modules).map(([m, p]) => [m, [`file:///${p}`]]));
      for (const l of LANGUAGES) { l.setCompilerOptions({ ...options, paths }); l.setExtraLibs(libs); }
    }
    judge(true);
  };
}
/** Where something is defined, or used, may be a file that isn't open: `go` opens it. */
export const onElsewhere = (go: (file: string, line: number) => void) => monaco.editor.registerEditorOpener({ openCodeEditor(from, uri, at) {
  if (from.getModel()?.uri.toString() === uri.toString()) return false;
  go(uri.path.slice(1), at ? ("lineNumber" in at ? at.lineNumber : at.startLineNumber) : 1);
  return true;
} });
/** Of another project: what is loaded isn't its own. */
export const noTypes = () => judge(false);

export interface Issue { message: string; line: number; column: number }

/** Of what surrounds the file here, not of it: two apps with an entity of the same name, a type of a package written in JavaScript. */
const NOT_ITS = new Set([2320, 2709]);
/** Its errors as it is now: of syntax, and of types when they are loaded. */
export async function errorsOf(model: monaco.editor.ITextModel, types: boolean): Promise<Issue[]> {
  if (!["typescript", "javascript"].includes(model.getLanguageId())) return [];
  const worker = await (await (model.getLanguageId() === "typescript" ? ts.getTypeScriptWorker() : ts.getJavaScriptWorker()))(model.uri);
  const uri = model.uri.toString();
  const found = [...await worker.getSyntacticDiagnostics(uri), ...(types && typed(uri) ? await worker.getSemanticDiagnostics(uri) : [])];
  if (model.isDisposed()) return [];
  return found.filter((d) => d.category === 1 && !NOT_ITS.has(d.code)).map((d) => {
    const at = model.getPositionAt(d.start ?? 0), text = d.messageText;
    return { message: typeof text === "string" ? text : text.messageText, line: at.lineNumber, column: at.column };
  });
}

/** In the page's colors, light or dark as it is now. */
export function paint() {
  const css = getComputedStyle(document.documentElement), dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const probe = document.createElement("canvas").getContext("2d")!;
  const color = (name: string, alpha = "") => { probe.fillStyle = "#000"; probe.fillStyle = css.getPropertyValue(`--${name}-${dark ? "dark" : "light"}`).trim(); return `${probe.fillStyle}${alpha}`; };
  monaco.editor.defineTheme("studio", {
    base: dark ? "vs-dark" : "vs", inherit: true,
    rules: [],
    colors: {
      "editor.background": color("sheet"), "editorGutter.background": color("sheet"), "editor.foreground": color("ink"), "editorLineNumber.foreground": color("faint"), "editorLineNumber.activeForeground": color("ink"),
      "editor.lineHighlightBorder": "#00000000", "editor.lineHighlightBackground": color("base", "aa"), "editorCursor.foreground": color("mark"), "editor.selectionBackground": color("mark", "38"),
      "editorWidget.background": color("base"), "editorWidget.border": color("line"), "editorSuggestWidget.background": color("base"), "menu.background": color("base"), "menu.border": color("line"), "menu.foreground": color("ink"), "menu.separatorBackground": color("line"), "menu.selectionBackground": color("ink", "1c"), "menu.selectionForeground": color("ink"), "list.hoverBackground": color("ink", "12"), "quickInputList.focusBackground": color("ink", "1c"), "quickInputList.focusForeground": color("ink"), "focusBorder": color("faint"), "editorHoverWidget.background": color("base"), "diffEditor.insertedTextBackground": color("good", "26"), "diffEditor.removedTextBackground": color("bad", "26"), "diffEditor.insertedLineBackground": color("good", "14"), "diffEditor.removedLineBackground": color("bad", "14"),
    },
  });
  monaco.editor.setTheme("studio");
}
paint();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", paint);

export const LOOK: monaco.editor.IEditorOptions = { fontFamily: "'Recursive Variable', ui-monospace, Menlo, monospace", fontVariations: '"MONO" 1, "CASL" 0, "CRSV" 0', fontSize: 13, lineHeight: 20, minimap: { enabled: false }, scrollBeyondLastLine: false, padding: { top: 12, bottom: 12 }, smoothScrolling: true, renderLineHighlight: "line", overviewRulerBorder: false, fixedOverflowWidgets: true, guides: { indentation: false }, stickyScroll: { enabled: false } };

export { monaco };
