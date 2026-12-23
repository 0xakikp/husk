import { useSyncExternalStore } from "react";
import { getFileState } from "./dirtyStore";
import type { UnsavedState } from "./unsavedFiles";
import { toast } from "../toast";

/** Closing editor tabs that hold unsaved text asks first (Save, Don't save,
 *  Cancel). One question at a time; Cancel is the safe default. */
export type UnsavedFile = Readonly<{ path: string; name: string; state: UnsavedState }>;
export type UnsavedChoice = "save" | "discard" | "cancel";
type Pending = { files: readonly UnsavedFile[]; resolve: (choice: UnsavedChoice) => void };

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };

/** A second request while one is open is cancelled, never queued. */
export function confirmUnsavedClose(files: readonly UnsavedFile[]): Promise<UnsavedChoice> {
  if (pending) return Promise.resolve("cancel");
  return new Promise((resolve) => {
    pending = { files, resolve: (choice) => { pending = null; emit(); resolve(choice); } };
    emit();
  });
}

export function useUnsavedClose(): Pending | null {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => pending);
}

export const UNSAVED_DETAIL: Record<UnsavedState, string> = {
  modified: "Changed since it was last saved.",
  new: "Not saved to disk yet.",
  deleted: "Deleted on disk. Its text is only in this editor.",
};

/** Whether an editor tab may close now. Unsaved text asks first: Save writes
 *  it (a failed save keeps the tab open), Don't save lets it go, Cancel keeps
 *  the tab. Monaco is loaded only when the file is marked unsaved, which
 *  means an editor already loaded it. */
export async function readyToClose(file: Readonly<{ path: string; name: string; remoteHost?: string | null }>): Promise<boolean> {
  if (getFileState(file.path) === "clean") return true;
  const { unsavedStateOf, saveEditorFile } = await import("./unsavedFiles");
  const state = unsavedStateOf(file.path);
  if (!state) return true;
  const choice = await confirmUnsavedClose([{ path: file.path, name: file.name, state }]);
  if (choice === "cancel") return false;
  if (choice === "save") {
    try { await saveEditorFile(file.path, file.remoteHost); }
    catch (error) {
      toast({ title: "Failed to save file", message: String(error), variant: "error" });
      return false;
    }
  }
  return true;
}
