import { useState, type ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Folder01Icon } from "@hugeicons/core-free-icons";
import { cn } from "../lib/utils";
import type { ProjectLensSnapshot } from "./projectLens";
import { projectLensCompactLine, projectLensSummary } from "./projectLensSummary";

/* Project Lens (Phase 08B redesign). Two states over one local snapshot:
   discovery while the conversation is empty, and a compact line once it is
   under way. Inspection is local; only "Understand project" or a message
   you send reaches the AI provider, and the card says which one. */

/** What a reading covers and where it happens, as projectLens.ts and
 *  remoteProjectLens.ts do it: an SSH folder is read on its host, without Git. */
function readingDisclosure(remoteHost?: string): string {
  return `${remoteHost
    ? `Reads top-level names, project manifests and the README on ${remoteHost} over SSH.`
    : "Reads top-level names, project manifests, the README and Git status on this device."} Reading sends nothing to AI.`;
}

function readingTime(snapshot: ProjectLensSnapshot, remoteHost?: string): string {
  const time = new Date(snapshot.generatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return `${remoteHost ? "Read over SSH" : "Read locally"} at ${time}.`;
}

export function ProjectLensCard({
  snapshot,
  loading,
  error,
  remoteHost,
  providerLabel,
  onUnderstand,
  onAsk,
  onRefresh,
  children,
}: {
  snapshot: ProjectLensSnapshot | null;
  loading: boolean;
  error: string | null;
  /** The SSH host the folder is on; absent for a local folder. */
  remoteHost?: string;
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
      {error && !loading ? (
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
        <p className="project-lens-summary">{remoteHost ? `Reading manifests and top-level files on ${remoteHost} over SSH.` : "Reading manifests, top-level files and Git status on this device."}</p>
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
        <span>{snapshot ? readingTime(snapshot, remoteHost) : remoteHost ? "Read over SSH." : "Read locally."}</span>{" "}
        <span>Understand project sends this summary to {providerLabel}.</span>{" "}
        <button type="button" className="project-lens-link" onClick={onRefresh} disabled={loading} title={readingDisclosure(remoteHost)}>
          {loading ? "Reading…" : "Read again"}
        </button>
      </p>
    </section>
  );
}

/** The compact line over an ongoing conversation. Without a snapshot it stands
 *  for a folder whose first reading failed, so the failure and the way to read
 *  again stay in view. */
export function ProjectLensStrip({ snapshot, name, loading, error = null, remoteHost, onRefresh }: {
  snapshot: ProjectLensSnapshot | null;
  /** The folder's name, for when there is no snapshot to name it. */
  name: string;
  loading: boolean;
  error?: string | null;
  /** The SSH host the folder is on; absent for a local folder. */
  remoteHost?: string;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section className={cn("project-lens-strip", open && "is-open")} aria-label="Project Lens" aria-busy={loading || undefined}>
      <button type="button" className="project-lens-strip-line" aria-expanded={open} onClick={() => setOpen((value) => !value)}
        title={open ? "Hide project details" : "Show project details"}>
        <HugeiconsIcon icon={Folder01Icon} size={12} strokeWidth={1.75} aria-hidden="true" />
        <span>{snapshot ? projectLensCompactLine(snapshot) : `${name} · ${loading ? "reading…" : "not read"}`}</span>
      </button>
      {error && !loading ? (
        <p className="project-lens-error" role="alert">Glyph could not read this folder{snapshot ? " again" : ""}: {error}</p>
      ) : null}
      {open ? (
        <div className="project-lens-strip-body">
          {snapshot ? <p>{projectLensSummary(snapshot)}</p> : null}
          {snapshot?.scripts.length ? (
            <p className="project-lens-scripts">{snapshot.scripts.slice(0, 6).map((script) => <code key={script.name} title={script.command}>{script.name}</code>)}</p>
          ) : null}
          <p className="project-lens-privacy">
            {snapshot ? `${readingTime(snapshot, remoteHost)} ` : ""}{readingDisclosure(remoteHost)}{" "}
            <button type="button" className="project-lens-link" onClick={onRefresh} disabled={loading}>{loading ? "Reading…" : "Read again"}</button>
          </p>
        </div>
      ) : null}
    </section>
  );
}
