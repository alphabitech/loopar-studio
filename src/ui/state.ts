/** What is open over the screen, and where its buttons are: render() draws it, the keys change it. */
export const state: Record<string, any> & { buttonRegions: any[] } = {
  mode: "list", // list | create (wizard) | confirm
  input: "", // of the wizard
  wizard: null, // { title, steps: [{ key, label, value, validate, default, mask }], idx, onDone }
  confirm: null, // { question, onYes, onNo? }
  message: "",
  messageKind: "info", // info | ok | error
  help: false, // the `?` window is open (../help.ts)
  notice: null, // modal notice: { title, text, kind } (notice.ts)
  // Set by render() on every frame; read by the mouse handler.
  buttonRegions: [], // [{ x1, x2, y, y1?, y2?, action, disabled? }]
  pressed: null, // action of the button under a mouse press (fires on release)
};

/** Button under (x, y). Regions may span several rows (y1..y2). */
export function findButton(x: number, y: number) {
  return state.buttonRegions.find((r) => y >= (r.y1 ?? r.y) && y <= (r.y2 ?? r.y) && x >= r.x1 && x <= r.x2) || null;
}
