// Local file navigation from editor features (go to definition, references,
// links in hovers). App registers the opener; callers never dispatch window
// events, so a page script cannot drive it.

export interface FilePosition { line: number; column: number }
type Opener = (path: string, position: FilePosition) => void;

let opener: Opener | null = null;

export function registerLocalFileOpener(fn: Opener): () => void {
  opener = fn;
  return () => { if (opener === fn) opener = null; };
}

/** Open a local absolute path at a 1-based position; false when nothing can. */
export function openLocalFileAt(path: string, line = 1, column = 1): boolean {
  if (!opener || typeof path !== "string" || !/^(?:\/|[A-Za-z]:[\\/])/.test(path) || /[\0\r\n]/.test(path)) return false;
  opener(path, {
    line: Number.isSafeInteger(line) && line > 0 ? line : 1,
    column: Number.isSafeInteger(column) && column > 0 ? column : 1,
  });
  return true;
}
