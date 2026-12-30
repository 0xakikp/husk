import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { HugeiconsIcon } from "@hugeicons/react";
import "./terminalControls.css";
import { Cancel01Icon, Copy01Icon } from "@hugeicons/core-free-icons";

import { toast } from "../toast";
import { clearPorts, serverName, usePorts } from "./portStore";

function compactUrl(value: string): string {
  try {
    const parsed = new URL(value);
    return `${parsed.host}${parsed.pathname === "/" ? "" : parsed.pathname}`;
  } catch {
    return value;
  }
}

/** A detected endpoint is a convenience, not a claimed health check: the
 *  address a command printed, and the server that printed it when the
 *  command says which (Vite, Next.js, …). Opening it is a quick preview. */
export function PortDetectedStrip({
  leafId,
  onOpenBrowser,
}: {
  leafId: number | null;
  onOpenBrowser: (url: string) => void;
}) {
  const record = usePorts(leafId);
  if (!record || leafId == null) return null;
  const primary = record.urls[0];
  if (!primary) return null;
  const name = serverName(record.command);

  const copy = () => {
    void writeText(primary)
      .then(() => toast({ title: "Local URL copied", variant: "info" }))
      .catch(() => toast({ title: "Could not copy URL", variant: "error" }));
  };

  return (
    <div className="terminal-action-strip flex h-7 shrink-0 items-center gap-1.5 overflow-hidden rounded-lg border border-border/70 bg-background/50 px-2.5 font-mono text-[11.5px]">
      <span className="size-1.5 shrink-0 rounded-full bg-[var(--status-success)]" aria-hidden="true" />
      <span className="shrink-0 font-sans font-semibold text-foreground">{name ?? "Local server"}</span>
      <span className="min-w-0 truncate text-muted-foreground" title={primary}>{compactUrl(primary)}</span>
      {record.urls.length > 1 ? <span className="shrink-0 text-muted-foreground/75">+{record.urls.length - 1}</span> : null}

      <div className="min-w-1 flex-1" />

      <button
        type="button"
        onClick={() => onOpenBrowser(primary)}
        className="shrink-0 rounded-md px-1.5 py-0.5 font-sans text-foreground transition-colors hover:bg-muted/45"
        title={`Preview ${primary} in a Glyph tab`}
      >
        open preview
      </button>
      <button
        type="button"
        onClick={copy}
        className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-sans text-muted-foreground transition-colors hover:bg-muted/45 hover:text-foreground"
        title="Copy local URL"
      >
        <HugeiconsIcon icon={Copy01Icon} size={10} strokeWidth={1.75} />
        copy
      </button>
      <button
        type="button"
        onClick={() => clearPorts(leafId)}
        className="terminal-strip-dismiss"
        title="Dismiss detected local server"
        aria-label="Dismiss detected local server"
      >
        <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.75} />
      </button>
    </div>
  );
}
