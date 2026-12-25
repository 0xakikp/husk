/* Production Guard · AI edit auto-apply (Phase 10C).
 *
 * Auto-apply is automation that writes files, so it follows the policy: it
 * works only where the workspace and every file it would write are Trusted
 * development. A Production protected or Reviewed execution folder sends every
 * edit to review. Infrastructure, CI, hook and credential files never
 * auto-apply under any permission (subscriptionAutoApplySafety.ts). */

import { getProtectionAssignments } from "./assignments";
import { normalizeFolder, PROTECTION_LEVEL_LABEL, resolveProtection, type ProtectionAssignment, type ProtectionLevel } from "./policy";
import { resolveLocalPath } from "./executionTarget";

export type AutoApplyPolicy = { allowed: boolean; level: ProtectionLevel; reason: string | null };

/** `paths` may be absolute or relative to the workspace. */
export function autoApplyPolicy(workspaceRoot: string | null | undefined, paths: readonly string[] = [], assignments: readonly ProtectionAssignment[] = getProtectionAssignments()): AutoApplyPolicy {
  const root = typeof workspaceRoot === "string" && workspaceRoot.trim().startsWith("/") ? normalizeFolder(workspaceRoot) : null;
  if (!root) return { allowed: false, level: "reviewed", reason: "Auto-apply needs a local workspace folder." };
  const absolute = paths.map((path) => resolveLocalPath(root, path, null)).filter((path): path is string => path !== null);
  // The workspace and every file count; the strictest wins, so a file in a
  // stricter subfolder of a trusted workspace goes to review.
  const { level } = resolveProtection({ location: { kind: "local", folder: root }, components: [], paths: absolute }, assignments);
  if (level === "trusted") return { allowed: true, level, reason: null };
  return { allowed: false, level, reason: `${PROTECTION_LEVEL_LABEL[level]}: Production Guard sends every edit here to review.` };
}
