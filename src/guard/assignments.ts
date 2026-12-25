/* Production Guard · stored protection assignments (Phase 10C).
 *
 * Assignments live with the other preferences (localStorage mirror and the
 * native TOML file) and are validated on every load and save: an invalid entry
 * is dropped and a repeated target keeps its strictest level. */

import { getPrefs, setPrefs, subscribePrefs, usePrefs } from "../settings/preferences";
import { assignmentKey, normalizeAssignmentValue, validateProtectionAssignments, type ProtectionAssignment } from "./policy";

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
  const kept = getProtectionAssignments().filter((item) => {
    const itemKey = assignmentKey(item);
    return itemKey !== key && itemKey !== replacedKey;
  });
  setPrefs({ productionGuardAssignments: [...kept, assignment] });
  return { ok: true, assignment };
}

export function removeProtectionAssignment(assignment: ProtectionAssignment): void {
  const key = assignmentKey(assignment);
  setPrefs({ productionGuardAssignments: getProtectionAssignments().filter((item) => assignmentKey(item) !== key) });
}
