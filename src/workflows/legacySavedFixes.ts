/**
 * Legacy access to fixes saved by the removed "Remember this fix" feature
 * (removed in Phase 08C at the operator's instruction).
 *
 * The stored data is left exactly where it was: this module only reads
 * `husk.remembered-fixes.v1`, never writes or deletes it. A person can move
 * each fix into Workflows from the Command Center; that stages a normal
 * workflow draft for review, so nothing is saved or run without them.
 */
import { scanForSecrets } from "../ai/contextItems";
import type { Command } from "../command-palette/CommandPalette";
import { stageWorkflowDraft, type WorkflowDraft } from "./draftStore";

export const LEGACY_SAVED_FIXES_KEY = "husk.remembered-fixes.v1";
const MAX_FIXES = 30;
const MAX_BYTES = 64 * 1024;
const MAX_STEPS = 6;
const KINDS = new Set(["dependency", "permission", "test", "port", "git", "network", "unknown"]);
const encoder = new TextEncoder();
const bytes = (value: string) => encoder.encode(value).byteLength;

export type LegacySavedFix = {
  id: string;
  title: string;
  summary: string;
  cwd: string;
  remoteHost: string | null;
  failedCommand: string;
  commands: string[];
  savedAt: number;
};

function text(value: unknown, max: number, allowEmpty = false): value is string {
  return typeof value === "string" && (allowEmpty || Boolean(value.trim())) && bytes(value) <= max;
}
function command(value: unknown): value is string {
  return text(value, 2048) && !/[\x00-\x1f\x7f\u2028\u2029]/.test(value);
}
function timestamp(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value) && value >= 0; }

/** The same checks the feature applied when it read its own storage, including
 *  the secret scan, so nothing it would have hidden is surfaced now. */
function valid(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const fix = value as Record<string, unknown>;
  const commands = fix.commands;
  return text(fix.id, 120) && text(fix.title, 160) && text(fix.summary, 2048, true)
    && text(fix.cwd, 4096) && (fix.remoteHost === null || text(fix.remoteHost, 255))
    && command(fix.failedCommand) && KINDS.has(fix.kind as string)
    && text(fix.errorKey, 100) && /^\d+:[a-f0-9]+:[a-f0-9]+$/.test(fix.errorKey as string)
    && text(fix.errorExcerpt, 2048, true)
    && Array.isArray(commands) && commands.length > 0 && commands.length <= MAX_STEPS
    && commands.every(command) && commands[commands.length - 1] === fix.failedCommand
    && timestamp(fix.failureAt) && timestamp(fix.resolvedAt) && timestamp(fix.savedAt)
    && (fix.failureAt as number) <= (fix.resolvedAt as number) && (fix.resolvedAt as number) <= (fix.savedAt as number)
    && scanForSecrets("Remembered fix", JSON.stringify(value)).length === 0;
}

/** Reject corrupt or oversized storage without exposing or rewriting it. */
export function parseLegacySavedFixes(raw: string | null): LegacySavedFix[] {
  if (!raw || bytes(raw) > MAX_BYTES) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    const payload = parsed as { version?: unknown; fixes?: unknown };
    if (payload.version !== 1 || !Array.isArray(payload.fixes) || payload.fixes.length > MAX_FIXES) return [];
    const seen = new Set<string>();
    const fixes: LegacySavedFix[] = [];
    for (const value of payload.fixes) {
      if (!valid(value)) continue;
      const fix = value as LegacySavedFix;
      if (seen.has(fix.id)) continue;
      seen.add(fix.id);
      fixes.push({
        id: fix.id, title: fix.title, summary: fix.summary, cwd: fix.cwd, remoteHost: fix.remoteHost,
        failedCommand: fix.failedCommand, commands: [...fix.commands], savedAt: fix.savedAt,
      });
    }
    return fixes;
  } catch { return []; }
}

export function readLegacySavedFixes(storage: Pick<Storage, "getItem"> | undefined = typeof window === "undefined" ? undefined : window.localStorage): LegacySavedFix[] {
  try { return parseLegacySavedFixes(storage?.getItem(LEGACY_SAVED_FIXES_KEY) ?? null); }
  catch { return []; }
}

export function legacyFixWorkflowDraft(fix: LegacySavedFix): WorkflowDraft {
  const where = fix.remoteHost ? `SSH ${fix.remoteHost} · ${fix.cwd}` : fix.cwd;
  return {
    name: fix.title,
    description: [fix.summary.trim(), `Moved from a saved fix (${where}).`].filter(Boolean).join(" "),
    steps: [...fix.commands],
    stopOnError: true,
    source: "manual",
  };
}

/** Command Center entries, present only while legacy fixes exist. */
export function legacySavedFixCommands(fixes: LegacySavedFix[] = readLegacySavedFixes()): Command[] {
  return fixes.map((fix) => ({
    id: `legacy-saved-fix:${fix.id}`,
    label: fix.title,
    group: "Saved fixes (legacy)",
    keywords: `saved fix legacy workflow ${fix.failedCommand}`,
    hint: `${fix.commands.length} ${fix.commands.length === 1 ? "step" : "steps"}`,
    primaryLabel: "Review as workflow",
    run: () => stageWorkflowDraft(legacyFixWorkflowDraft(fix)),
  }));
}
