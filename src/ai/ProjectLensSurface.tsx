import { useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Folder01Icon } from "@hugeicons/core-free-icons";
import { cn } from "../lib/utils";
import type { ProjectLensSnapshot } from "./projectLens";
import { projectLensCompactLine, projectLensSummary } from "./projectLensSummary";
import { openContextInspector } from "../workspace/contextInspector";

/* Project Lens (Phase 08B redesign). Two states over one local snapshot:
   discovery while the conversation is empty, and a compact line once it is
   under way. Inspection is local; only "Understand project" or a message
   you send reaches the AI provider, and the card says which one. */
export function ProjectLensCard({
  snapshot,
  loading,
  error,
  providerLabel,
  onUnderstand,
  onAsk,
  onRefresh,
  children,
}: {
  snapshot: ProjectLensSnapshot | null;
  loading: boolean;
  error: string | null;
  providerLabel: string;
  /** Contextual starters, shown under the primary actions. */
  children?: ReactNode;
  onUnderstand: () => void;
  onAsk: () => void;
  onRefresh: () => void;
}) {
  return (
    <section className="project-lens-card" aria-label="Project Lens" aria-busy={loading || undefined}>
      <p className="project-lens-kicker">Project</p>
      <h2 className="project-lens-name">{snapshot?.name ?? (loading ? "Reading this folder…" : "This folder")}</h2>
      {error ? (
        <p className="project-lens-error" role="alert">Glyph could not read this folder: {error}</p>
      ) : snapshot ? (
        <>
          <p className="project-lens-summary">{projectLensSummary(snapshot)}</p>
          {snapshot.scripts.length ? (
            <p className="project-lens-scripts" aria-label="Scripts">
              {snapshot.scripts.slice(0, 6).map((script) => <code key={script.name} title={script.command}>{script.name}</code>)}
            </p>
          ) : null}
        </>
      ) : (
        <p className="project-lens-summary">Reading manifests, top-level files and Git status on this device.</p>
      )}

      <div className="project-lens-actions">
        <button type="button" className="is-primary" disabled={!snapshot || loading} onClick={onUnderstand}>
          Understand project
        </button>
        <button type="button" disabled={!snapshot || loading} onClick={onAsk}>
          Ask about it
        </button>
      </div>
      {children}
      <p className="project-lens-privacy">
        <span>Read locally{snapshot ? ` at ${new Date(snapshot.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}.</span>{" "}
        <span>Understand project sends this summary to {providerLabel}.</span>{" "}
        <button type="button" className="project-lens-link" onClick={onRefresh} disabled={loading}>
          {loading ? "Reading…" : "Read again"}
        </button>
      </p>
    </section>
  );
}

export function ProjectLensStrip({ snapshot, loading, onRefresh }: {
  snapshot: ProjectLensSnapshot;
  loading: boolean;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className={cn("project-lens-strip", open && "is-open")} aria-label="Project Lens">
      <button type="button" className="project-lens-strip-line" aria-expanded={open} onClick={() => setOpen((value) => !value)}
        title={open ? "Hide project details" : "Show project details"}>
        <HugeiconsIcon icon={Folder01Icon} size={12} strokeWidth={1.75} aria-hidden="true" />
        <span>{projectLensCompactLine(snapshot)}</span>
      </button>
      {open ? (
        <div className="project-lens-strip-body">
          <p>{projectLensSummary(snapshot)}</p>
          {snapshot.scripts.length ? (
            <p className="project-lens-scripts">{snapshot.scripts.slice(0, 6).map((script) => <code key={script.name} title={script.command}>{script.name}</code>)}</p>
          ) : null}
          <p className="project-lens-privacy">
            Read locally at {new Date(snapshot.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.{" "}
            <button type="button" className="project-lens-link" onClick={onRefresh} disabled={loading}>{loading ? "Reading…" : "Read again"}</button>{" · "}
            <button type="button" className="project-lens-link" onClick={openContextInspector}>Open in Context</button>
          </p>
        </div>
      ) : null}
    </section>
  );
}
