import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { TauriMcpTransport, type TauriMcpTransportOptions } from "./transport";
import { GlyphJsonSchemaValidator } from "./jsonSchemaValidator";
import { mcpToolFingerprint } from "./binding";

/** A tool as a server declared it, with that declaration's fingerprint. */
export type McpDiscoveredTool = Tool & { serverId: string; serverName: string; fingerprint: string };

/** A live server: its client, the configuration it was started with, and the
 *  tools it declared then. */
type Connection = { client: Client; fingerprint: string; tools: McpDiscoveredTool[] };

const connections = new Map<string, Connection>();

/** Start an MCP server for `fingerprint`, its configuration, and discover its
 *  tools. Any earlier connection for the server is closed first. */
export async function connectMcpServer(
  serverId: string,
  serverName: string,
  options: TauriMcpTransportOptions,
  fingerprint: string,
): Promise<McpDiscoveredTool[]> {
  await disconnectMcpServer(serverId);

  const requestedExitHandler = options.onExit;
  let client: Client | undefined;
  const transport = new TauriMcpTransport({
    ...options,
    onExit: (error) => {
      if (connections.get(serverId)?.client === client) connections.delete(serverId);
      requestedExitHandler?.(error);
    },
  });
  // The SDK's default validator compiles schemas with new Function, which the
  // Content Security Policy refuses; this one interprets them.
  client = new Client({ name: "huskv2", version: "1.0.0" }, { jsonSchemaValidator: new GlyphJsonSchemaValidator() });
  await client.connect(transport);

  try {
    const toolsResult = await client.listTools();
    const tools: McpDiscoveredTool[] = await Promise.all((toolsResult.tools ?? []).map(async (t) => ({
      ...t,
      serverId,
      serverName,
      fingerprint: await mcpToolFingerprint(t),
    })));
    connections.set(serverId, { client, fingerprint, tools });
    return tools;
  } catch (error) {
    try { await client.close(); } catch { /* already gone */ }
    throw error;
  }
}

export async function disconnectMcpServer(serverId: string): Promise<void> {
  const connection = connections.get(serverId);
  if (!connection) return;
  connections.delete(serverId);
  try {
    await connection.client.close();
  } catch {
    // ignore
  }
}

/** The live connection's configuration and tools, if the server is running. */
export function mcpConnection(serverId: string): { fingerprint: string; tools: McpDiscoveredTool[] } | undefined {
  const connection = connections.get(serverId);
  return connection ? { fingerprint: connection.fingerprint, tools: connection.tools } : undefined;
}

export async function callMcpTool(
  serverId: string,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const connection = connections.get(serverId);
  if (!connection) throw new Error(`MCP server ${serverId} is not connected`);
  return connection.client.callTool({ name, arguments: args });
}

/** The servers running now. */
export function connectedMcpServerIds(): string[] {
  return [...connections.keys()];
}

export async function disconnectAllMcpServers(): Promise<void> {
  for (const id of [...connections.keys()]) await disconnectMcpServer(id);
}
