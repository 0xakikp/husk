import { useMemo, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import "./terminalControls.css";
import { Cancel01Icon } from "@hugeicons/core-free-icons";

import { safeTimelineCommand } from "../timeline/commandMetadata";
import { toast } from "../toast";
import { clearEnvironmentWarning, useEnvironmentWarning } from "./environmentWarnings";
import { captureScreenCommandTarget, stageScreenCommand } from "./stageScreenCommand";

function commandLabel(command: string): string {
  const compact = command.trim().replace(/\s+/g, " ");
  return compact.length > 38 ? `${compact.slice(0, 37)}…` : compact || "command";
}

/** A command-aware production warning. It never pretends to stop a command
 * already accepted by the shell; it names the target and offers a safe context
 * check that is staged for review. */
export function EnvironmentWarningStrip({ leafId }: { leafId: number | null }) {
  const record = useEnvironmentWarning(leafId);
  const primary = record?.targets[0];
  // Capture when this warning is presented, not after the user clicks. A new
  // shell/SSH scope must not silently inherit a prior warning's inspection.
  const target = useMemo(() => leafId != null && primary?.inspectCommand
    ? captureScreenCommandTarget(leafId) : null, [leafId, record]);
  const [isStaging, setIsStaging] = useState(false);
  const staging = useRef(false);
  const currentRecord = useRef(record);
  currentRecord.current = record;
  if (!record || leafId == null) return null;
  if (!primary) return null;
  const label = `${primary.kind} / ${primary.value}`;
  const displayedCommand = safeTimelineCommand(record.command).display;

  const stageInspection = async () => {
    if (!primary.inspectCommand || staging.current) return;
    staging.current = true;
    setIsStaging(true);
    try {
      await stageScreenCommand(leafId, target, primary.inspectCommand);
      if (currentRecord.current === record) {
        toast({ title: "Context check staged", message: "Review it in the terminal, then press Enter to run.", variant: "info" });
      }
    } catch (error) {
      if (currentRecord.current === record) {
        toast({ title: "Could not stage context check", message: error instanceof Error ? error.message : "Return to a verified empty prompt in this terminal and try again.", variant: "error" });
      }
    } finally {
      staging.current = false;
      setIsStaging(false);
    }
  };

  return (
    <div className="terminal-action-strip flex h-7 shrink-0 items-center gap-1.5 overflow-hidden rounded-lg border border-amber-400/35 bg-amber-400/[0.07] px-2.5 font-mono text-[11.5px]">
      <span className="size-1.5 shrink-0 rounded-full bg-amber-400 shadow-[0_0_5px_rgba(251,191,36,0.55)]" />
      <span className="shrink-0 font-semibold uppercase tracking-[0.12em] text-amber-300">environment</span>
      <span className="min-w-0 truncate text-foreground/90" title={label}>{label}</span>
      {record.targets.length > 1 ? <span className="shrink-0 text-amber-300/80">+{record.targets.length - 1}</span> : null}
      <span className="min-w-0 shrink truncate text-muted-foreground" title={displayedCommand}>· {commandLabel(displayedCommand)}</span>

      <div className="min-w-1 flex-1" />

      {primary.inspectCommand ? <button
        type="button"
        onClick={() => { void stageInspection(); }}
        disabled={isStaging}
        className="shrink-0 rounded-md px-1.5 py-0.5 text-amber-300/90 transition-colors hover:bg-amber-400/10 hover:text-amber-200 disabled:opacity-50"
        title={`Stage: ${primary.inspectCommand}`}
      >
        verify context
      </button> : null}
      <button
        type="button"
        onClick={() => clearEnvironmentWarning(leafId)}
        className="terminal-strip-dismiss"
        title="Acknowledge and dismiss environment warning"
        aria-label="Acknowledge and dismiss environment warning"
      >
        <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.75} />
      </button>
    </div>
  );
}
