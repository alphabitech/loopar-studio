/** Files that go with what is asked: chosen, pasted or dropped on the conversation (../../engine/attached.ts). */
import { useEffect, useRef, useState } from "react";
import type { Attached } from "../../engine/attached.ts";
import { post, Refused } from "./api.ts";
import { Dialog, Icon } from "./pieces.tsx";
import { Kind } from "./tree.tsx";

const MOST = 5;
/** The longest side of a picture: its letters are still read, and it weighs much less. */
const SIDE = 2000;
export type { Attached };

/** Smaller, straight and as JPEG. What the browser can't read goes as it is: the server says why not. */
async function lighter(file: File): Promise<File> {
  if (!/^image\/(?!svg|gif)/.test(file.type)) return file;
  try {
    const it = await createImageBitmap(file, { imageOrientation: "from-image" }), scale = Math.min(1, SIDE / Math.max(it.width, it.height));
    if (scale === 1 && file.size < 1_000_000 && /jpeg|png|webp/.test(file.type)) return file;
    const c = document.createElement("canvas"), to = c.getContext("2d")!;
    c.width = Math.round(it.width * scale); c.height = Math.round(it.height * scale);
    to.fillStyle = "#fff"; to.fillRect(0, 0, c.width, c.height); to.drawImage(it, 0, 0, c.width, c.height); it.close();
    const blob = await new Promise<Blob | null>((ok) => { c.toBlob(ok, "image/jpeg", .88); });
    return blob ? new File([blob], `${file.name.replace(/\.\w+$/, "")}.jpg`, { type: "image/jpeg" }) : file;
  } catch { return file; }
}

/** What goes with the next message of each conversation (`at`), of the Loopar in `root`. */
export function useAttach(root: string, at: string, onError: (e: unknown) => void) {
  const [all, setAll] = useState<Record<string, Attached[]>>({}), [reading, setReading] = useState<Record<string, number>>({});
  const files = all[at] ?? [], busy = reading[at] ?? 0, now = useRef(0);
  now.current = files.length + busy;
  const put = (key: string, to: (f: Attached[]) => Attached[]) => setAll((a) => { const { [key]: was = [], ...rest } = a, next = to(was); return next.length ? { ...rest, [key]: next } : rest; });
  const count = (n: number) => setReading((r) => ({ ...r, [at]: Math.max(0, (r[at] ?? 0) + n) }));
  const add = async (picked: File[]) => {
    if (!picked.length) return;
    if (now.current + picked.length > MOST) return onError(new Refused(`At most ${MOST} files at once.`));
    count(picked.length);
    // In the order they were given; one that can't be read doesn't stop the others. They are of where they were given, whatever is looked at now.
    for (const f of picked) {
      try {
        const it = await lighter(f), got = await post<Attached>(`attach?${new URLSearchParams({ root, name: it.name })}`, it);
        put(at, (was) => [...was, got]);
      } catch (e) { onError(e); }
      count(-1);
    }
  };
  return { files, reading: busy > 0, add, drop: (id: string) => put(at, (was) => was.filter((f) => f.id !== id)), clear: () => put(at, () => []), /** The conversation goes on by another name. */ carry: (from: string, to: string) => setAll((a) => { if (!a[from]) return a; const { [from]: was = [], ...rest } = a; return { ...rest, [to]: [...(rest[to] ?? []), ...was] }; }) };
}

export const srcOf = (root: string, f: Attached) => `/api/given?${new URLSearchParams({ root, id: f.id })}`;
const weight = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);

export function Given({ files, root, reading, onDrop }: { files: Attached[]; root: string; reading?: boolean; onDrop?: (id: string) => void }) {
  const [big, setBig] = useState<Attached | null>(null);
  return <>
    <ul className="given" aria-label="Attached">{files.map((f) => <li key={f.id} title={`${f.name}, ${weight(f.size)}`}>
      {f.kind === "image" ? <button type="button" className="see" aria-label={`See ${f.name}`} onClick={() => setBig(f)}><img src={srcOf(root, f)} alt="" /></button> : <Kind path={f.name} />}
      <span>{f.name}</span>
      {onDrop && <button type="button" aria-label={`Take out ${f.name}`} title="Take it out" onClick={() => onDrop(f.id)}><Icon name="close" /></button>}
    </li>)}{reading && <li className="reading">Reading it</li>}</ul>
    {big && <Dialog title={big.name} wide onClose={() => setBig(null)}><img className="big" src={srcOf(root, big)} alt={big.name} /><div className="acts"><button type="button" className="yes" autoFocus onClick={() => setBig(null)}>Close</button></div></Dialog>}
  </>;
}

export function AttachButton({ disabled, onPick }: { disabled: boolean; onPick: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <input ref={input} type="file" multiple hidden aria-label="Files to attach" onChange={(e) => { onPick([...(e.target.files ?? [])]); e.target.value = ""; }} />
    <button type="button" className="tool" disabled={disabled} aria-label="Attach files" title="Attach pictures, PDFs or files. They go to the provider of your model." onClick={() => input.current?.click()}><Icon name="clip" /></button>
  </>;
}

/** Files that are over the window: dropped on the conversation they are attached; anywhere else nothing happens, and the page isn't left for them. */
export function useDrop(can: boolean, onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false), on = useRef({ can, onFiles });
  on.current = { can, onFiles };
  useEffect(() => {
    let gone: ReturnType<typeof setTimeout>;
    const has = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files"), here = (e: DragEvent) => on.current.can && !!(e.target as HTMLElement).closest?.(".talk");
    const move = (e: DragEvent) => { if (!has(e)) return; e.preventDefault(); const h = here(e); e.dataTransfer!.dropEffect = h ? "copy" : "none"; setOver(h); clearTimeout(gone); gone = setTimeout(() => setOver(false), 400); };
    const drop = (e: DragEvent) => { if (!has(e)) return; e.preventDefault(); setOver(false); if (here(e)) on.current.onFiles([...e.dataTransfer!.files]); };
    addEventListener("dragover", move); addEventListener("drop", drop);
    return () => { clearTimeout(gone); removeEventListener("dragover", move); removeEventListener("drop", drop); };
  }, []);
  return over;
}
