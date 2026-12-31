import { connectMcpServer, disconnectMcpServer, mcpConnection, type McpDiscoveredTool } from "./client";
import { mcpServerFingerprint } from "./binding";
import { reportMcpConnecting, reportMcpResult } from "./health";
import { resolveMcpServerEnv, type McpServerConfig } from "./store";

/**
 * Servers start on demand (PRODUCTION_GUARD gap 8). A server is started to
 * discover its tools once for each configuration, and those declarations are
 * kept, so a later message offers them without starting anything. It starts
 * again only when a tool is called and it is not already running, or when its
 * configuration changes. Before, every message restarted every enabled server.
 */

export const MCP_TOOL_CACHE_KEY = "huskv2.mcp.tools";
const MAX_TOOLS = 256;
const MAX_CACHE_CHARS = 512_000;

type CachedTool = Pick<McpDiscoveredTool, "name" | "description" | "inputSchema" | "annotations" | "fingerprint">;
type CacheEntry = { server: string; tools: CachedTool[] };

function readCache(): Record<string, CacheEntry> {
  try {
    const raw = localStorage.getItem(MCP_TOOL_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) as unknown : null;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, CacheEntry> : {};
  } catch {
    return {};
  }
}

function validTool(value: unknown): value is CachedTool {
  if (!value || typeof value !== "object") return false;
  const tool = value as Record<string, unknown>;
  return typeof tool.name === "string" && tool.name.length > 0 && tool.name.length <= 256
    && typeof tool.fingerprint === "string" && /^[0-9a-f]{64}$/.test(tool.fingerprint)
    && (tool.description === undefined || typeof tool.description === "string")
    && !!tool.inputSchema && typeof tool.inputSchema === "object";
}

/** The tools recorded for this server's configuration, or null: anything
 *  missing, damaged or recorded for another configuration is not used. */
export function cachedMcpTools(server: Pick<McpServerConfig, "id" | "name">, fingerprint: string): McpDiscoveredTool[] | null {
  const entry = readCache()[server.id];
  if (!entry || entry.server !== fingerprint || !Array.isArray(entry.tools) || entry.tools.length > MAX_TOOLS || !entry.tools.every(validTool)) return null;
  return entry.tools.map((tool) => ({ ...tool, serverId: server.id, serverName: server.name }) as McpDiscoveredTool);
}

function writeCache(serverId: string, entry: CacheEntry | null): void {
  const cache = readCache();
  if (entry) cache[serverId] = entry;
  else delete cache[serverId];
  const text = JSON.stringify(cache);
  try {
    if (text.length > MAX_CACHE_CHARS) {
      // Too large to keep: forget this server's record rather than the others'.
      delete cache[serverId];
      localStorage.setItem(MCP_TOOL_CACHE_KEY, JSON.stringify(cache));
      return;
    }
    localStorage.setItem(MCP_TOOL_CACHE_KEY, text);
  } catch {
    // Storage unavailable: the next launch discovers the tools again.
  }
}

/** Settings' check: start the server now, stopping it first if it is running,
 *  so its tools are discovered and recorded again. The result, and any error
 *  verbatim, is reported on the health surface. */
export async function testMcpConnection(server: McpServerConfig): Promise<void> {
  await disconnectMcpServer(server.id);
  try {
    await mcpServerTools(server, { start: true });
  } catch {
    // Reported on the health surface.
  }
}

/** Forget a removed server's tools. */
export function forgetMcpTools(serverId: string): void {
  writeCache(serverId, null);
}

/**
 * The server's tools for its current configuration, with that configuration's
 * fingerprint. A running server with the same configuration is reused; one
 * started with another configuration is stopped. Without `start`, recorded
 * tools are used when there are any; with it (a call needs the server), the
 * server is started if it is not running. Discovery records the tools.
 */
export async function mcpServerTools(
  config: McpServerConfig,
  { start }: { start: boolean },
): Promise<{ fingerprint: string; tools: McpDiscoveredTool[]; running: boolean }> {
  const fingerprint = await mcpServerFingerprint(config);
  const live = mcpConnection(config.id);
  if (live && live.fingerprint === fingerprint) return { fingerprint, tools: live.tools, running: true };
  if (live) await disconnectMcpServer(config.id);
  if (!start) {
    const cached = cachedMcpTools(config, fingerprint);
    if (cached) return { fingerprint, tools: cached, running: false };
  }
  return { fingerprint, tools: await startServer(config, fingerprint), running: true };
}

/** Starts in progress. Two callers at once share one process: a second start
 *  would replace the first connection while it was still being made, and the
 *  first process would be left running with nothing to stop it. */
const starting = new Map<string, { fingerprint: string; tools: Promise<McpDiscoveredTool[]> }>();

async function startServer(config: McpServerConfig, fingerprint: string): Promise<McpDiscoveredTool[]> {
  const pending = starting.get(config.id);
  if (pending?.fingerprint === fingerprint) return pending.tools;
  // Another configuration is starting: let it finish, then replace it.
  if (pending) await pending.tools.catch(() => undefined);
  const tools = (async () => {
    reportMcpConnecting(config.id);
    try {
      const env = await resolveMcpServerEnv(config);
      const discovered = await connectMcpServer(config.id, config.name, {
        command: config.command,
        args: config.args,
        env,
        cwd: config.cwd,
        onExit: (error) => reportMcpResult(config.id, false, undefined, error?.message ?? "MCP server stopped"),
      }, fingerprint);
      writeCache(config.id, discovered.length <= MAX_TOOLS ? {
        server: fingerprint,
        tools: discovered.map(({ name, description, inputSchema, annotations, fingerprint: tool }) => ({ name, description, inputSchema, annotations, fingerprint: tool })),
      } : null);
      reportMcpResult(config.id, true, discovered.map((tool) => tool.name));
      return discovered;
    } catch (error) {
      reportMcpResult(config.id, false, undefined, error instanceof Error ? error.message : String(error));
      throw error;
    }
  })();
  starting.set(config.id, { fingerprint, tools });
  try {
    return await tools;
  } finally {
    if (starting.get(config.id)?.tools === tools) starting.delete(config.id);
  }
}
