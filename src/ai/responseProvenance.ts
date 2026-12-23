import type { AiReplyTrace } from "./sessionStore";

/* One description of a stored reply trace, shared by every Ask Glyph surface
   (docked, full workspace and the detached window). It reads only the trace
   saved with that reply, never the conversation's current settings, so an old
   answer keeps stating what actually produced it.

   Presentation only: provider and model labels, the access granted, workspace
   path, context labels and sizes, and tool names and states. Never context
   contents, prompts, credentials or endpoints. */

export type ProvenanceRow = {
  key: "model" | "mode" | "access" | "workspace" | "context" | "tools" | "history" | "limit";
  label: string;
  value: string;
  /** Secondary lines, such as a full path or each context source. */
  items?: string[];
  /** Paths and identifiers render in the code face. */
  code?: boolean;
};

export type ResponseProvenance = {
  /** The compact summary for the action row, e.g. "glyph-fixture · API · 2 sources". */
  summary: string;
  /** Spoken name for the Details control. */
  label: string;
  rows: ProvenanceRow[];
};

export function formatTraceBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

function providerName(label: string): string {
  return label.replace(/\s*\(my subscription\)\s*/i, "").trim() || label;
}

function folderName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  return trimmed.split(/[\\/]/).pop() || trimmed;
}

export function describeAccess(trace: AiReplyTrace): { value: string; items: string[] } {
  if (trace.workspaceAutoApply) {
    return { value: "Auto-apply enabled", items: ["Eligible proposals could apply in memory without a review step", "Glyph actions available"] };
  }
  if (trace.workspaceEditAccess === true) {
    return { value: "Reviewed changes", items: ["Workspace changes are proposed for your review before they apply", "Glyph actions available"] };
  }
  if (trace.workspaceEditAccess === false) {
    return { value: "Read-only", items: ["No workspace changes were permitted for this reply", "Glyph actions available"] };
  }
  /* Replies saved before edit access was recorded: state only what was
     guaranteed then, rather than guessing. */
  return { value: "Reviewed changes", items: ["Recorded before edit access was saved per reply", "Glyph actions available"] };
}

export function describeResponseProvenance(trace: AiReplyTrace): ResponseProvenance {
  const name = providerName(trace.providerLabel);
  const mode = trace.mode === "subscription" ? "Signed-in" : "API";
  const sources = trace.context.length;
  const total = trace.context.reduce((sum, item) => sum + (Number.isFinite(item.bytes) ? item.bytes : 0), 0);
  const access = describeAccess(trace);
  const rows: ProvenanceRow[] = [
    { key: "model", label: "Model", value: trace.modelLabel, items: [trace.providerLabel], code: true },
    { key: "mode", label: "Mode", value: trace.mode === "subscription" ? `Signed-in ${name} subscription` : `${name} API` },
    { key: "access", label: "Access", value: access.value, items: access.items },
  ];
  if (trace.remoteWorkspace) {
    rows.push({ key: "workspace", label: "Workspace", value: `${folderName(trace.remoteWorkspace.path)} on ${trace.remoteWorkspace.host}`,
      items: [`SSH ${trace.remoteWorkspace.host}:${trace.remoteWorkspace.path}`], code: true });
  } else if (trace.workspacePath) {
    rows.push({ key: "workspace", label: "Workspace", value: folderName(trace.workspacePath), items: [trace.workspacePath], code: true });
  } else {
    rows.push({ key: "workspace", label: "Workspace", value: "General chat · no workspace selected" });
  }
  rows.push(sources
    ? { key: "context", label: "Context", value: `${sources} ${sources === 1 ? "source" : "sources"} · ${formatTraceBytes(total)}`,
        items: trace.context.map((item) => `${item.label} · ${formatTraceBytes(item.bytes)}`) }
    : { key: "context", label: "Context", value: "Message only" });
  if (trace.tools.length) {
    const label = (state: AiReplyTrace["tools"][number]["state"]) => state === "complete" ? "done" : state;
    rows.push({ key: "tools", label: "Tools", value: `${trace.tools.length} ${trace.tools.length === 1 ? "action" : "actions"}`,
      items: trace.tools.map((tool) => `${tool.name} · ${label(tool.state)}`) });
  }
  // Recorded since output budgets became task-aware; older replies have none.
  const limit = trace.replyLimit;
  if (limit && Number.isFinite(limit.tokens) && limit.tokens > 0) {
    rows.push({ key: "limit", label: "Reply limit", value: `${Math.floor(limit.tokens).toLocaleString("en-US")} tokens`,
      items: [typeof limit.reason === "string" ? limit.reason.slice(0, 80) : "Recorded"] });
  }
  if (trace.historyMessagesOmitted) {
    rows.push({ key: "history", label: "History", value: `${trace.historyMessagesOmitted} older messages omitted from this request`, items: ["The full chat is still saved"] });
  }
  const summary = [trace.modelLabel, mode, sources ? `${sources} ${sources === 1 ? "source" : "sources"}` : "no context"].join(" · ");
  return {
    summary,
    label: `Response details: ${trace.providerLabel}, ${trace.modelLabel}, ${access.value}, ${sources ? `${sources} context ${sources === 1 ? "source" : "sources"}` : "message only"}`,
    rows,
  };
}
