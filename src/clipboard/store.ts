import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { scanForSecrets } from "../ai/contextItems";
import { getPrefs, subscribePrefs, type ClipboardHistoryMode } from "../settings/preferences";

/** Versions before 08B kept saved history here in plaintext. It is read only
 *  to migrate it, and removed only after the encrypted copy is verified. */
const LEGACY_KEY = "husk:clipboard-history";
const MAX_ITEMS = 200;

export type ClipItem = {
  id: string;
  text: string;
  createdAt: number;
};

/** Why a copied value was not recorded. Detection is best effort: an empty
 *  result never proves a value is safe, so the user also controls the mode. */
export type ClipSkipReason = "private-marker" | "looks-sensitive" | "history-off";

/* ── Encrypted storage (src-tauri/src/clipboard_vault.rs) ──────────────────
   Saved history is sealed with AES-256-GCM; the key lives only in the OS
   keychain. If secure storage is unavailable, Saved behaves like This launch
   (memory only) and says why. It never falls back to plaintext. */

export type VaultStatus = { available: boolean; reason: string | null; exists: boolean };
export type ClipVaultBackend = {
  status(): Promise<VaultStatus>;
  read(): Promise<string | null>;
  write(json: string): Promise<void>;
  clear(): Promise<void>;
};

const tauriBackend: ClipVaultBackend = {
  status: () => invoke<VaultStatus>("clipboard_vault_status"),
  read: () => invoke<string | null>("clipboard_vault_read"),
  write: (json) => invoke<void>("clipboard_vault_write", { json }),
  clear: () => invoke<void>("clipboard_vault_clear"),
};
let backend: ClipVaultBackend = tauriBackend;

export type ClipVaultState = {
  phase: "idle" | "loading" | "ready" | "unavailable";
  /** Shown to the user when encrypted history cannot be used. */
  reason: string | null;
  /** Plaintext items from an earlier version that are not yet migrated. */
  legacyCount: number;
  /** A migration or write problem the user should know about. */
  problem: string | null;
  /** An encrypted file exists that could not be opened (its items are unknown). */
  locked: boolean;
};

function mode(): ClipboardHistoryMode {
  try { return getPrefs().clipboardHistory ?? "saved"; } catch { return "saved"; }
}

function parseItems(raw: string | null): ClipItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((it): it is ClipItem =>
      typeof it === "object" && it !== null
      && typeof (it as ClipItem).id === "string"
      && typeof (it as ClipItem).text === "string"
      && typeof (it as ClipItem).createdAt === "number");
  } catch {
    return [];
  }
}

function readLegacy(): ClipItem[] {
  try { return parseItems(localStorage.getItem(LEGACY_KEY)); } catch { return []; }
}

/** Newest first, one entry per id and per text, capped. */
function merge(...lists: ClipItem[][]): ClipItem[] {
  const ids = new Set<string>(); const texts = new Set<string>(); const out: ClipItem[] = [];
  for (const item of lists.flat().sort((a, b) => b.createdAt - a.createdAt)) {
    if (ids.has(item.id) || texts.has(item.text)) continue;
    ids.add(item.id); texts.add(item.text); out.push(item);
  }
  return out.slice(0, MAX_ITEMS);
}

/* ── Several windows (Phase 12 audit) ──────────────────────────────────────
   Each Glyph window runs its own copy of this module: the main window records
   copies, and Settings can clear or remove them. A removal is kept here as a
   tombstone (item ids, and a mark for the latest Clear; never text). Every
   window applies it to what it holds when told (the storage event), and every
   write applies it and keeps what the file already holds, so no window's
   older list brings back what another removed or drops what another added. */
const REMOVED_KEY = "glyph.clipboard.removed.v1";
const MAX_REMOVED = 1000;
type Removed = { clear: string | null; ids: string[] };

function readRemoved(): Removed {
  try {
    const parsed = JSON.parse(localStorage.getItem(REMOVED_KEY) ?? "null") as Partial<Removed> | null;
    return {
      clear: typeof parsed?.clear === "string" ? parsed.clear : null,
      ids: Array.isArray(parsed?.ids) ? parsed.ids.filter((id): id is string => typeof id === "string") : [],
    };
  } catch {
    return { clear: null, ids: [] };
  }
}

/** The Clear this window has applied (it starts with the latest one). */
let appliedClear = readRemoved().clear;

function recordRemoved(ids: Iterable<string>, clear = false): void {
  const current = readRemoved();
  const known = new Set(current.ids);
  const added = [...new Set(ids)].filter((id) => !known.has(id));
  if (!added.length && !clear) return;
  const next: Removed = {
    clear: clear ? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}` : current.clear,
    ids: [...added, ...current.ids].slice(0, MAX_REMOVED),
  };
  if (clear) appliedClear = next.clear;
  try { localStorage.setItem(REMOVED_KEY, JSON.stringify(next)); } catch { /* unavailable: this window still applies it */ }
}

function withoutRemoved(items: ClipItem[], removed: Removed = readRemoved()): ClipItem[] {
  if (!removed.ids.length) return items;
  const ids = new Set(removed.ids);
  return items.filter((item) => !ids.has(item.id));
}

let history: ClipItem[] = [];
/** What the encrypted file holds, whatever the current mode. */
let saved: ClipItem[] = [];
let vault: ClipVaultState = { phase: "idle", reason: null, legacyCount: 0, problem: null, locked: false };
const subscribers = new Set<() => void>();
const vaultSubscribers = new Set<() => void>();

function emit() { for (const fn of subscribers) fn(); }
function setVault(patch: Partial<ClipVaultState>) {
  vault = { ...vault, ...patch };
  for (const fn of vaultSubscribers) fn();
}

/* Writes are serialized so the file always ends with the latest list. */
let writeProblem = false;
let writing: Promise<void> = Promise.resolve();
function persist(): Promise<void> {
  if (mode() !== "saved" || vault.phase !== "ready") return writing;
  writing = writing.then(async () => {
    try {
      // What another window wrote stays; what any window removed stays gone.
      const stored = await backend.read().then(parseItems, () => saved);
      const snapshot = withoutRemoved(merge(history, stored));
      await backend.write(JSON.stringify(snapshot));
      saved = snapshot;
      if (writeProblem) { writeProblem = false; setVault({ problem: null }); }
    } catch (error) {
      // A migration problem matters more (it explains kept plaintext); keep it.
      if (!vault.problem || writeProblem) {
        writeProblem = true;
        setVault({ problem: `Could not save encrypted clipboard history: ${String(error)}` });
      }
    }
  });
  return writing;
}

/** Move plaintext items into the encrypted file. Idempotent: merging by id
 *  makes a re-run after an interruption harmless, and the plaintext copy is
 *  removed only after reading the file back shows every item intact. */
async function migrateLegacy(current: ClipItem[]): Promise<ClipItem[]> {
  const legacy = readLegacy();
  if (!legacy.length) { setVault({ legacyCount: 0 }); return current; }
  const merged = merge(current, legacy);
  await backend.write(JSON.stringify(merged));
  const verified = parseItems(await backend.read());
  // Integrity: the file must read back as exactly what was written. Legacy
  // items absent from `merged` are only exact-text duplicates of newer items.
  const intact = verified.length === merged.length
    && merged.every((item, index) => verified[index]?.id === item.id && verified[index]?.text === item.text);
  const covered = legacy.every((item) => verified.some((kept) => kept.id === item.id || kept.text === item.text));
  if (!intact || !covered) {
    setVault({ legacyCount: legacy.length, problem: "Older clipboard history could not be verified after encryption, so its unencrypted copy was kept. Try again later." });
    return verified.length ? verified : current;
  }
  try { localStorage.removeItem(LEGACY_KEY); } catch { /* still verified; next run retries */ }
  setVault({ legacyCount: 0 });
  return verified;
}

let hydrating: Promise<void> | null = null;
/** Open the encrypted history (and migrate plaintext) when it is needed:
 *  Saved mode, or plaintext left by an earlier version. Never touches the
 *  keychain otherwise. Safe to call again (Retry). */
export function hydrateClipVault(): Promise<void> {
  if (hydrating) return hydrating;
  const legacy = readLegacy();
  setVault({ legacyCount: legacy.length });
  if (mode() !== "saved" && !legacy.length) return Promise.resolve();
  setVault({ phase: "loading", reason: null });
  hydrating = (async () => {
    try {
      const status = await backend.status();
      if (!status.available) {
        setVault({ phase: "unavailable", reason: status.reason ?? "Secure storage is unavailable.", locked: status.exists });
        return;
      }
      let stored = parseItems(await backend.read());
      try {
        stored = await migrateLegacy(stored);
      } catch (error) {
        setVault({ problem: `Older clipboard history was not migrated and stays where it was: ${String(error)}` });
      }
      const kept = withoutRemoved(stored);
      saved = kept;
      setVault({ phase: "ready", reason: null, locked: false });
      if (mode() === "saved") {
        // Items copied while the vault was opening stay, newest first; the
        // file is rewritten only when there are such items, or when it still
        // holds one that another window removed.
        const copiedWhileOpening = history.length > 0;
        history = withoutRemoved(merge(history, kept));
        emit();
        if (copiedWhileOpening || kept.length !== stored.length) await persist();
      }
    } catch (error) {
      setVault({ phase: "unavailable", reason: `Encrypted clipboard history could not be opened: ${String(error)}`, locked: true });
    } finally {
      hydrating = null;
    }
  })();
  return hydrating;
}

// Switching to "saved" brings back what was saved before; switching away
// keeps this launch's items in memory and leaves the saved file untouched.
let lastMode = mode();
try {
  subscribePrefs(() => {
    const next = mode();
    if (next === lastMode) return;
    const previous = lastMode;
    lastMode = next;
    if (next === "saved" && previous !== "saved") {
      if (vault.phase === "ready") {
        history = merge(history, saved);
        emit();
        void persist();
      } else {
        void hydrateClipVault();
      }
    }
  });
} catch {
  // Preference store unavailable (isolated tests).
}

/** Record a copied value unless history is off, the copying app marked it
 *  private, or it matches a known secret pattern. Returns why it was skipped. */
export function pushClip(text: string, opts: { private?: boolean } = {}): ClipSkipReason | null {
  if (!text || !text.trim()) return null;
  if (mode() === "off") return "history-off";
  if (opts.private) return "private-marker";
  const trimmed = text.trim();
  if (scanForSecrets("", trimmed).length) return "looks-sensitive";
  if (history[0]?.text === trimmed) return null;
  const item: ClipItem = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    text: trimmed,
    createdAt: Date.now(),
  };
  history = [item, ...history.filter((t) => t.text !== trimmed)].slice(0, MAX_ITEMS);
  void persist();
  emit();
  return null;
}

export function deleteClip(id: string): void {
  recordRemoved([id]);
  history = history.filter((t) => t.id !== id);
  void persist();
  emit();
}

/** Clear everything: this launch's items, the encrypted file and any older
 *  plaintext copy. User action only (the UI confirms first). */
export async function clearClips(): Promise<void> {
  recordRemoved([...history, ...saved].map((item) => item.id), true);
  history = [];
  saved = [];
  emit();
  try { localStorage.removeItem(LEGACY_KEY); } catch { /* unavailable */ }
  setVault({ legacyCount: 0 });
  await writing;
  try { await backend.clear(); } catch (error) { setVault({ problem: `Could not delete the saved history file: ${String(error)}` }); }
}

/** Items (in memory, saved or still in plaintext) that match a known secret
 *  pattern. Used to let the user review them; nothing is removed automatically. */
export function sensitiveClips(): ClipItem[] {
  const byId = new Map<string, ClipItem>();
  for (const item of [...history, ...saved, ...readLegacy()]) {
    if (!byId.has(item.id) && scanForSecrets("", item.text).length) byId.set(item.id, item);
  }
  return [...byId.values()];
}

/** Remove exactly the given items from memory, the encrypted file and any
 *  plaintext copy. */
export async function removeClips(ids: Iterable<string>): Promise<void> {
  const remove = new Set(ids);
  recordRemoved(remove);
  history = history.filter((item) => !remove.has(item.id));
  const keptSaved = saved.filter((item) => !remove.has(item.id));
  try {
    const legacy = readLegacy();
    const kept = legacy.filter((item) => !remove.has(item.id));
    if (kept.length !== legacy.length) {
      if (kept.length) localStorage.setItem(LEGACY_KEY, JSON.stringify(kept)); else localStorage.removeItem(LEGACY_KEY);
      setVault({ legacyCount: kept.length });
    }
  } catch { /* unavailable */ }
  emit();
  if (keptSaved.length !== saved.length && vault.phase === "ready") {
    if (mode() === "saved") await persist();
    else {
      writing = writing.then(async () => {
        try {
          const stored = withoutRemoved(await backend.read().then(parseItems, () => keptSaved));
          await backend.write(JSON.stringify(stored));
          saved = stored;
        } catch (error) {
          setVault({ problem: `Could not remove items from the saved history file: ${String(error)}` });
        }
      });
      await writing;
    }
  }
}

/** What another window removed or cleared (its tombstone changed): drop it
 *  here too, and rewrite the file when this window's list held any of it, in
 *  case a write from here brought it back meanwhile. */
function applyRemovedElsewhere(): void {
  const removed = readRemoved();
  let changed = false;
  if (removed.clear !== null && removed.clear !== appliedClear) {
    appliedClear = removed.clear;
    // Whatever this window still holds is older than that Clear.
    recordRemoved([...history, ...saved].map((item) => item.id));
    changed = history.length > 0 || saved.length > 0;
    history = [];
    saved = [];
  }
  const keptHistory = withoutRemoved(history);
  const keptSaved = withoutRemoved(saved);
  if (keptHistory.length !== history.length || keptSaved.length !== saved.length) changed = true;
  history = keptHistory;
  saved = keptSaved;
  if (!changed) return;
  emit();
  void persist();
}

try {
  window.addEventListener("storage", (event) => {
    if (event.key === REMOVED_KEY) applyRemovedElsewhere();
  });
} catch {
  // No window (isolated tests).
}

/** How many items are stored on disk (encrypted or older plaintext). */
export function savedClipCount(): number {
  return merge(saved, readLegacy()).length;
}

export function getClips(): ClipItem[] {
  return history;
}

export function getClipVault(): ClipVaultState {
  return vault;
}

export function useClipHistory(): ClipItem[] {
  return useSyncExternalStore(
    (fn) => {
      subscribers.add(fn);
      return () => subscribers.delete(fn);
    },
    () => history,
  );
}

export function useClipVault(): ClipVaultState {
  return useSyncExternalStore(
    (fn) => { vaultSubscribers.add(fn); return () => vaultSubscribers.delete(fn); },
    () => vault,
  );
}

/** Tests only: replace the native vault. */
export function setClipVaultBackendForTests(next: ClipVaultBackend): void {
  backend = next;
}

/** Wait for pending opens and writes (tests and shutdown). */
export async function settleClipVault(): Promise<void> {
  await (hydrating ?? Promise.resolve());
  await writing;
}

// Open the vault at startup when it is needed; tests drive it explicitly.
if (!import.meta.env?.VITEST) void hydrateClipVault();
