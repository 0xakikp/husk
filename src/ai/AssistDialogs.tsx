import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { PlayIcon } from "@hugeicons/core-free-icons";
import { suggestCommand, explainError, secretsInOutput } from "./assist";
import { focusActiveTerminal, getActiveTerminalCwd, getActiveTerminalPtyId, readActiveTerminal } from "./terminalContext";
import { heldTerminalOutput, useHeldTerminalOutput } from "./commandFollowup";
import { toast } from "../toast";
import { prepareExecutionReview, reconfirmExecutionReview, type ExecutionReview } from "../guard/executionReview";
import { ExecutionReviewCard, RunTargetLine } from "../guard/ExecutionReviewCard";
import { getSessionHandle, submitTrackedTerminalCommand } from "../terminal/registry";
import { captureScreenCommandTarget, stageScreenCommand } from "../terminal/stageScreenCommand";
import { captureReturnFocus, restoreInputOwner, surfaceOwnsInput } from "../shell/inputOwnership";

const SUGGEST_REVIEW = { path: "suggest" } as const;

/** Describe a task → AI suggests a single command you can insert, run, or copy.
 *  Run goes through the Production Guard execution review like every other
 *  terminal execution path; Insert puts it at the reviewed prompt without Enter. */
export function SuggestDialog({ onClose }: { onClose: () => void }) {
  const [intent, setIntent] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  /* Why the terminal's recent output was left out of the last request. */
  const [withheld, setWithheld] = useState<string[]>([]);
  const [review, setReview] = useState<ExecutionReview | null>(null);
  const [changes, setChanges] = useState<string[] | null>(null);
  const [checking, setChecking] = useState(false);
  const request = useRef(0);
  const dialogRef = useRef<HTMLDivElement>(null);
  /* Where Suggest was opened from, captured before its input takes focus. */
  const [opener] = useState(() => captureReturnFocus(null));

  /* Closing hands the keyboard back to where it came from, or to the active
     terminal when that is gone (a closed Command Center, for example). Never
     to <body>, where keys go nowhere (Phase 08B input ownership). */
  const close = useCallback(() => {
    request.current++;
    if (surfaceOwnsInput(dialogRef.current)) restoreInputOwner(opener && !opener.closest(".launcher-palette") ? opener : null, focusActiveTerminal);
    onClose();
  }, [onClose, opener]);

  const go = async () => {
    const q = intent.trim();
    if (!q || busy) return;
    const current = ++request.current;
    setBusy(true);
    setErr("");
    setResult("");
    setReview(null);
    setChanges(null);
    // Output Production Guard held out of the chat is on screen in the
    // terminal: its scrollback is left out of the request.
    const held = heldTerminalOutput(getActiveTerminalPtyId()) !== null;
    const tail = held ? "" : readActiveTerminal();
    setWithheld(held ? [HELD_OUTPUT] : secretsInOutput(tail));
    try {
      const command = await suggestCommand(q, getActiveTerminalCwd(), tail);
      if (current !== request.current) return;
      setResult(command);
      if (command.trim()) {
        const prepared = await prepareExecutionReview(command, SUGGEST_REVIEW);
        if (current === request.current) setReview(prepared);
      }
    } catch (e) {
      if (current === request.current) setErr(e instanceof Error ? e.message : String(e));
    } finally {
      if (current === request.current) setBusy(false);
    }
  };

  /** Run (or Approve and run): review again, then submit to exactly the
   *  reviewed terminal session. Anything that changed shows the new review. */
  const run = async () => {
    if (!review || review.decision.kind === "blocked" || checking) return;
    const current = ++request.current;
    setChecking(true);
    try {
      const outcome = await reconfirmExecutionReview(review, SUGGEST_REVIEW);
      if (current !== request.current) return;
      if (!outcome.ok) {
        setReview(outcome.review);
        setChanges(outcome.changes);
        return;
      }
      const { leafId, scopeToken } = outcome.review.binding;
      const scope = leafId === null ? null : getSessionHandle(leafId)?.getStagingScope() ?? null;
      if (leafId === null || !scope || scope.token !== scopeToken) {
        toast({ title: "Command was not run", message: "The terminal changed. Select Run again to review it in the current terminal.", variant: "warning" });
        return;
      }
      await submitTrackedTerminalCommand(leafId, { ptyId: scope.ptyId, cwd: scope.cwd, isRemote: scope.isRemote, host: scope.host, scopeToken: scope.token }, outcome.review.command, () => {});
      close();
    } catch (e) {
      if (current === request.current) toast({ title: "Command was not run", message: e instanceof Error ? e.message : String(e), variant: "warning" });
    } finally {
      if (current === request.current) setChecking(false);
    }
  };

  /** Insert: at the reviewed terminal's prompt, without pressing Enter. */
  const insert = async () => {
    if (!review) return;
    const { leafId, scopeToken } = review.binding;
    const target = leafId === null ? null : captureScreenCommandTarget(leafId);
    if (leafId === null || !target || target.scopeToken !== scopeToken) {
      toast({ title: "Command was not inserted", message: "The terminal changed. Ask again in the intended terminal, or copy the command.", variant: "warning" });
      return;
    }
    try {
      await stageScreenCommand(leafId, target, review.command);
      close();
    } catch (e) {
      toast({ title: "Command was not inserted", message: e instanceof Error ? e.message : String(e), variant: "warning" });
    }
  };

  const copy = () => {
    void navigator.clipboard.writeText(result).then(
      () => toast({ title: "Copied command", variant: "info" }),
      () => toast({ title: "Could not copy the command", variant: "error" }),
    );
  };

  const showCard = review && (review.decision.kind !== "run" || changes?.length);

  return (
    <div className="modal-backdrop" onClick={close}>
      <div
        ref={dialogRef}
        className="modal"
        role="dialog"
        aria-label="Suggest command"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.preventDefault();
          e.stopPropagation();
          close();
        }}
      >
        <div className="modal-header">
          <span>Suggest a command</span>
          <button type="button" className="ai-icon" onClick={close} aria-label="Close">
            ×
          </button>
        </div>
        <div className="modal-body">
          <div className="jobs-new">
            <input
              autoFocus
              value={intent}
              placeholder="Describe what you want to do…"
              onChange={(e) => setIntent(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void go();
                }
              }}
            />
            <button type="button" className="rb-run" onClick={() => void go()} disabled={busy} title="Suggest" aria-label="Suggest command">
              <HugeiconsIcon icon={PlayIcon} size={12} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
          {withheld.length ? (
            <p className="assist-note">
              {withheld[0] === HELD_OUTPUT
                ? "The terminal’s recent output was left out of this request because it shows command output Production Guard kept out of the chat."
                : `The terminal’s recent output was left out of this request because it may contain a secret (${withheld.join(", ")}).`}
            </p>
          ) : null}
          {busy ? <p className="rb-empty">Thinking…</p> : null}
          {err ? <p className="assist-err">{err}</p> : null}
          {result && !busy ? (
            showCard && review ? (
              <ExecutionReviewCard
                review={review}
                changes={changes}
                busy={checking}
                approveLabel={review.decision.kind === "run" ? "Run" : "Approve and run"}
                onApprove={() => void run()}
                onStage={() => void insert()}
                onCopy={copy}
                onCancel={close}
                cancelLabel="Close"
                className="assist-review"
              />
            ) : (
              <>
                <pre className="assist-cmd">{result}</pre>
                {review ? <RunTargetLine review={review} /> : null}
                <div className="assist-actions">
                  <button type="button" disabled={!review} onClick={() => void insert()}>
                    Insert
                  </button>
                  <button type="button" disabled={!review || checking} onClick={() => void run()}>
                    {checking ? "Checking…" : "Run"}
                  </button>
                  <button type="button" onClick={copy}>
                    Copy
                  </button>
                </div>
              </>
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Explain a failed command + suggest a fix. */
/** Marks Suggest's note: the terminal held output kept out of the chat. */
const HELD_OUTPUT = "held output";

export function ExplainDialog({
  command,
  output,
  exitCode,
  sensitive = false,
  onClose,
}: {
  command: string;
  output: string;
  exitCode: number | null;
  /** A caller that knows the output is sensitive says so; the dialog also
   *  scans it, so output that may hold a secret always waits for review. */
  sensitive?: boolean;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const secrets = useMemo(() => secretsInOutput(output), [output]);
  // The output comes from the active terminal; output held out of the chat
  // there waits for the person too.
  const [held] = useState(() => heldTerminalOutput(getActiveTerminalPtyId()));
  const holding = useHeldTerminalOutput(getActiveTerminalPtyId()) !== null && held !== null;
  const flagged = sensitive || secrets.length > 0 || holding;
  /* "Analyze anyway" approves this output only, never the next one. */
  const [approvedOutput, setApprovedOutput] = useState<string | null>(null);
  const approved = !flagged || approvedOutput === output;
  const [busy, setBusy] = useState(approved);

  useEffect(() => {
    if (!approved) return;
    let alive = true;
    setText("");
    setErr("");
    setBusy(true);
    void explainError(command, output, exitCode)
      .then((t) => alive && setText(t))
      .catch((e) => alive && setErr(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [command, output, exitCode, approved]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Explain error" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>Explain error{exitCode != null ? ` (exit ${exitCode})` : ""}</span>
          <button type="button" className="ai-icon" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="modal-body">
          {!approved ? (
            <div className="flex flex-col gap-3">
              <p className="m-0 text-[12px] leading-relaxed text-amber-300/90">
                {holding && !sensitive && !secrets.length
                  ? `This terminal shows command output Production Guard kept out of the chat, because ${held} Glyph has not sent it to the AI provider.`
                  : `This output may contain a token, password, or another secret${secrets.length ? ` (${secrets.join(", ")})` : ""}. Glyph has not sent it to the AI provider.`}
              </p>
              <div className="assist-actions">
                <button type="button" onClick={() => setApprovedOutput(output)}>Analyze anyway</button>
              </div>
            </div>
          ) : (
            <>
              {busy ? <p className="rb-empty">Analyzing…</p> : null}
              {err ? <p className="assist-err">{err}</p> : null}
              {text ? <div className="assist-explain">{text}</div> : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
