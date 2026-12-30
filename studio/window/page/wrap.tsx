/** Long lines: gone on below, or to the side. One choice for the editor and for what is compared, and it is remembered. */
import { useSyncExternalStore } from "react";
import { Icon } from "./pieces.tsx";

const KEY = "studio.wrap", told = new Set<() => void>();
let on = (() => { try { return localStorage.getItem(KEY) === "true"; } catch { return false; } })();
export function flipWrap() {
  on = !on;
  try { localStorage.setItem(KEY, String(on)); } catch { /* private */ }
  for (const tell of told) tell();
}
export const useWrap = () => useSyncExternalStore((tell) => { told.add(tell); return () => void told.delete(tell); }, () => on);

export function Wrap() {
  const wraps = useWrap();
  return <button className="wrap" aria-pressed={wraps} aria-label="Wrap long lines" title="Wrap long lines (Alt+Z)" onClick={flipWrap}><Icon name="wrap" /></button>;
}
