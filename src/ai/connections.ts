import { getPrefs, setPrefs } from "../settings/preferences";

/** Connections enable state (Settings → Connections). Local only: turning a
 *  connection off hides it from model pickers; it never signs out, revokes a
 *  session or edits that tool's own configuration. */
export function connectionEnabled(id: string): boolean {
  try { return !getPrefs().disabledConnections.includes(id); } catch { return true; }
}

export function setConnectionEnabled(id: string, enabled: boolean): void {
  const current = getPrefs().disabledConnections;
  const next = enabled ? current.filter((value) => value !== id) : [...new Set([...current, id])];
  setPrefs({ disabledConnections: next });
}
