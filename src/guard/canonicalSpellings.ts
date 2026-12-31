/* Production Guard · every spelling of a local folder (Phase 12 audit).
 *
 * A symbolic link or a macOS firmlink gives a folder a second name, so a
 * folder assigned Production protected can be opened as ~/prod-link and look
 * unassigned. The execution review already compares canonical forms
 * (executionReview.ts canonicalForms). This is the same rule for the checks
 * that decide before anything is reviewed: whether a signed-in CLI may start
 * and whether an AI edit may apply itself.
 *
 * It calls only the read-only guard_canonical_paths (names are resolved; no
 * file is opened), so a window that is not granted terminal commands can use
 * it. */

import { invoke } from "@tauri-apps/api/core";
import { normalizeFolder, type ProtectionAssignment } from "./policy";

const BATCH = 64;
const LIMIT = 256;

/** The canonical form of each absolute path, or null where the system cannot
 *  resolve it (it does not exist), past the limit, or when the request fails. */
async function canonical(paths: readonly string[]): Promise<(string | null)[]> {
  const result: (string | null)[] = paths.map(() => null);
  const requests: Promise<void>[] = [];
  for (let start = 0; start < Math.min(paths.length, LIMIT); start += BATCH) {
    const batch = paths.slice(start, Math.min(start + BATCH, LIMIT));
    requests.push(invoke<unknown>("guard_canonical_paths", { paths: batch }).then((value) => {
      if (!Array.isArray(value) || value.length !== batch.length) return;
      value.forEach((item, index) => { if (typeof item === "string" && item.startsWith("/")) result[start + index] = item; });
    }, () => undefined));
  }
  await Promise.all(requests);
  return result;
}

export type Spellings = {
  /** The assignments, plus each one above Trusted development in its
   *  canonical form when that differs. */
  assignments: ProtectionAssignment[];
  /** For each folder asked about: its canonical form, or null when it cannot
   *  be resolved. */
  folders: (string | null)[];
};

/** Nothing is resolved when no folder is assigned above Trusted development:
 *  no spelling can matter then, and `folders` repeats what was asked. */
export async function canonicalSpellings(folders: readonly string[], assignments: readonly ProtectionAssignment[]): Promise<Spellings> {
  const stricter = assignments.filter((assignment) => assignment.kind === "workspace" && assignment.level !== "trusted" && assignment.value.startsWith("/"));
  if (!stricter.length) return { assignments: [...assignments], folders: [...folders] };
  const answers = await canonical([...folders, ...stricter.map((assignment) => assignment.value)]);
  const extra = stricter.flatMap((assignment, index) => {
    const value = answers[folders.length + index];
    return value && normalizeFolder(value) !== normalizeFolder(assignment.value) ? [{ ...assignment, value: normalizeFolder(value) }] : [];
  });
  return {
    assignments: [...assignments, ...extra],
    folders: folders.map((_, index) => {
      const value = answers[index];
      return value ? normalizeFolder(value) : null;
    }),
  };
}

/** Whether any stricter folder is assigned, so a spelling could matter. */
export function hasStricterFolder(assignments: readonly ProtectionAssignment[]): boolean {
  return assignments.some((assignment) => assignment.kind === "workspace" && assignment.level !== "trusted" && assignment.value.startsWith("/"));
}
