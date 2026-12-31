import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { checkOutPullRequest, planCheckout, type CheckoutPlan } from "./pullRequestWorktree";
import { openTerminalAt } from "./WorktreesPanel";
import type { PullRequestAdapter, PullRequestContext } from "./pullRequests";

/* Checking a pull request out in its own folder (PHASE10B §16). One
   confirmation, which says what is fetched, which head, and where it goes;
   then *Check out*. Nothing from the pull request runs: see
   pullRequestWorktree.ts. Opening a terminal there afterwards is a separate
   choice. */

export type PullRequestCheckoutProps = {
  adapter: PullRequestAdapter;
  context: PullRequestContext;
  number: number;
  /** The head the person read: the one checked out, or nothing. */
  headOid: string | null;
  onClose: () => void;
};

const short = (oid: string) => oid.slice(0, 8);
const shownFolder = (plan: CheckoutPlan) => {
  const parts = plan.path.split(/[\\/]/);
  return parts.slice(-2).join("/");
};

export function PullRequestCheckout({ adapter, context, number, headOid, onClose }: PullRequestCheckoutProps) {
  const [plan, setPlan] = useState<{ value: CheckoutPlan | null; error: string | null }>({ value: null, error: null });
  const [step, setStep] = useState<"confirm" | "working" | "done">("confirm");
  const [problem, setProblem] = useState<string | null>(null);
  const section = useRef<HTMLElement>(null);

  useEffect(() => {
    let live = true;
    planCheckout(adapter, context, number, headOid).then(
      (value) => { if (live) setPlan({ value, error: null }); },
      (error) => { if (live) setPlan({ value: null, error: error instanceof Error ? error.message : "Glyph could not plan the checkout." }); },
    );
    return () => { live = false; };
  }, [adapter, context, number, headOid]);
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => section.current?.querySelector<HTMLElement>(".pr-confirm")?.focus());
    return () => {
      window.cancelAnimationFrame(frame);
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  const close = () => { if (step !== "working") onClose(); };
  const run = async () => {
    if (!plan.value || step !== "confirm") return;
    setStep("working");
    setProblem(null);
    try {
      await checkOutPullRequest(plan.value);
      setStep("done");
    } catch (error) {
      setStep("confirm");
      setProblem(error instanceof Error && error.message ? error.message : "Glyph could not check it out. Nothing was checked out.");
    }
  };

  const value = plan.value;
  return <section className="pr-composer" aria-label={`Check out #${number}`} ref={section} data-step={step}
    onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); } }}>
    <div className="pr-composer-head">
      <p className="pr-composer-title" id="pr-checkout-question">{step === "done" ? `#${number} is checked out` : `Check out #${number} in its own folder?`}</p>
      <button type="button" className="pr-icon-button" onClick={close} disabled={step === "working"} aria-label="Close" title="Close (Esc)"><HugeiconsIcon icon={Cancel01Icon} size={14} /></button>
    </div>
    <div className="pr-confirm" tabIndex={-1} aria-labelledby="pr-checkout-question">
      {plan.error ? <p className="pr-note" role="status">{plan.error}</p>
        : !value ? <p className="pr-note" role="status">Reading the repository’s worktrees…</p>
        : <>
          <dl className="pr-facts">
            <div><dt>Head</dt><dd><code title={value.headOid}>{short(value.headOid)}</code> · the head you read</dd></div>
            <div><dt>From</dt><dd>{value.remote} · <code>{value.source}</code></dd></div>
            <div><dt>Into</dt><dd><code title={value.path}>{shownFolder(value)}</code>, beside the repository, detached from any branch</dd></div>
          </dl>
          <p className="pr-note">
            {step === "done"
              ? "Glyph ran nothing from it, and language servers stay off in that folder. What you start there can run its code: tests, builds, and Git commands, Source Control’s included, when the repository keeps its hooks in its files, as husky does."
              : "Git fetches it and checks it out there with its hooks off, so nothing from the pull request runs. Language servers stay off in that folder even if you trust one above it. If GitHub has another head now, nothing is checked out."}
          </p>
        </>}
    </div>
    {problem && <div className="pr-problem" role="alert"><p>{problem}</p></div>}
    <div className="pr-composer-bar">
      <p className="pr-account" role="status">{step === "working" ? `Fetching #${number} and checking it out…` : ""}</p>
      <div className="pr-composer-actions">
        {step === "done" && value
          ? <>
              <button type="button" className="pr-button" onClick={close}>Close</button>
              <button type="button" className="pr-button" data-primary="true" onClick={() => { openTerminalAt(value.path); onClose(); }} title={value.path}>Open in new terminal</button>
            </>
          : <>
              <button type="button" className="pr-button" onClick={close} disabled={step === "working"}>Cancel</button>
              <button type="button" className="pr-button" data-primary="true" disabled={!value || step === "working"} onClick={() => { void run(); }}>{step === "working" ? "Checking out…" : "Check out"}</button>
            </>}
      </div>
    </div>
  </section>;
}
