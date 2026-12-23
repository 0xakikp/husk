import { useEffect, useRef, useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { HugeiconsIcon } from "@hugeicons/react";
import "./terminalControls.css";
import "./FailureStrip.css";
import { Cancel01Icon, Copy01Icon, RepeatIcon, SparklesIcon } from "@hugeicons/core-free-icons";

import {
  FAILURE_KIND_LABEL,
  clearFailure,
  expandFailure,
  useFailure,
} from "./failureStore";
import { setPendingRunAttachment } from "../ai/terminalContext";
import { openComposer } from "../ai/bubbleStore";
import { toast } from "../toast";
import { retryFailure } from "./retryFailure";
import { getSessionHandle } from "./registry";

const INVESTIGATE_PROMPT = "Help me investigate this command failure. What went wrong, and what is the smallest safe next step?";
const LEAVE_MS = 140;

function commandLabel(command: string): string {
  const compact = command.trim().replace(/\s+/g, " ");
  if (!compact) return "command";
  return compact.length > 60 ? `${compact.slice(0, 59)}…` : compact;
}

const sentence = (text: string) => text ? text[0].toUpperCase() + text.slice(1) : text;

function reducedMotion(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Command failure notification (Phase 08C refinement). Belongs to one pane,
 * sits between it and the status bar, and appears only after a completed
 * command exited non-zero, using the existing failure store and lifecycle.
 *
 * - Investigate is the one AI action: it opens Ask Glyph with the command and
 *   output attached and a drafted question. Nothing is sent until the person
 *   reviews it and presses Enter. (The former Explain button sent the output
 *   to the provider on click, and overlapped Ask AI; both are folded in here.)
 * - Retry keeps every safeguard in retryFailure (prompt readiness, scope).
 * - It never takes focus; dismissing returns focus to the terminal.
 * - Nothing is written into the terminal's own output.
 */
export function FailureStrip({ leafId }: { leafId: number | null }) {
  const entry = useFailure(leafId);
  const retryLocks = useRef(new Set<number>());
  const [retrying, setRetrying] = useState<ReadonlySet<number>>(() => new Set());
  const [leaving, setLeaving] = useState(false);
  const leaveTimer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);
  // A new failure in the same pane always enters fresh.
  const at = entry?.record.at;
  useEffect(() => { setLeaving(false); }, [at]);
  if (!entry || leafId == null) return null;
  const { record, collapsed } = entry;
  const kindLabel = sentence(FAILURE_KIND_LABEL[record.kind]);
  const exit = record.exitCode == null ? "Failed" : `Exit ${record.exitCode}`;

  const investigate = () => {
    setPendingRunAttachment({
      command: record.command,
      output: record.output,
      exitCode: record.exitCode,
      at: record.at,
    });
    openComposer(INVESTIGATE_PROMPT);
    /* Every open composer attaches a copy; the slot has done its job once
       they've had a render cycle to read it. */
    window.setTimeout(() => setPendingRunAttachment(null), 800);
  };

  const copyError = () => {
    const text = `$ ${record.command}\n${record.output}`.trim();
    void writeText(text)
      .then(() => toast({ title: "Error copied", variant: "info" }))
      .catch(() => toast({ title: "Could not copy", variant: "error" }));
  };

  /* Retry is always an explicit click. Glyph never retries on its own. */
  const retry = async () => {
    if (retryLocks.current.has(leafId) || !record.command.trim()) return;
    retryLocks.current.add(leafId);
    setRetrying(new Set(retryLocks.current));
    try {
      await retryFailure(leafId, record);
    } catch (error) {
      toast({
        title: "Could not retry command",
        message: error instanceof Error ? error.message : String(error),
        variant: "error",
      });
    } finally {
      retryLocks.current.delete(leafId);
      setRetrying(new Set(retryLocks.current));
    }
  };

  const dismiss = () => {
    const done = () => {
      clearFailure(leafId);
      getSessionHandle(leafId)?.focus();
    };
    if (reducedMotion()) { done(); return; }
    setLeaving(true);
    leaveTimer.current = window.setTimeout(done, LEAVE_MS);
  };

  if (collapsed) {
    return (
      <button
        type="button"
        className="failure-note failure-note--collapsed"
        onClick={() => expandFailure(leafId)}
        title={`${commandLabel(record.command)} failed. Show actions`}
      >
        <span className="failure-note__dot" aria-hidden="true" />
        <span>Last command failed</span>
      </button>
    );
  }

  const busy = retrying.has(leafId);
  return (
    <div
      className="failure-note terminal-action-strip"
      data-leaving={leaving ? "true" : undefined}
      role="status"
      aria-label={`${commandLabel(record.command)} failed, ${exit.toLowerCase()}`}
    >
      <span className="failure-note__dot" aria-hidden="true" />
      <code className="failure-note__command" title={record.command}>{commandLabel(record.command)}</code>
      <span className="failure-note__exit">{exit}</span>
      {kindLabel && <span className="failure-note__chip">{kindLabel}</span>}
      {record.sensitive && (
        <span className="failure-note__chip failure-note__chip--warn" title="The output may contain credentials. Review the attachment before sending it to AI.">
          Possible secrets
        </span>
      )}

      <div className="failure-note__actions">
        <button type="button" className="failure-note__action failure-note__action--primary" onClick={investigate}
          title="Open Ask Glyph with this command and its output attached. Nothing is sent until you review it.">
          <HugeiconsIcon icon={SparklesIcon} size={13} strokeWidth={1.75} aria-hidden="true" />
          <span>Investigate</span>
        </button>
        {record.command.trim() && (
          <button type="button" className="failure-note__action" onClick={retry} disabled={busy} aria-busy={busy}
            aria-label={busy ? "Retrying" : "Retry"} title={`Run again: ${record.command}`}>
            <HugeiconsIcon icon={RepeatIcon} size={13} strokeWidth={1.75} aria-hidden="true" />
            <span className="failure-note__label">{busy ? "Retrying…" : "Retry"}</span>
          </button>
        )}
        <button type="button" className="failure-note__icon" onClick={copyError} title="Copy command and error" aria-label="Copy error">
          <HugeiconsIcon icon={Copy01Icon} size={13} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button type="button" className="terminal-strip-dismiss" onClick={dismiss} title="Dismiss" aria-label="Dismiss">
          <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
