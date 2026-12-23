import { monaco } from "./monacoEnv";
import { getFileState, markSaved, type FileState } from "./dirtyStore";
import { writeFile } from "../fs";
import { sshWriteFile } from "../remote/remoteFs";
import { lspModelSaved } from "../lsp/editorHooks";
import { recordTimelineEvent } from "../timeline/store";

export type UnsavedState = Exclude<FileState, "clean">;

function modelFor(path: string) {
  return monaco.editor.getModels().find((model) => model.uri.scheme === "file" && model.uri.fsPath === path) ?? null;
}

/** What closing `path` now would lose, if anything. A file that could not be
 *  opened is "new" and shows a placeholder, so it counts only once something
 *  was written into it: Save must never write the placeholder to disk. */
export function unsavedStateOf(path: string): UnsavedState | null {
  const state = getFileState(path);
  if (state === "clean") return null;
  if (state === "new") {
    const model = modelFor(path);
    if (!model || model.getAlternativeVersionId() <= 1) return null;
  }
  return state;
}

/** Save an open editor file exactly as Cmd+S does. */
export async function saveEditorFile(path: string, remoteHost?: string | null): Promise<void> {
  const model = modelFor(path);
  if (!model) throw new Error("This file is no longer open in an editor.");
  const savedVersion = model.getAlternativeVersionId();
  const text = model.getValue();
  await (remoteHost ? sshWriteFile(remoteHost, path, text) : writeFile(path, text));
  if (model.isDisposed() || monaco.editor.getModel(model.uri) !== model) return;
  markSaved(path, savedVersion, model.getAlternativeVersionId());
  lspModelSaved(model);
  /* Timeline records the save event — path only, never contents. */
  void recordTimelineEvent("file", `Edited ${path.split("/").pop() || path}`, { path });
}
