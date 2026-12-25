import { HugeiconsIcon } from "@hugeicons/react";
import { CheckmarkCircle02Icon, SecurityCheckIcon, SecurityLockIcon } from "@hugeicons/core-free-icons";
import { PROTECTION_LEVEL_LABEL, type ProtectionLevel } from "./policy";

/* Production Guard · the level, always written out; the icon and colour only
 * reinforce it. Kept apart from the review so Settings can show it without
 * importing anything that reads a terminal. */

const LEVEL_ICON: Readonly<Record<ProtectionLevel, typeof SecurityLockIcon>> = {
  protected: SecurityLockIcon,
  reviewed: SecurityCheckIcon,
  trusted: CheckmarkCircle02Icon,
};

export function ProtectionLevelBadge({ level }: { level: ProtectionLevel }) {
  return (
    <span className={`guard-level is-${level}`}>
      <HugeiconsIcon icon={LEVEL_ICON[level]} size={11} strokeWidth={1.9} aria-hidden="true" />
      {PROTECTION_LEVEL_LABEL[level]}
    </span>
  );
}
