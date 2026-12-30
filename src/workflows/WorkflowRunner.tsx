import { CompactForm, CompactInput, CompactButton, CompactLabel } from "../components/compact-form";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { subscribeCommandState, subscribeTerminalState, subscribeTerminalTyping } from "../ai/terminalContext";
import { compileWorkflow, getWorkflowInputs } from "./params";
import { captureWorkflowTarget, executeWorkflow, reviewWorkflow, workflowTargetError, WorkflowReviewError, type WorkflowTarget } from "./execution";
import type { Workflow } from "./store";
import { WorkflowDialog } from "./WorkflowDialog";
import { isBindingCurrent, type ExecutionReview } from "../guard/executionReview";
import { ExecutionReviewCard, RunTargetLine } from "../guard/ExecutionReviewCard";
import { stageScreenCommand } from "../terminal/stageScreenCommand";
import { toast } from "../toast";

/** Refresh only this open preview. PTY identity and xterm prompt-buffer changes
 * don't all publish terminalContext events; the local fallback observes them
 * without running commands or making native requests. Snapshots are strings,
 * so unchanged readiness does not re-render the form. Execution rechecks again. */
function subscribeRunTarget(onChange: () => void): () => void {
  const unsubscribers = [subscribeTerminalState(onChange), subscribeCommandState(onChange), subscribeTerminalTyping(onChange)];
  const timer = setInterval(onChange, 500);
  return () => { unsubscribers.forEach((unsubscribe) => unsubscribe()); clearInterval(timer); };
}

/** The review as shown: secret input values never appear in it, even when the
 *  command it reviewed contains them. */
export function maskReviewSecrets(review: ExecutionReview, secrets: readonly string[]): ExecutionReview {
  const hidden = [...new Set(secrets.filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!hidden.length) return review;
  const mask = (text: string) => hidden.reduce((value, secret) => value.split(secret).join("[hidden secret]"), text);
  const { decision } = review;
  return {
    ...review,
    command: mask(review.command),
    facts: review.facts.map((fact) => ({ ...fact, value: mask(fact.value), ...(fact.note ? { note: mask(fact.note) } : {}) })),
    notes: review.notes.map(mask),
    decision: decision.kind === "approve" ? { ...decision, reasons: decision.reasons.map(mask) }
      : decision.kind === "blocked" ? { ...decision, reason: mask(decision.reason) } : decision,
  };
}

export function WorkflowRunner({ workflow, onClose, scriptPath, onOpenScript }: { workflow: Workflow; onClose: () => void; scriptPath?: string; onOpenScript?: () => void }) {
  const isCommand = workflow.kind === "command";
  const runLabel = scriptPath ? "Run script" : isCommand ? "Run command" : "Run workflow";
  let inputError = ""; let inputs: ReturnType<typeof getWorkflowInputs> = [];
  try { inputs = getWorkflowInputs(workflow); } catch (reason) { inputError = String(reason); }
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(inputs.map((input) => [input.name, input.defaultValue ?? ""])));
  const [target, setTarget] = useState(captureWorkflowTarget);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [showSecrets, setShowSecrets] = useState(false);
  const submitting = useRef(false);
  const targetError = useSyncExternalStore(subscribeRunTarget, () => scriptPath && target?.scope.isRemote
    ? "This is a local script. Focus a local terminal, then refresh the target. It cannot run on an SSH host."
    : workflowTargetError(target), () => null);
  let compiled: ReturnType<typeof compileWorkflow> | null = null; let validation = inputError;
  try { if (!validation) compiled = compileWorkflow(workflow, values); } catch (reason) { validation = reason instanceof Error ? reason.message : String(reason); }
  const hasSecret = inputs.some((input) => input.type === "secret" && values[input.name]);
  let displaySteps = compiled?.steps ?? workflow.steps;
  if (hasSecret && !showSecrets && compiled) {
    try { displaySteps = compileWorkflow(workflow, { ...values, ...Object.fromEntries(inputs.filter((input) => input.type === "secret").map((input) => [input.name, isCommand ? "hidden secret" : "[hidden secret]"])) }).steps; } catch { displaySteps = workflow.steps; }
  }
  /* Production Guard (Phase 10C): the same execution review as every other
     path, prepared for this exact command in the captured terminal. The Run
     button approves what the review shows; Run reviews it once more. */
  const [review, setReview] = useState<ExecutionReview | null>(null);
  const [changes, setChanges] = useState<readonly string[] | null>(null);
  const reviewKey = compiled && target && !targetError ? [target.leafId, target.scope.scopeToken, compiled.command].join("\u0000") : null;
  const reviewInput = useRef({ compiled, target });
  reviewInput.current = { compiled, target };
  /* The card the person approves, or types steps from. While the terminal is
     busy or has input it stays, its actions waiting for a ready prompt (Run is
     disabled; typing checks the prompt), and when the same terminal is ready
     again it is still that card, never one prepared again in silence: Approve
     re-checks it and says what changed, as on every other path, and steps
     already typed stay marked. A review that needs no approval is prepared
     again; Refresh target prepares a new one. */
  const shown = useRef<{ key: string; target: WorkflowTarget; review: ExecutionReview; changes: readonly string[] | null } | null>(null);
  const [typed, setTyped] = useState<ReadonlySet<number>>(() => new Set());
  useEffect(() => {
    const { compiled: current, target: where } = reviewInput.current;
    const kept = shown.current;
    const same = kept && where && kept.target === where && current?.command === kept.review.command && kept.review.decision.kind !== "run";
    if (same && (!reviewKey || kept.key === reviewKey)) {
      setReview(kept.review); setChanges(kept.changes);
      return;
    }
    setReview(null); setChanges(null); setTyped(new Set());
    if (!reviewKey || !current || !where) return;
    let live = true;
    reviewWorkflow(current, where).then((next) => {
      if (!live) return;
      shown.current = { key: reviewKey, target: where, review: next, changes: null };
      setReview(next);
    }, () => { if (live) setReview(null); });
    return () => { live = false; };
  }, [reviewKey]);
  const decision = review?.decision.kind ?? null;
  const secrets = inputs.filter((input) => input.type === "secret").map((input) => values[input.name] ?? "");
  const shownReview = review && (hasSecret && !showSecrets ? maskReviewSecrets(review, secrets) : review);
  const approveLabel = `Approve and ${runLabel.charAt(0).toLowerCase()}${runLabel.slice(1)}`;
  const checking = Boolean(reviewKey) && !review;

  /* Production protected: at the reviewed prompt without Enter, or copied. */
  const stageReviewed = async () => {
    if (!review || !target || review.decision.kind !== "blocked" || !review.decision.canStage) return;
    if (review.binding.scopeToken !== target.scope.scopeToken || !isBindingCurrent(review.binding).ok) {
      setError("The terminal changed. Nothing was inserted; refresh the target and review again.");
      return;
    }
    try { await stageScreenCommand(target.leafId, target.scope, review.command); onClose(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  /* Production protected, a workflow: no Run, but each step can be typed at
     the prompt, in the reviewed session only, for the person to run in their
     own shell (the lead's decision, PHASE10C §16). Typing never runs it. */
  const stepStaging = !isCommand && Boolean(compiled) && review?.decision.kind === "blocked" && review.decision.canStage;
  const stageStep = async (index: number) => {
    const step = compiled?.steps[index];
    if (!review || !target || step === undefined || review.decision.kind !== "blocked" || !review.decision.canStage) return;
    if (review.binding.scopeToken !== target.scope.scopeToken) {
      setError("The terminal changed. Nothing was typed; refresh the target and review again.");
      return;
    }
    try {
      await stageScreenCommand(target.leafId, target.scope, step);
      setTyped((current) => new Set(current).add(index));
      setError("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : String(reason)); }
  };
  const copyReviewed = () => {
    if (!review) return;
    void navigator.clipboard.writeText(review.command).then(
      () => toast({ title: "Copied command", message: "Review it in the terminal before running it.", variant: "info", duration: 2200 }),
      () => toast({ title: "Could not copy the command", variant: "error" }),
    );
  };

  const runActions = <div className="compact-actions wf-run-actions">
    {shownReview ? <RunTargetLine review={shownReview} /> : <span className="wf-run-footer-note">Runs in the target shown above</span>}
    <div className="compact-actions-main">
      <CompactButton type="button" variant="ghost" disabled={busy} onClick={onClose}>Cancel</CompactButton>
      {decision !== "blocked" && <CompactButton type="button" variant="primary" disabled={busy || !compiled || !target || !!targetError || !review} onClick={() => {
        if (submitting.current || !compiled || !target || targetError || !review || review.decision.kind === "blocked") return; const command = compiled.command;
        submitting.current = true;
        setBusy(true); setError("");
        const key = reviewKey;
        const run = executeWorkflow(workflow, values, target, command, scriptPath ? { localOnly: true, review } : { review });
        void run.then(onClose).catch((reason) => {
          if (reason instanceof WorkflowReviewError) {
            if (key) shown.current = { key, target, review: reason.review, changes: reason.changes };
            setReview(reason.review); setChanges(reason.changes); return;
          }
          setError(reason instanceof Error ? reason.message : String(reason));
        }).finally(() => { submitting.current = false; setBusy(false); });
      }}>{busy ? "Submitting…" : checking ? "Checking…" : decision === "approve" ? approveLabel : runLabel}</CompactButton>}
    </div>
  </div>;
  return <WorkflowDialog title={runLabel + " · " + workflow.name} onClose={onClose} busy={busy} variant="run" footer={runActions}>
    <CompactForm className="wf-form wf-run-form">
      <section className="wf-run-target" aria-label="Target terminal">
        <div className="wf-run-target-row">
          <span className="wf-run-destination">{target ? (target.scope.isRemote ? "SSH · " + target.scope.host : "Local shell") + " · terminal " + target.leafId : "No verified terminal"}</span>
          <CompactButton type="button" variant="ghost" compact disabled={busy} onClick={() => { setTarget(captureWorkflowTarget()); setError(""); }}>Refresh target</CompactButton>
        </div>
        <code className="wf-run-directory">{target?.scope.cwd || "Directory unknown"}</code>
        {targetError && <p className="compact-help wf-warning" role="status">{targetError}</p>}
      </section>
      {isCommand && <p className="compact-help wf-command-shell-notice">Runs directly in this terminal’s shell. Aliases and functions must already be loaded here. Commands such as cd or export can change this shell’s state.</p>}
      {scriptPath && <section className="wf-script-source" aria-label="Linked script">
        <h3>Linked local file</h3><code>{scriptPath}</code>
        <p className="compact-help">Runs the current file in the directory shown above. The file must be executable and use a valid shebang. Glyph does not change permissions, copy its contents, or send it to AI.</p>
        {onOpenScript && <CompactButton compact disabled={busy} onClick={onOpenScript}>Open original file</CompactButton>}
      </section>}
      {inputs.length > 0 && <section><h3>Runtime inputs</h3><div className="wf-input-grid">{inputs.map((input) => <CompactLabel key={input.name} className="compact-field wf-field"><span>{input.label}{input.required ? " *" : " (optional)"}</span>
        <CompactInput type={input.type === "secret" ? "password" : "text"} inputMode={input.type === "number" ? "decimal" : undefined} value={values[input.name] ?? ""} autoComplete="off" spellCheck={false} disabled={busy}
          onChange={(event) => { setValues((current) => ({ ...current, [input.name]: event.target.value })); setError(""); }} />
      </CompactLabel>)}</div>{isCommand && <p className="compact-help">Inputs use whole-argument placeholders and simple literal values. Quotes, escapes and shell expressions are not accepted here.</p>}</section>}
      <section aria-label="Workflow commands">
        <div className="wf-run-command-heading">
          <h3>{compiled ? isCommand ? "Command" : "Commands" : "Complete inputs to preview"} {!isCommand && <span className="wf-run-count">{displaySteps.length}</span>}</h3>
          {!isCommand && <span className="wf-run-policy">{workflow.stopOnError === false ? "Continues on error" : "Stops on error"}</span>}
        </div>
        {hasSecret && <><p className="compact-help wf-warning">Secret values are not saved in Glyph workflow definitions, but the submitted command can appear in shell history, process arguments, and terminal output.</p><CompactLabel className="compact-check wf-check"><input type="checkbox" checked={showSecrets} onChange={(event) => setShowSecrets(event.target.checked)} />Reveal secrets in preview</CompactLabel></>}
        <ol className="wf-run-steps" role="list" aria-label="Steps in execution order">
          {displaySteps.map((step, index) => <li className="wf-run-step" key={index}>
            <span className="wf-run-step-number" aria-hidden="true">{index + 1}</span>
            <div className="wf-run-step-content">{workflow.stepTitles?.[index] && <strong>{workflow.stepTitles[index]}</strong>}<pre>{step}</pre></div>
            {stepStaging && <CompactButton type="button" variant="ghost" compact disabled={busy} aria-label={`Type step ${index + 1} at the prompt without running it`}
              onClick={() => void stageStep(index)}>{typed.has(index) ? "Typed" : "Type at prompt"}</CompactButton>}
          </li>)}
        </ol>
        {stepStaging && <p className="compact-help">Glyph does not run workflows in Production protected. Type a step at the prompt and run it yourself there; a cd or export in it then stays in your shell.</p>}
      </section>
      {shownReview && (shownReview.decision.kind !== "run" || changes?.length) ? (
        <ExecutionReviewCard
          review={shownReview}
          changes={changes}
          busy={busy}
          onStage={shownReview.decision.kind === "blocked" ? () => void stageReviewed() : undefined}
          onCopy={copyReviewed}
          className="workflow-review"
        />
      ) : null}
      {validation && <p role="alert" className="compact-error wf-error">{validation}</p>}{error && <p role="alert" className="compact-error wf-error">{error}</p>}
      <details className="wf-run-details"><summary>Execution details</summary>
        <p className="compact-help">{isCommand ? "Sends exactly the reviewed command and Enter to the target shown above, without a child-shell wrapper. Glyph does not load or discover aliases or shell configuration. Verify the command is appropriate for this shell and host. Only run commands you trust." : <>Runs in one POSIX sh process on the target. Directory/environment changes carry between steps, not back to your prompt. {workflow.stopOnError === false ? "Continues after a failed step." : "Stops when a step returns a nonzero exit status."} Each step’s final status determines success. Only run workflows you trust.</>}</p>
        {compiled && <><h3>Exact submitted command{hasSecret && !showSecrets ? " (hidden until secrets are revealed)" : ""}</h3>{(!hasSecret || showSecrets) && <pre>{compiled.command}</pre>}</>}
      </details>
    </CompactForm>
  </WorkflowDialog>;
}
