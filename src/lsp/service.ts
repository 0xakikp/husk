// The language-server service for the main window: one manager, one Monaco
// bridge, the review flow and Settings wiring. Loaded lazily by the editor
// (editorHooks.ts), only inside the native shell.

import type * as Monaco from "monaco-editor";
import { watchRepositoryChanges } from "../editor/fileChanges";
import { readFileScoped } from "../fs";
import { getPrefs, subscribePrefs } from "../settings/preferences";
import { toast } from "../toast";
import { MonacoLanguageBridge } from "./bridge";
import { reviewChangeset, type ChangesetDeps } from "./changeset";
import type { NativeBridge } from "./client";
import { LanguageServerManager } from "./manager";
import { TRUST_CHANGED, resetNative, resolveCommands, setTrust, tauriNativeBridge, tauriTrust } from "./native";
import { validateLanguageServerSettings } from "./registry";
import { setLspStatusVisible } from "./editorHooks";

const PREVIEW_MAX_BYTES = 2 * 1024 * 1024;

export interface LanguageService {
  manager: LanguageServerManager;
  bridge: MonacoLanguageBridge;
  changeset: ChangesetDeps;
  /** Native confirmation, then start servers for open files inside it. */
  trustFolder(root: string): Promise<string | null>;
  untrustFolder(root: string): Promise<void>;
  /** Messages from servers and the bridge, newest last (for Settings). */
  log: string[];
}

let instance: LanguageService | null = null;

function create(): LanguageService {
  // A reload must not inherit servers from the previous page: end them
  // first, and hold every start until that has happened.
  const reset = resetNative().catch(() => 0);
  const tauri = tauriNativeBridge();
  const native: NativeBridge = {
    start: async (...args) => { await reset; return tauri.start(...args); },
    send: tauri.send,
    stop: tauri.stop,
  };
  const log: string[] = [];
  const pushLog = (line: string) => { log.push(line.slice(0, 500)); if (log.length > 200) log.splice(0, log.length - 200); };
  let bridge: MonacoLanguageBridge | null = null;
  const manager = new LanguageServerManager({
    native,
    trust: tauriTrust,
    resolve: (commands, root) => resolveCommands(commands, root),
    settings: () => getPrefs().languageServers,
    onDiagnostics: (client, params) => bridge?.onDiagnostics(client, params),
    onApplyEdit: (client, params) => bridge ? bridge.onApplyEdit(client, params) : Promise.resolve({ applied: false, failureReason: "Not ready." }),
    onReady: (client) => bridge?.onReady(client),
    onEnded: (client) => bridge?.onEnded(client),
    onRefresh: (client) => bridge?.onRefresh(client),
  });
  // A folder was taken out of trust elsewhere (a pull request checkout).
  window.addEventListener(TRUST_CHANGED, () => manager.refresh());
  const changeset: ChangesetDeps = {
    manager,
    isRemote: (model) => bridge?.isRemote(model) ?? false,
    notify: (title, message, variant, undo) => {
      toast({ title, message, variant, duration: undo ? 12_000 : 6_000, ...(undo ? { action: { label: "Undo", onClick: undo } } : {}) });
    },
  };
  bridge = new MonacoLanguageBridge({
    manager,
    review: (request) => reviewChangeset(request, changeset),
    readPreview: (path, root) => readFileScoped(path, root, PREVIEW_MAX_BYTES),
    notify: (message, variant = "info") => toast({ title: "Language server", message, variant }),
    log: pushLog,
  });
  const ready = bridge;
  // A checkout, pull or worktree switch changes files under every server:
  // edits computed before it must not be applied.
  watchRepositoryChanges(() => manager.invalidateEdits());
  let settings = JSON.stringify(validateLanguageServerSettings(getPrefs().languageServers));
  subscribePrefs(() => {
    const next = JSON.stringify(validateLanguageServerSettings(getPrefs().languageServers));
    if (next === settings) return;
    settings = next;
    // Servers now switched off or launched differently stop; open files then
    // attach to whatever applies now.
    void manager.applySettings().then(() => ready.retryAll());
    setLspStatusVisible(!!active && !active.remote && !!manager.adapterFor(active.path));
  });
  return {
    manager,
    bridge: ready,
    changeset,
    log,
    async trustFolder(root) {
      const canonical = await setTrust(root, true).catch((error) => {
        if (!/Not trusted/.test(String(error))) toast({ title: "Could not trust folder", message: String(error), variant: "error" });
        return null;
      });
      if (!canonical) return null;
      manager.refresh();
      ready.retryAll();
      return canonical;
    },
    async untrustFolder(root) {
      const canonical = await setTrust(root, false);
      await manager.stopWithin(canonical);
    },
  };
}

export function languageService(): LanguageService {
  instance ??= create();
  return instance;
}

// The document the editor shows now, for the status bar.
export interface ActiveDocument { model: Monaco.editor.ITextModel; path: string; remote: boolean }
let active: ActiveDocument | null = null;
const activeListeners = new Set<() => void>();
export function activeDocument() { return active; }
export function subscribeActiveDocument(listener: () => void): () => void {
  activeListeners.add(listener);
  return () => { activeListeners.delete(listener); };
}

export function modelShown(model: Monaco.editor.ITextModel | null, path: string | null, remote: boolean) {
  const service = languageService();
  active = model && path ? { model, path, remote } : null;
  setLspStatusVisible(!!active && !remote && !!service.manager.adapterFor(active.path));
  for (const listener of activeListeners) { try { listener(); } catch { /* listener bug */ } }
  if (model && path) service.bridge.attach(model, path, remote);
}

export function modelSaved(model: Monaco.editor.ITextModel) {
  languageService().bridge.saved(model);
}
