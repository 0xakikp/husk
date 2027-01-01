import { readDirScoped, readFileScoped } from "../fs";
import { callMcpTool } from "../mcp/client";
import { mcpCommandLine, mcpServerFingerprint, type McpBinding } from "../mcp/binding";
import { mcpServerTools } from "../mcp/servers";
import { loadMcpServers } from "../mcp/store";
import { addPendingEdit, applyPendingEdit, getPendingEdits, isAutoApplyEligibleChecked, removePendingEdit, replaceVerifiedEdit, type PendingEdit } from "./pendingEdits";
import {
  buildCodebaseIndex,
  formatSearchResults,
  searchCodebase,
  searchCodebaseNative,
} from "./codebaseSearch";
import { normalizeWorkspacePath, resolveWorkspacePath } from "./workspaceScope";
import { addPendingMcpAction } from "./pendingActions";
import { loadProjectLensSnapshot } from "./projectLens";
import { sshReadDirScoped, sshReadFileScoped } from "../remote/remoteFs";
import { getActiveRemoteTerminal } from "./terminalContext";
import { loadRemoteProjectLensSnapshot } from "./remoteProjectLens";
import { scanForSecrets } from "./contextItems";
import { credentialFilePath, dataReadPath } from "../guard/classifyArgs";
import { getAllSessions } from "./sessionStore";
import { integrationRefusal } from "../guard/externalAgents";
import {
  normalizeRemoteWorkspace,
  resolveRemoteWorkspacePath,
  type RemoteWorkspaceScope,
} from "./remoteWorkspace";

const MCP_RESULT_LIMIT = 16_384;

/**
 * The one local boundary for model-requested work. Providers can differ in how
 * they formulate a request (native API tool call or a signed-in CLI proposal),
 * but they never receive raw filesystem, terminal, keychain, or MCP access.
 */
export type HuskActionRequest =
  | { kind: "workspace.read"; path: string }
  | { kind: "workspace.list"; path: string }
  | { kind: "workspace.inspect" }
  | { kind: "workspace.search"; query: string; limit?: number }
  | { kind: "workspace.write"; path: string; content: string }
  | { kind: "workspace.edit"; path: string; search: string; replace: string }
  | { kind: "workspace.revertEdit"; path: string }
  | { kind: "mcp.call"; serverId: string; toolName: string; input: Record<string, unknown>; binding?: McpBinding };

export type HuskActionContext = {
  sessionId?: string;
  workspaceRoot?: string | null;
  remoteWorkspace?: RemoteWorkspaceScope | null;
  fileToolsEnabled: boolean;
  mcpToolsEnabled: boolean;
  /** A user has explicitly approved a non-read-only integration request. */
  confirmMcpCall?: boolean;
  /** Explicit per-chat write consent. Reading a workspace does not grant it. */
  workspaceEditAccess?: boolean;
  autoApply?: boolean;
  signal?: AbortSignal;
};

type WorkspaceScope =
  | { kind: "local"; root: string; resolved: string }
  | { kind: "remote"; root: string; resolved: string; host: string };

export type HuskActionResult = {
  state: "complete" | "queued" | "refused" | "error";
  summary: string;
  /** Sent back to a planning model, never used as an instruction itself. */
  result?: string;
  activity: string;
};

function workspaceScope(context: HuskActionContext, path?: string): WorkspaceScope | HuskActionResult {
  const remote = normalizeRemoteWorkspace(context.remoteWorkspace);
  if (remote) {
    const activeRemote = getActiveRemoteTerminal();
    if (!activeRemote.isRemote || activeRemote.host !== remote.host) {
      return {
        state: "refused",
        summary: "Remote workspace is not connected",
        result: `Refused: focus the SSH terminal for ${remote.host} before Glyph accesses ${remote.path}.`,
        activity: "remote workspace scope",
      };
    }
    const resolved = resolveRemoteWorkspacePath(path ?? ".", remote.path);
    if (!resolved) {
      return {
        state: "refused",
        summary: "Path outside remote workspace",
        result: `Refused: ${path || "that path"} is outside the selected remote workspace (${remote.host}:${remote.path}).`,
        activity: "remote workspace scope",
      };
    }
    return { kind: "remote", root: remote.path, resolved, host: remote.host };
  }
  const root = normalizeWorkspacePath(context.workspaceRoot ?? null);
  if (!root) {
    return {
      state: "refused",
      summary: "No workspace selected",
      result: "Refused: this chat has no workspace selected. Ask the user to choose one from the chat header.",
      activity: "workspace scope",
    };
  }
  const resolved = resolveWorkspacePath(path ?? ".", root);
  if (!resolved) {
    return {
      state: "refused",
      summary: "Path outside workspace",
      result: `Refused: ${path || "that path"} is outside the selected workspace (${root}).`,
      activity: "workspace scope",
    };
  }
  return { kind: "local", root, resolved };
}

function isScopeResult(value: ReturnType<typeof workspaceScope>): value is HuskActionResult {
  return "state" in value;
}

/** Why a file the model asks for is never read for it unreviewed: its name
 *  or kind marks credentials, or it is a log, export, dump or database whose
 *  contents can be customer data, the rule the Guard applies to a command
 *  that prints one (review M2). */
function sensitiveSource(path: string): "secrets" | "data" | null {
  if (scanForSecrets(path, path).length || credentialFilePath(path)) return "secrets";
  return dataReadPath(path) ? "data" : null;
}

const SENSITIVE_REVIEW_GUIDANCE = "Do not repeat the action or retrieve the same content through another tool. Ask the user to attach a reviewed, redacted excerpt through the normal chat attachment review if it is needed. Secret detection is best-effort, not a guarantee.";

/** The attachment review does not authorize later, unseen tool results. Keep
 * potentially sensitive source names and payloads out of model-facing results
 * until the user explicitly supplies an excerpt using that existing review.
 * Preserve the actual operation state: withholding output cannot undo an MCP
 * side effect, and must not make a successful operation look safe to retry. */
function protectToolResult(result: HuskActionResult, activity: string, sources: readonly string[] = []): HuskActionResult {
  const text = [result.summary, result.activity, result.result ?? ""].join("\n");
  if (!scanForSecrets("", text).length && !sources.some((source) => sensitiveSource(source) !== null)) return result;
  const outcome = result.state === "complete"
    ? "The requested action completed, but its output was withheld because its source or content may contain sensitive data."
    : "The requested action reported an error, but its error details were withheld because they may contain sensitive data. The action was attempted and may already have had side effects.";
  return {
    state: result.state,
    summary: result.state === "complete" ? "Completed; sensitive output withheld" : "Failed; sensitive output withheld",
    result: `${outcome} ${SENSITIVE_REVIEW_GUIDANCE}`,
    activity,
  };
}

function fail(activity: string, error: unknown): HuskActionResult {
  const message = error instanceof Error ? error.message : String(error);
  return protectToolResult({ state: "error", summary: message, result: `Error: ${message}`, activity }, activity);
}

function mcpResultToString(result: unknown): string {
  if (result == null) return "";
  if (typeof result === "string") return result;
  const record = result as Record<string, unknown>;
  if (Array.isArray(record.content)) {
    return record.content.map((item) => {
      const value = item as Record<string, unknown>;
      if (value.type === "text" && typeof value.text === "string") return value.text;
      if (value.type === "image" || value.type === "audio") return `[${value.type} data]`;
      if (value.type === "resource") return "[resource]";
      return JSON.stringify(value);
    }).join("\n");
  }
  return record.isError ? `Error: ${JSON.stringify(record)}` : JSON.stringify(result, null, 2);
}

function checkCancellation(context: HuskActionContext): void {
  if (context.signal?.aborted) throw new Error("The request was cancelled; no further actions will run.");
}

async function readExisting(scope: WorkspaceScope): Promise<string | null> {
  try {
    return scope.kind === "remote"
      ? await sshReadFileScoped(scope.host, scope.root, scope.resolved)
      : await readFileScoped(scope.resolved, scope.root);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // Permission, size-limit, disconnection and symlink errors are not evidence
    // that a file is absent. In particular never turn a truncated read into an
    // overwrite or a misleading create proposal.
    if (/no such file or directory|os error 2\b/i.test(message)) return null;
    throw error;
  }
}

async function proposeEdit(
  edit: Omit<PendingEdit, "id" | "timestamp">,
  context: HuskActionContext,
  label: string,
): Promise<HuskActionResult> {
  checkCancellation(context);
  const pending = addPendingEdit(edit);
  const activity = edit.operation === "create" ? "propose file" : edit.operation === "overwrite" ? "propose overwrite" : "propose edit";
  if (context.autoApply && await isAutoApplyEligibleChecked(pending)) {
    checkCancellation(context);
    const applied = await applyPendingEdit(pending, { signal: context.signal });
    if (applied.ok) {
      removePendingEdit(pending.id);
      return { state: "complete", summary: `Applied ${label}`, result: `Applied ${label}. The change is recorded and can be undone while unchanged.`, activity: "apply edit" };
    }
    return { state: "error", summary: `Could not apply ${label}`, result: `Error: ${applied.reason}. The proposal remains available for review.`, activity };
  }
  return { state: "queued", summary: `${label} is ready for review`, result: "The file was not changed. Glyph queued a diff for review.", activity };
}

/** Execute or queue one request under the same policy for every provider. */
export async function executeHuskAction(
  request: HuskActionRequest,
  context: HuskActionContext,
): Promise<HuskActionResult> {
  if (context.signal?.aborted) return { state: "refused", summary: "Request cancelled", result: "Refused: this request was cancelled.", activity: request.kind };
  if (request.kind.startsWith("workspace.") && !context.fileToolsEnabled) {
    return {
      state: "refused",
      summary: "Workspace actions are disabled",
      result: "Refused: workspace actions are disabled in Settings → Agents.",
      activity: "workspace action",
    };
  }
  if ((request.kind === "workspace.write" || request.kind === "workspace.edit") && context.workspaceEditAccess !== true) {
    return { state: "refused", summary: "Workspace edits are disabled", result: "Refused: ask the user to enable workspace edits for this chat before proposing changes.", activity: "workspace edit" };
  }

  try {
    switch (request.kind) {
      case "workspace.read": {
        const scope = workspaceScope(context, request.path);
        if (isScopeResult(scope)) return scope;
        const sensitive = sensitiveSource(scope.resolved);
        if (sensitive) {
          return {
            state: "refused",
            summary: "Sensitive file needs review",
            result: `Glyph did not read this file because ${sensitive === "data"
              ? "logs, exports, dumps and databases can contain customer data"
              : "its name may identify sensitive data"}. ${SENSITIVE_REVIEW_GUIDANCE}`,
            activity: "read file",
          };
        }
        const content = scope.kind === "remote"
          ? await sshReadFileScoped(scope.host, scope.root, scope.resolved)
          : await readFileScoped(scope.resolved, scope.root);
        return protectToolResult({ state: "complete", summary: `Read ${request.path}`, result: content, activity: "read file" }, "read file", [scope.resolved]);
      }
      case "workspace.list": {
        const scope = workspaceScope(context, request.path);
        if (isScopeResult(scope)) return scope;
        const entries = scope.kind === "remote"
          ? await sshReadDirScoped(scope.host, scope.root, scope.resolved)
          : await readDirScoped(scope.resolved, scope.root);
        const shown = entries.slice(0, 200);
        const result = entries.length
          ? `${shown.map((entry: { is_dir: boolean; name: string }) => `- ${entry.is_dir ? "[dir]" : "[file]"} ${entry.name}${entry.is_dir ? "/" : ""}`).join("\n")}${entries.length > shown.length ? `\n… ${entries.length - shown.length} more entries not shown` : ""}`
          : "Directory is empty.";
        return protectToolResult({ state: "complete", summary: `Listed ${request.path}`, result, activity: "list files" }, "list files");
      }
      case "workspace.inspect": {
        const scope = workspaceScope(context);
        if (isScopeResult(scope)) return scope;
        const snapshot = scope.kind === "remote"
          ? await loadRemoteProjectLensSnapshot({ kind: "ssh", host: scope.host, path: scope.root }, true)
          : await loadProjectLensSnapshot(scope.root, true);
        return protectToolResult({
          state: "complete",
          summary: `Inspected ${snapshot.name}`,
          result: snapshot.context,
          activity: "Project Lens",
        }, "Project Lens", snapshot.sources);
      }
      case "workspace.search": {
        const scope = workspaceScope(context);
        if (isScopeResult(scope)) return scope;
        if (scope.kind === "remote") {
          return {
            state: "refused",
            summary: "Remote search needs a narrower request",
            result: "Remote workspace search does not crawl the server. List a folder or read a named file instead.",
            activity: "search remote workspace",
          };
        }
        // Native engine first (.gitignore-aware, no per-request index). The
        // JavaScript index stays as a fallback if the native search fails.
        let results;
        try {
          results = (await searchCodebaseNative(scope.root, request.query, request.limit ?? 10, context.signal)).results;
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") throw error;
          // Use this request's fresh snapshot. Another chat may build an index
          // at the same time, and files may change between searches.
          const index = await buildCodebaseIndex(scope.root, { signal: context.signal });
          results = searchCodebase(request.query, request.limit ?? 10, index);
        }
        checkCancellation(context);
        return protectToolResult({
          state: "complete",
          summary: `Searched workspace for ${request.query}`,
          result: formatSearchResults(results),
          activity: "search workspace",
        }, "search workspace", results.map((result) => result.path));
      }
      case "workspace.write": {
        const scope = workspaceScope(context, request.path);
        if (isScopeResult(scope)) return scope;
        const existing = await readExisting(scope);
        return await proposeEdit({ path: scope.resolved, search: existing ?? "", replace: request.content,
          operation: existing === null ? "create" : "overwrite", sessionId: context.sessionId, workspaceRoot: scope.root,
          ...(scope.kind === "remote" ? { remoteHost: scope.host } : {}) }, context,
        `${existing === null ? "Creation" : "Overwrite"} of ${request.path}`);
      }
      case "workspace.edit": {
        const scope = workspaceScope(context, request.path);
        if (isScopeResult(scope)) return scope;
        const content = await readExisting(scope);
        if (content === null) {
          return { state: "error", summary: `File not found: ${request.path}`, result: `Error: file not found: ${request.path}`, activity: "propose edit" };
        }
        replaceVerifiedEdit(content, request);
        return await proposeEdit({ path: scope.resolved, search: request.search, replace: request.replace,
          operation: "edit", sessionId: context.sessionId, workspaceRoot: scope.root,
          ...(scope.kind === "remote" ? { remoteHost: scope.host } : {}) }, context, `Edit to ${request.path}`);
      }
      case "workspace.revertEdit": {
        const scope = workspaceScope(context, request.path);
        if (isScopeResult(scope)) return scope;
        checkCancellation(context);
        const matching = getPendingEdits().filter((edit) => edit.path === scope.resolved && edit.workspaceRoot === scope.root && edit.remoteHost === (scope.kind === "remote" ? scope.host : undefined) && edit.sessionId === context.sessionId);
        matching.forEach((edit) => removePendingEdit(edit.id));
        return {
          state: "complete",
          summary: matching.length ? `Discarded ${matching.length} pending edit${matching.length === 1 ? "" : "s"}` : "No pending edit found",
          result: matching.length ? `Discarded ${matching.length} pending edit proposal(s) for ${request.path}.` : `No pending edit proposal found for ${request.path}.`,
          activity: "discard edit",
        };
      }
      case "mcp.call": {
        if (!context.mcpToolsEnabled) {
          return { state: "refused", summary: "Connected tools are disabled", result: "Refused: connected MCP tools are disabled in Settings → Agents.", activity: "MCP action" };
        }
        const server = loadMcpServers().find((item) => item.id === request.serverId && item.enabled);
        if (!server) {
          return { state: "error", summary: "MCP tool is unavailable", result: "Error: this integration is not enabled. Turn it on in Settings → Integrations.", activity: "MCP action" };
        }
        const actionLabel = `${server.name} · ${request.toolName}`;
        /* A generic MCP declaration cannot reliably tell us whether a request
           mutates remote state. Only an explicitly read-only integration can
           execute inline; every other call uses the visible approval queue. */
        // Phase 09 audit: `readOnly` is a plain config flag, so an edited or
        // imported config could mark any server read-only. Only the built-in
        // GitHub integration, which enforces GITHUB_READ_ONLY itself, may skip
        // the queue.
        const inlineReadOnly = server.readOnly === true && server.integration === "github";
        // Production Guard (Phase 12 audit): no other integration runs where
        // the work is Production protected; asked when proposed and again
        // when an approval runs it.
        if (!inlineReadOnly) {
          // A tool call from an API model carries no workspace; the
          // conversation's own is the one it works in.
          const workspace = context.workspaceRoot ?? (context.sessionId ? getAllSessions().find((item) => item.id === context.sessionId)?.workspacePath : undefined);
          const refusal = await integrationRefusal(server.name, workspace);
          if (refusal) return { state: "refused", summary: `${server.name} does not run where the work is Production protected`, result: `Nothing ran: ${refusal}`, activity: actionLabel };
          checkCancellation(context);
        }
        const runsNow = inlineReadOnly || context.confirmMcpCall === true;
        // PRODUCTION_GUARD gap 8: an approval is for the program, arguments,
        // folder and environment shown on its card, and the tool as declared
        // then. Glyph queues its own binding (below), so a binding that came
        // with a request can only make it refuse; an approval without one is
        // refused, and a changed configuration is refused before anything
        // starts, so an approval never launches a program it did not show.
        if (context.confirmMcpCall === true && !inlineReadOnly && !request.binding) {
          return { state: "refused", summary: `${actionLabel} was not approved as proposed`, result: "Nothing ran: this approval is not bound to the integration's configuration. Ask again if you still need it.", activity: actionLabel };
        }
        if (request.binding && request.binding.server !== await mcpServerFingerprint(server)) {
          return { state: "refused", summary: `${server.name} changed`, result: "Nothing ran: this integration's configuration changed since the action was proposed. Ask again if you still need it.", activity: actionLabel };
        }
        checkCancellation(context);
        // A call needs the server running, started now if it is not; a
        // proposal needs only the tool as declared for this configuration.
        let known: Awaited<ReturnType<typeof mcpServerTools>>;
        try {
          known = await mcpServerTools(server, { start: runsNow });
        } catch (error) {
          return { state: "error", summary: `${server.name} did not start`, result: `Nothing ran: ${error instanceof Error ? error.message : String(error)}`, activity: actionLabel };
        }
        checkCancellation(context);
        const declared = known.tools.find((item) => item.name === request.toolName);
        if (!declared) {
          return { state: "error", summary: "MCP tool is unavailable", result: `Error: ${server.name} does not offer ${request.toolName}. Nothing ran.`, activity: actionLabel };
        }
        if (request.binding && request.binding.tool !== declared.fingerprint) {
          return { state: "refused", summary: `${actionLabel} changed`, result: "Nothing ran: the integration now declares this tool differently than when the action was proposed. Ask again if you still need it.", activity: actionLabel };
        }
        if (!runsNow) {
          const binding: McpBinding = { server: known.fingerprint, tool: declared.fingerprint, commandLine: mcpCommandLine(server) };
          addPendingMcpAction({ request: { ...request, binding }, sessionId: context.sessionId, label: actionLabel });
          return {
            state: "queued",
            summary: `${actionLabel} needs approval`,
            result: "Glyph queued this integration action for approval. It has not run yet.",
            activity: actionLabel,
          };
        }
        checkCancellation(context);
        const response = await callMcpTool(request.serverId, request.toolName, request.input);
        // Same bound as the approval-queue path, so one call cannot flood the
        // model's context.
        const fullOutput = mcpResultToString(response);
        const output = fullOutput.length <= MCP_RESULT_LIMIT ? fullOutput : `${fullOutput.slice(0, MCP_RESULT_LIMIT)}\n[Result truncated]`;
        if (response && typeof response === "object" && (response as { isError?: unknown }).isError === true) {
          return protectToolResult({ state: "error", summary: `${actionLabel} failed`, result: output || "The integration reported an error.", activity: actionLabel }, "MCP action", [actionLabel]);
        }
        // The tool may already have completed externally. Report its result
        // honestly; the cancelled signal still gates every subsequent action.
        return protectToolResult({ state: "complete", summary: `${actionLabel} completed`, result: output, activity: actionLabel }, "MCP action", [actionLabel]);
      }
    }
  } catch (error) {
    return fail(request.kind, error);
  }
}

export function actionCapabilitySummary(context: Pick<HuskActionContext, "workspaceRoot" | "remoteWorkspace" | "fileToolsEnabled" | "mcpToolsEnabled">): string {
  const parts: string[] = [];
  if (context.fileToolsEnabled) parts.push(context.remoteWorkspace ? "remote workspace" : context.workspaceRoot ? "workspace" : "workspace (select folder)");
  if (context.mcpToolsEnabled) parts.push("integrations");
  parts.push("reviewed changes");
  return parts.join(" · ");
}
