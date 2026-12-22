import { useSyncExternalStore } from "react";
import { scanForSecrets } from "../ai/contextItems";
import { getPrefs, subscribePrefs, type ClipboardHistoryMode } from "../settings/preferences";

const LS_KEY = "husk:clipboard-history";
const MAX_ITEMS = 200;

export type ClipItem = {
  id: string;
  text: string;
  createdAt: number;
};

/** Why a copied value was not recorded. Detection is best effort: an empty
 *  result never proves a value is safe, so the user also controls the mode. */
export type ClipSkipReason = "private-marker" | "looks-sensitive" | "history-off";

function mode(): ClipboardHistoryMode {
  try { return getPrefs().clipboardHistory ?? "saved"; } catch { return "saved"; }
}

/** The copy kept in localStorage. Only "saved" mode reads or writes it, and
 *  only the user's explicit actions remove it (never a mode change). */
function readSaved(): ClipItem[] {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      return parsed
        .filter((it): it is ClipItem =>
          typeof it === "object" &&
          it !== null &&
          typeof (it as ClipItem).id === "string" &&
          typeof (it as ClipItem).text === "string" &&
          typeof (it as ClipItem).createdAt === "number"
        )
        .slice(0, MAX_ITEMS);
    }
  } catch {
    // ignore corrupt storage
  }
  return [];
}

let history: ClipItem[] = mode() === "saved" ? readSaved() : [];
const subscribers = new Set<() => void>();

function saveHistory(): void {
  if (mode() !== "saved") return;
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(history));
  } catch {
    // storage full or unavailable
  }
}

function emit() {
  for (const fn of subscribers) fn();
}

// Switching to "saved" brings back what was saved before; switching away
// keeps this launch's items in memory and leaves the saved copy untouched.
let lastMode = mode();
try {
  subscribePrefs(() => {
    const next = mode();
    if (next === lastMode) return;
    const previous = lastMode;
    lastMode = next;
    if (next === "saved" && previous !== "saved") {
      const saved = readSaved();
      const known = new Set(history.map((item) => item.text));
      history = [...history, ...saved.filter((item) => !known.has(item.text))].slice(0, MAX_ITEMS);
      saveHistory();
      emit();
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
  saveHistory();
  emit();
  return null;
}

export function deleteClip(id: string): void {
  history = history.filter((t) => t.id !== id);
  saveHistory();
  emit();
}

/** Clear everything: this launch's items and the saved copy. User action only. */
export function clearClips(): void {
  history = [];
  try { localStorage.removeItem(LS_KEY); } catch { /* unavailable */ }
  emit();
}

/** Items (in memory or saved) that match a known secret pattern. Used to let
 *  the user review and remove them; nothing is removed automatically. */
export function sensitiveClips(): ClipItem[] {
  const byId = new Map<string, ClipItem>();
  for (const item of [...history, ...readSaved()]) {
    if (!byId.has(item.id) && scanForSecrets("", item.text).length) byId.set(item.id, item);
  }
  return [...byId.values()];
}

/** Remove exactly the given items from memory and from the saved copy. */
export function removeClips(ids: Iterable<string>): void {
  const remove = new Set(ids);
  history = history.filter((item) => !remove.has(item.id));
  try {
    const saved = readSaved();
    const kept = saved.filter((item) => !remove.has(item.id));
    if (kept.length !== saved.length) localStorage.setItem(LS_KEY, JSON.stringify(kept));
  } catch { /* unavailable */ }
  saveHistory();
  emit();
}

/** How many items are stored on disk, whatever the current mode. */
export function savedClipCount(): number {
  return readSaved().length;
}

export function getClips(): ClipItem[] {
  return history;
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
