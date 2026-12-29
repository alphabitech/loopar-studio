/** Keys, mouse and pasted text (decoded by ui/keys.ts) → what they do (work.ts, loopars.ts). */
import { createDecoder } from "./ui/keys.ts";
import { closeNotice } from "./ui/notice.ts";
import { render } from "./ui/screen.ts";
import { findButton, state } from "./ui/state.ts";
import { quit } from "./ui/term.ts";
import { advanceWizard } from "./ui/wizard.ts";
import { STUDIO_BUTTONS, studioKey, studioState, choose, movePush, pasted, pickApp, scrollStudio, toggleFinding, togglePush } from "./work.ts";
import { moveLog } from "./loopars.ts";

const lower = (ch: string | null) => ch?.toLowerCase() || "";

function cancel() { state.mode = "list"; state.input = ""; state.wizard = null; state.confirm = null; state.message = "cancelled"; state.messageKind = "info"; render(); }
function yes() { const c = state.confirm; state.mode = "list"; state.confirm = null; state.message = ""; render(); return c?.onYes?.(); }

function handleKey(ch: string | null, seq: string): unknown {
  if (ch === "\x03") return quit();
  if (state.notice) { if (seq === "\x1b" || ch === "\r" || ch === " " || lower(ch) === "o") { closeNotice(); render(); } return; }
  if (state.help) { if (seq === "\x1b" || ch === "\r" || ch === " " || ch === "?" || lower(ch) === "q") { state.help = false; render(); } return; }
  if (state.mode === "confirm") return seq === "\x1b" || lower(ch) === "n" ? cancel() : lower(ch) === "y" || ch === "\r" ? yes() : undefined;
  if (state.mode === "create") {
    if (seq === "\x1b") return cancel();
    if (ch === "\r") return advanceWizard();
    if (ch === "\x7f" || ch === "\b") { state.input = [...state.input].slice(0, -1).join(""); return render(); }
    if (ch && ch >= " " && !/[\u0080-\u009f]/.test(ch)) { state.input += ch; return render(); }
    return;
  }
  if (ch === "?" && !(studioState().typing && studioState().input)) { state.help = true; return render(); }
  // A message is of what was done before it.
  if (state.messageKind !== "error" || ch) state.message = "";
  if (!studioKey(ch, seq) && lower(ch) === "q") return quit();
}

function press(action: string): unknown {
  if (action === "notice-ok") { closeNotice(); return render(); }
  if (action === "confirm-yes") return yes();
  if (action === "confirm-no" || action === "modal-cancel") return cancel();
  if (action === "modal-submit") return advanceWizard();
  if (action === "logs-follow") return moveLog(Infinity);
  if (STUDIO_BUTTONS[action]) return STUDIO_BUTTONS[action]!();
  const row = /^(loopar|studio-app|studio-finding|studio-file)-(\d+)$/.exec(action);
  if (!row) return;
  const i = Number(row[2]);
  if (row[1] === "loopar") return i === studioState().at ? pickApp(0) : choose(i);
  if (row[1] === "studio-app") return pickApp(i);
  if (row[1] === "studio-finding") return toggleFinding(i);
  // A click on a file shows it; on the one shown, takes it in or out.
  const at = studioState().push?.cursor ?? 0;
  return i === at ? togglePush(i) : movePush(i - at);
}

function handleMouse(seq: string): unknown {
  const m = seq.match(/^\x1b\[<(\d+);(\d+);(\d+)([Mm])$/);
  if (!m) return;
  const b = Number(m[1]), x = Number(m[2]), y = Number(m[3]);
  const modal = !!state.notice || state.mode !== "list";
  if (state.help && !state.notice) { if (m[4] === "M" && b === 0) { state.help = false; render(); } return; }
  // A button fires when it is let go over itself: a click that slips off cancels.
  if (m[4] === "M" && b === 0) { const btn = findButton(x, y); if (btn && !btn.disabled) { state.pressed = btn.action; render(); } return; }
  if (m[4] === "m" && (b & 3) === 0) {
    const armed = state.pressed;
    state.pressed = null;
    const btn = findButton(x, y);
    if (armed && btn?.action === armed && !btn.disabled) { state.message = ""; press(armed); }
    return render();
  }
  if (!modal && (b === 64 || b === 65)) return scrollStudio(b === 64 ? -3 : 3);
}

function handlePaste(raw: string): unknown {
  const text = raw.replace(/[\r\n\t]+/g, " ").replace(/[\x00-\x1f\x7f-\x9f]/g, "").trim();
  if (!text || state.notice || state.help) return;
  if (state.mode === "create") { state.input += text; return render(); }
  if (state.mode !== "list" || pasted(text)) return;
  state.message = "pasted text ignored: press Enter first, to write"; state.messageKind = "info";
  return render();
}

export const onData = createDecoder((e) => (e.type === "mouse" ? handleMouse(e.seq) : e.type === "paste" ? handlePaste(e.text) : handleKey(e.ch, e.seq)));
