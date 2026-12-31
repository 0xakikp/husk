import { describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ servers: [] as Array<Record<string, unknown>>, connected: [] as string[] }));

vi.mock("./store", () => ({ loadMcpServers: () => state.servers }));
vi.mock("./client", () => ({ connectedMcpServerIds: () => state.connected, disconnectMcpServer: vi.fn(async () => {}) }));
vi.mock("./servers", () => ({
  mcpServerTools: vi.fn(async (config: { id: string; name: string }) => {
    if (config.id === "broken") throw new Error("spawn missing ENOENT");
    return {
      fingerprint: "s".repeat(64),
      running: false,
      tools: [{ serverId: config.id, serverName: config.name, name: "search", description: "Search files", inputSchema: { type: "object", properties: {} }, fingerprint: "t".repeat(64) }],
    };
  }),
}));
vi.mock("../ai/actionBroker", () => ({ executeHuskAction: vi.fn(async () => ({ state: "queued", summary: "queued", activity: "Files · search" })) }));

import { buildMcpTools, getMcpToolMeta } from "./tools";
import { disconnectMcpServer } from "./client";
import { mcpServerTools } from "./servers";
import { executeHuskAction } from "../ai/actionBroker";

describe("MCP tools offered to the model", () => {
  it("offers known tools without starting servers, and binds each call to what the model saw", async () => {
    state.servers = [
      { id: "files", name: "Files", command: "fixture-mcp", args: ["--root", "/work"], env: {}, enabled: true },
      { id: "broken", name: "Broken", command: "missing", args: [], env: {}, enabled: true },
      { id: "off", name: "Off", command: "fixture-off", args: [], env: {}, enabled: false },
    ];
    state.connected = ["off"];
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const tools = await buildMcpTools({ sessionId: "chat" });
    expect(Object.keys(tools)).toEqual(["mcp_files_search"]);
    expect(disconnectMcpServer).toHaveBeenCalledWith("off");
    expect(vi.mocked(mcpServerTools).mock.calls.map(([config, options]) => [config.id, options])).toEqual([["files", { start: false }], ["broken", { start: false }]]);
    expect(getMcpToolMeta()).toEqual([{ serverId: "files", serverName: "Files", name: "search", description: "Search files" }]);

    const execute = tools.mcp_files_search.execute as (input: unknown, options: unknown) => Promise<unknown>;
    await execute({ query: "x" }, { toolCallId: "call", messages: [] });
    expect(executeHuskAction).toHaveBeenCalledWith(
      { kind: "mcp.call", serverId: "files", toolName: "search", input: { query: "x" }, binding: { server: "s".repeat(64), tool: "t".repeat(64), commandLine: "fixture-mcp --root /work" } },
      expect.objectContaining({ sessionId: "chat", fileToolsEnabled: false, mcpToolsEnabled: true }),
    );
  });
});
