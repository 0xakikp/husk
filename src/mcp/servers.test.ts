// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const live = vi.hoisted(() => ({
  connections: new Map<string, { fingerprint: string; tools: unknown[] }>(),
  declared: [] as Array<Record<string, unknown>>,
}));

vi.mock("./client", () => ({
  connectMcpServer: vi.fn(async (serverId: string, serverName: string, _options: unknown, fingerprint: string) => {
    const tools = live.declared.map((tool) => ({ ...tool, serverId, serverName, fingerprint: "f".repeat(64) }));
    live.connections.set(serverId, { fingerprint, tools });
    return tools;
  }),
  disconnectMcpServer: vi.fn(async (serverId: string) => { live.connections.delete(serverId); }),
  mcpConnection: vi.fn((serverId: string) => live.connections.get(serverId)),
}));
vi.mock("./store", () => ({
  resolveMcpServerEnv: vi.fn(async (server: { env: Record<string, string> }) => ({ ...server.env, TOKEN: "resolved-secret" })),
}));
vi.mock("./health", () => ({ reportMcpConnecting: vi.fn(), reportMcpResult: vi.fn() }));

import { connectMcpServer, disconnectMcpServer } from "./client";
import { resolveMcpServerEnv } from "./store";
import { reportMcpResult } from "./health";
import { mcpServerFingerprint } from "./binding";
import { cachedMcpTools, forgetMcpTools, mcpServerTools, MCP_TOOL_CACHE_KEY, testMcpConnection } from "./servers";
import type { McpServerConfig } from "./store";

const server: McpServerConfig = {
  id: "files",
  name: "Files",
  command: "fixture-mcp",
  args: ["--root", "/work"],
  env: { MODE: "a" },
  secretEnv: { TOKEN: "glyph.mcp.files" },
  enabled: true,
};

beforeEach(() => {
  live.connections.clear();
  live.declared = [{ name: "search", description: "Search files", inputSchema: { type: "object", properties: {} } }];
  localStorage.clear();
});

describe("MCP servers start on demand", () => {
  it("starts a server once to discover its tools, then reuses it", async () => {
    const first = await mcpServerTools(server, { start: false });
    expect(first).toMatchObject({ fingerprint: await mcpServerFingerprint(server), running: true });
    expect(first.tools.map((tool) => tool.name)).toEqual(["search"]);
    expect(vi.mocked(connectMcpServer).mock.calls[0][2]).toMatchObject({ command: "fixture-mcp", args: ["--root", "/work"], env: { MODE: "a", TOKEN: "resolved-secret" } });
    await mcpServerTools(server, { start: false });
    await mcpServerTools(server, { start: true });
    expect(connectMcpServer).toHaveBeenCalledTimes(1);
  });

  it("offers recorded tools after a relaunch without starting anything, and starts the server for a call", async () => {
    await mcpServerTools(server, { start: false });
    live.connections.clear(); // Relaunched: nothing is running, the record is kept.
    const recorded = await mcpServerTools(server, { start: false });
    expect(recorded.running).toBe(false);
    expect(recorded.tools).toEqual([expect.objectContaining({ name: "search", serverId: "files", serverName: "Files", fingerprint: "f".repeat(64) })]);
    expect(connectMcpServer).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(MCP_TOOL_CACHE_KEY)).not.toContain("resolved-secret");
    expect(await mcpServerTools(server, { start: true })).toMatchObject({ running: true });
    expect(connectMcpServer).toHaveBeenCalledTimes(2);
  });

  it("stops a server started with another configuration, and does not offer its record", async () => {
    await mcpServerTools(server, { start: false });
    const changed = { ...server, args: ["--root", "/elsewhere"] };
    const result = await mcpServerTools(changed, { start: false });
    expect(disconnectMcpServer).toHaveBeenCalledWith("files");
    expect(connectMcpServer).toHaveBeenCalledTimes(2);
    expect(result.fingerprint).toBe(await mcpServerFingerprint(changed));
    expect(cachedMcpTools(server, await mcpServerFingerprint(server))).toBeNull();
  });

  it("ignores a damaged or altered record", async () => {
    const fingerprint = await mcpServerFingerprint(server);
    const damaged: unknown[] = [
      [{ name: "search", fingerprint: "not-a-digest", inputSchema: { type: "object" } }],
      [{ name: "", fingerprint: "f".repeat(64), inputSchema: { type: "object" } }],
      [{ name: "search", fingerprint: "f".repeat(64) }],
      [{ name: "search", description: 3, fingerprint: "f".repeat(64), inputSchema: { type: "object" } }],
      "search",
    ];
    for (const tools of damaged) {
      localStorage.setItem(MCP_TOOL_CACHE_KEY, JSON.stringify({ files: { server: fingerprint, tools } }));
      expect(cachedMcpTools(server, fingerprint)).toBeNull();
    }
    localStorage.setItem(MCP_TOOL_CACHE_KEY, "{not json");
    expect(cachedMcpTools(server, fingerprint)).toBeNull();
    expect((await mcpServerTools(server, { start: false })).running).toBe(true);
  });

  it("does not record more tools than it keeps, and forgets a removed server's", async () => {
    live.declared = Array.from({ length: 257 }, (_, index) => ({ name: `tool_${index}`, inputSchema: { type: "object" } }));
    await mcpServerTools(server, { start: false });
    expect(cachedMcpTools(server, await mcpServerFingerprint(server))).toBeNull();
    live.declared = [{ name: "search", inputSchema: { type: "object" } }];
    const moved = { ...server, cwd: "/work" };
    await mcpServerTools(moved, { start: false });
    expect(cachedMcpTools(moved, await mcpServerFingerprint(moved))).toHaveLength(1);
    forgetMcpTools("files");
    expect(localStorage.getItem(MCP_TOOL_CACHE_KEY)).toBe("{}");
  });

  it("starts one process for callers that need the server at the same time", async () => {
    let release!: () => void;
    vi.mocked(resolveMcpServerEnv).mockImplementationOnce(() => new Promise((done) => { release = () => done({ MODE: "a" }); }));
    const both = Promise.all([mcpServerTools(server, { start: true }), mcpServerTools(server, { start: true })]);
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    release();
    const [first, second] = await both;
    expect(connectMcpServer).toHaveBeenCalledTimes(1);
    expect(second.tools).toBe(first.tools);
    // Once it has started, a failed start is not shared with later callers.
    vi.mocked(connectMcpServer).mockRejectedValueOnce(new Error("spawn fixture-mcp ENOENT"));
    live.connections.clear();
    await expect(mcpServerTools(server, { start: true })).rejects.toThrow("ENOENT");
    expect(await mcpServerTools(server, { start: true })).toMatchObject({ running: true });
  });

  it("restarts the server for Settings' check and reports a failure verbatim", async () => {
    await mcpServerTools(server, { start: false });
    vi.mocked(connectMcpServer).mockRejectedValueOnce(new Error("spawn fixture-mcp ENOENT"));
    await testMcpConnection(server);
    expect(disconnectMcpServer).toHaveBeenCalledWith("files");
    expect(connectMcpServer).toHaveBeenCalledTimes(2);
    expect(reportMcpResult).toHaveBeenLastCalledWith("files", false, undefined, "spawn fixture-mcp ENOENT");
  });
});
