/** The app of the Mac, when the page is shown by it (app/main.m): what it asks the page, and what the page asks it. */
export const shell = window as unknown as {
  /** Files with changes that aren't saved. */
  studioUnsaved?: () => number;
  /** Closes the file in front; false when there is none. */
  studioCloseFile?: () => boolean;
  webkit?: { messageHandlers?: { studio?: { postMessage: (what: "connect") => void } } };
};
/** Come in again, with another key; null in a browser. */
export const reconnect = shell.webkit?.messageHandlers?.studio ? () => shell.webkit!.messageHandlers!.studio!.postMessage("connect") : null;
