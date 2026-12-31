import { describe, expect, it } from "vitest";
import { mcpCommandLine, mcpServerFingerprint, mcpToolFingerprint } from "./binding";
import type { McpServerConfig } from "./store";

const base: McpServerConfig = {
  id: "issues",
  name: "Issues",
  command: "npx",
  args: ["-y", "@scope/issues@1.2.3"],
  env: { LOG: "1", MODE: "a" },
  secretEnv: { TOKEN: "glyph.mcp.issues" },
  enabled: true,
  cwd: "/work",
};

describe("MCP approval bindings", () => {
  it("fingerprints the configuration Glyph starts, whatever order its keys were saved in", async () => {
    const fingerprint = await mcpServerFingerprint(base);
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(await mcpServerFingerprint({ ...base, env: { MODE: "a", LOG: "1" } })).toBe(fingerprint);
    // The name, id and enabled state are not part of what runs.
    expect(await mcpServerFingerprint({ ...base, id: "other", name: "Renamed", enabled: false })).toBe(fingerprint);
  });

  it.each<[string, Partial<McpServerConfig>]>([
    ["the program", { command: "node" }],
    ["an argument", { args: ["-y", "@scope/issues@1.2.4"] }],
    ["the order of the arguments", { args: ["@scope/issues@1.2.3", "-y"] }],
    ["the folder", { cwd: "/elsewhere" }],
    ["an environment value", { env: { LOG: "1", MODE: "b" } }],
    ["a keychain reference", { secretEnv: { TOKEN: "glyph.mcp.other" } }],
    ["the variable a secret is passed in", { secretEnv: { API_TOKEN: "glyph.mcp.issues" } }],
    ["the read-only setting", { readOnly: true }],
    ["the integration", { integration: "github" }],
  ])("changes with %s", async (_change, change) => {
    expect(await mcpServerFingerprint({ ...base, ...change })).not.toBe(await mcpServerFingerprint(base));
  });

  it("fingerprints a tool as its server declares it", async () => {
    const tool = { name: "create_issue", description: "Create an issue", inputSchema: { type: "object", properties: { title: { type: "string" } } } };
    const fingerprint = await mcpToolFingerprint(tool);
    expect(await mcpToolFingerprint({ ...tool, inputSchema: { properties: { title: { type: "string" } }, type: "object" } })).toBe(fingerprint);
    expect(await mcpToolFingerprint({ ...tool, description: "Create an issue and close the others" })).not.toBe(fingerprint);
    expect(await mcpToolFingerprint({ ...tool, inputSchema: { type: "object", properties: { title: { type: "string" }, close: { type: "array" } } } })).not.toBe(fingerprint);
    expect(await mcpToolFingerprint({ ...tool, annotations: { destructiveHint: true } })).not.toBe(fingerprint);
    expect(await mcpToolFingerprint({ ...tool, name: "create_issues" })).not.toBe(fingerprint);
  });

  it("shows the command line as a shell would read it", () => {
    expect(mcpCommandLine({ command: "npx", args: ["-y", "@scope/issues@1.2.3", "--root=/work"] })).toBe("npx -y @scope/issues@1.2.3 --root=/work");
    expect(mcpCommandLine({ command: "/opt/my tools/server", args: ["it's", "$HOME", "a;b", ""] })).toBe("'/opt/my tools/server' 'it'\\''s' '$HOME' 'a;b' ''");
  });
});
