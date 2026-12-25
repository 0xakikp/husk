/* Production Guard · stored protection assignments (Phase 10C).
 *
 * Assignments live with the other preferences (localStorage mirror and the
 * native TOML file) and are validated on every load and save: an invalid entry
 * is dropped and a repeated target keeps its strictest level. */

import { getPrefs, setPrefs, subscribePrefs, usePrefs } from "../settings/preferences";
import { assignmentKey, MAX_PROTECTION_ASSIGNMENTS, normalizeAssignmentValue, validateProtectionAssignments, type ProtectionAssignment } from "./policy";

export function getProtectionAssignments(): ProtectionAssignment[] {
  return listOrEmpty(getPrefs().productionGuardAssignments);
}

export function useProtectionAssignments(): ProtectionAssignment[] {
  return listOrEmpty(usePrefs().productionGuardAssignments);
}

/* Preferences are validated on load; this only guards a partial object. */
const listOrEmpty = (value: ProtectionAssignment[] | undefined): ProtectionAssignment[] => Array.isArray(value) ? value : [];

export function subscribeProtectionAssignments(listener: () => void): () => void {
  return subscribePrefs(listener);
}

export type AssignmentSaveResult = { ok: true; assignment: ProtectionAssignment } | { ok: false; error: string };

/** Add an assignment, or change the one for the same target. `replacing`
 *  names the entry being edited when its target itself changed. */
export function saveProtectionAssignment(candidate: ProtectionAssignment, replacing?: ProtectionAssignment): AssignmentSaveResult {
  const [assignment] = validateProtectionAssignments([candidate]);
  if (!assignment) {
    const value = normalizeAssignmentValue(candidate.kind, candidate.value);
    return { ok: false, error: value === null
      ? candidate.kind === "workspace" ? "Enter an absolute folder path, such as /srv/app." : "Enter the exact name, without control characters."
      : "Choose what kind of target this is." };
  }
  const key = assignmentKey(assignment);
  const replacedKey = replacing ? assignmentKey(replacing) : null;
  // An edited entry keeps its place in the list; a new one goes last.
  const next: ProtectionAssignment[] = [];
  let placed = false;
  for (const item of getProtectionAssignments()) {
    const itemKey = assignmentKey(item);
    if (itemKey !== key && itemKey !== replacedKey) next.push(item);
    else if (!placed) { next.push(assignment); placed = true; }
  }
  if (!placed) {
    if (next.length >= MAX_PROTECTION_ASSIGNMENTS) return { ok: false, error: `You can assign up to ${MAX_PROTECTION_ASSIGNMENTS} targets. Remove one before adding another.` };
    next.push(assignment);
  }
  setPrefs({ productionGuardAssignments: next });
  return { ok: true, assignment };
}

export function removeProtectionAssignment(assignment: ProtectionAssignment): void {
  const key = assignmentKey(assignment);
  setPrefs({ productionGuardAssignments: getProtectionAssignments().filter((item) => assignmentKey(item) !== key) });
}
