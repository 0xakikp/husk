import { useId } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Alert02Icon, CheckmarkCircle02Icon, SecurityCheckIcon, SecurityLockIcon } from "@hugeicons/core-free-icons";
import type { ExecutionReview, FactStatus } from "./executionReview";
import { PROTECTION_LEVEL_LABEL, type ProtectionLevel } from "./policy";

/* Production Guard · the review card every terminal execution path shows
 * (Phase 10C). It states the decision, the protection level in words, and
 * each fact with whether Glyph verified it. Colour only reinforces the text. */

const LEVEL_ICON: Readonly<Record<ProtectionLevel, typeof SecurityLockIcon>> = {
  protected: SecurityLockIcon,
  reviewed: SecurityCheckIcon,
  trusted: CheckmarkCircle02Icon,
};

const STATUS_LABEL: Readonly<Record<FactStatus, string>> = {
  verified: "Verified",
  unverified: "Unverified",
  unknown: "Unknown",
};

export function ProtectionLevelBadge({ level }: { level: ProtectionLevel }) {
  return (
    <span className={`guard-level is-${level}`}>
      <HugeiconsIcon icon={LEVEL_ICON[level]} size={11} strokeWidth={1.9} aria-hidden="true" />
      {PROTECTION_LEVEL_LABEL[level]}
    </span>
  );
}

export type ExecutionReviewCardProps = {
  review: ExecutionReview;
  /** The approval went stale: what changed. Nothing ran. */
  changes?: readonly string[] | null;
  busy?: boolean;
  approveLabel?: string;
  onApprove?: () => void;
  /** Put the command at the prompt without pressing Enter. */
  onStage?: () => void;
  onCopy?: () => void;
  onCancel?: () => void;
  cancelLabel?: string;
  className?: string;
  /** Data attributes for review navigation (data-review-item and friends). */
  data?: Readonly<Record<`data-${string}`, string>>;
};

export function ExecutionReviewCard({ review, changes, busy = false, approveLabel = "Approve and run", onApprove, onStage, onCopy, onCancel, cancelLabel = "Cancel", className = "", data }: ExecutionReviewCardProps) {
  const titleId = useId();
  const { decision } = review;
  const level = review.protection.level;
  const title = decision.kind === "blocked" ? "Glyph will not run this command"
    : decision.kind === "approve" ? "Approve this command?" : "Ready to run";
  const canApprove = decision.kind !== "blocked" && Boolean(onApprove);
  const canStage = Boolean(onStage) && (decision.kind !== "blocked" || decision.canStage);
  return (
    <section className={`guard-review is-${level} is-${decision.kind} ${className}`.trim()} aria-labelledby={titleId} tabIndex={-1} aria-busy={busy || undefined} {...data}>
      <header className="guard-review-head">
        <ProtectionLevelBadge level={level} />
        <h3 id={titleId} className="guard-review-title">{title}</h3>
      </header>
      {changes?.length ? (
        <p className="guard-review-stale" role="alert">
          <HugeiconsIcon icon={Alert02Icon} size={11} strokeWidth={1.9} aria-hidden="true" />
          Nothing ran. {changes.join(" ")} The review below is up to date; check it again.
        </p>
      ) : null}
      {decision.kind === "blocked" ? (
        <p className="guard-review-decision">{decision.reason}{!decision.canStage && onStage ? " This terminal cannot receive it safely, so copy it instead." : ""}</p>
      ) : decision.kind === "approve" ? (
        <ul className="guard-review-reasons" aria-label="Why it needs approval">
          {decision.reasons.map((reason) => <li key={reason}>{reason}</li>)}
        </ul>
      ) : null}
      <dl className="guard-review-facts" aria-label="What runs where">
        {review.facts.map((fact) => (
          <div key={fact.id} className={`guard-fact is-${fact.id}`}>
            <dt>{fact.label}</dt>
            <dd>
              {fact.id === "command" ? <code className="guard-fact-command">{fact.value}</code> : <span className="guard-fact-value">{fact.value}</span>}
              <span className={`guard-fact-status is-${fact.status}`}>{STATUS_LABEL[fact.status]}</span>
              {fact.note ? <span className="guard-fact-note">{fact.note}</span> : null}
            </dd>
          </div>
        ))}
      </dl>
      {review.notes.length ? (
        <ul className="guard-review-notes" aria-label="Hints">
          {review.notes.map((note) => <li key={note}>{note}</li>)}
        </ul>
      ) : null}
      <div className="guard-review-actions">
        {canApprove ? <button type="button" className="guard-action is-primary" disabled={busy} onClick={onApprove}>{busy ? "Checking…" : approveLabel}</button> : null}
        {canStage ? <button type="button" className={`guard-action${canApprove ? "" : " is-primary"}`} disabled={busy} onClick={onStage}>Insert at prompt</button> : null}
        {onCopy ? <button type="button" className="guard-action" disabled={busy} onClick={onCopy}>Copy</button> : null}
        {onCancel ? <button type="button" className="guard-action" onClick={onCancel}>{cancelLabel}</button> : null}
      </div>
    </section>
  );
}

/** A compact line naming where a command runs and at which level. Shown next
 *  to Run even when no approval is needed (Trusted development). */
export function RunTargetLine({ review }: { review: Pick<ExecutionReview, "evidence" | "protection" | "facts"> }) {
  const host = review.facts.find((fact) => fact.id === "host");
  const folder = review.facts.find((fact) => fact.id === "folder");
  return (
    <p className="guard-run-target">
      <ProtectionLevelBadge level={review.protection.level} />
      <span className="guard-run-target-where">{host?.value ?? "Not verified"}{folder && review.evidence.location.kind !== "unknown" ? ` · ${folder.value}` : ""}</span>
    </p>
  );
}
