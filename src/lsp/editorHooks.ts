// The editor's only entry into language servers. Lazy: the language-server
// code loads on first use, and only inside the native shell (never in tests
// or a plain browser), so the editor works the same without it.

import type * as Monaco from "monaco-editor";

type Service = typeof import("./service");
let loading: Promise<Service | null> | null = null;

export function languageServersAvailable(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function service(): Promise<Service | null> {
  if (!languageServersAvailable()) return Promise.resolve(null);
  loading ??= import("./service").catch(() => null);
  return loading;
}

/** The editor is showing `model` for the tab at `path` (null: nothing). */
export function lspModelShown(model: Monaco.editor.ITextModel | null, path: string | null, remote: boolean): void {
  void service().then((s) => s?.modelShown(model, path, remote)).catch(() => {});
}

/** `model` was just saved to disk. */
export function lspModelSaved(model: Monaco.editor.ITextModel): void {
  void service().then((s) => s?.modelSaved(model)).catch(() => {});
}

// Whether the status bar has a language-server segment to show, so it can
// keep "no empty chrome" without loading the service.
let statusVisible = false;
const visibility = new Set<() => void>();
export function setLspStatusVisible(visible: boolean) {
  if (visible === statusVisible) return;
  statusVisible = visible;
  for (const listener of visibility) listener();
}
export function lspStatusVisible() { return statusVisible; }
export function subscribeLspStatusVisible(listener: () => void): () => void {
  visibility.add(listener);
  return () => { visibility.delete(listener); };
}
