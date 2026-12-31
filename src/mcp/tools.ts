import { jsonSchema, tool, type Tool } from "ai";
import { connectedMcpServerIds, disconnectMcpServer, type McpDiscoveredTool } from "./client";
import { loadMcpServers } from "./store";
import { mcpServerTools } from "./servers";
import { mcpCommandLine } from "./binding";
import { executeHuskAction, type HuskActionContext } from "../ai/actionBroker";

let cachedDiscovered: McpDiscoveredTool[] = [];

/**
 * AI SDK tools for every enabled MCP server. Nothing starts for a server whose
 * tools are known for its current configuration, running or recorded; one is
 * started only to discover them (servers.ts). Each tool carries the binding
 * the model saw, which the broker checks before it queues or runs a call.
 */
export async function buildMcpTools(actionContext: Pick<HuskActionContext, "sessionId" | "signal"> = {}): Promise<Record<string, Tool>> {
  actionContext.signal?.throwIfAborted();
  const enabled = loadMcpServers().filter((c) => c.enabled);

  // Stop servers that are no longer enabled.
  const enabledIds = new Set(enabled.map((c) => c.id));
  for (const id of connectedMcpServerIds()) {
    if (!enabledIds.has(id)) await disconnectMcpServer(id);
  }

  const offered: McpDiscoveredTool[] = [];
  const result: Record<string, Tool> = {};
  for (const config of enabled) {
    actionContext.signal?.throwIfAborted();
    let known: Awaited<ReturnType<typeof mcpServerTools>>;
    try {
      known = await mcpServerTools(config, { start: false });
    } catch (e) {
      // Reported on the health surface; the other servers still offer theirs.
      console.warn(`[mcp] failed to start ${config.name}:`, e);
      continue;
    }
    const commandLine = mcpCommandLine(config);
    for (const t of known.tools) {
      offered.push(t);
      const binding = { server: known.fingerprint, tool: t.fingerprint, commandLine };
      result[`mcp_${t.serverId}_${t.name}`] = tool({
        description: `[${t.serverName}] ${t.description ?? t.name}`,
        inputSchema: jsonSchema(t.inputSchema as unknown as Record<string, unknown>),
        execute: async (input, options) => {
          actionContext.signal?.throwIfAborted();
          options.abortSignal?.throwIfAborted();
          return executeHuskAction(
            { kind: "mcp.call", serverId: t.serverId, toolName: t.name, input: input as Record<string, unknown>, binding },
            { ...actionContext, signal: options.abortSignal ?? actionContext.signal, fileToolsEnabled: false, mcpToolsEnabled: true },
          );
        },
      });
    }
  }
  cachedDiscovered = offered;
  return result;
}

export function getMcpToolMeta(): Array<{
  serverId: string;
  serverName: string;
  name: string;
  description?: string;
}> {
  return cachedDiscovered.map((t) => ({
    serverId: t.serverId,
    serverName: t.serverName,
    name: t.name,
    description: t.description,
  }));
}
