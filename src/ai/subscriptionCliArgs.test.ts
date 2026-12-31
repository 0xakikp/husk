import { describe, expect, it } from "vitest";

import { buildClaudeCliArgs } from "./claudeCli";
import { buildCodexCliArgs } from "./codexCli";

function valuesAfter(args: string[], flag: string): string[] {
  return args.flatMap((value, index) => value === flag ? [args[index + 1]] : []);
}

describe("subscription CLI isolation", () => {
  it("replaces retired subscription selections at launch without changing the prompt or safety flags", () => {
    const args = buildCodexCliArgs("Explain only this selected text", "gpt-5.4-mini");
    expect(valuesAfter(args, "--model")).toEqual(["gpt-5.6-luna"]);
    expect(valuesAfter(args, "--sandbox")).toEqual(["read-only"]);
    expect(args[args.length - 1]).toContain("Explain only this selected text");
    expect(valuesAfter(buildCodexCliArgs("hello", "gpt-5.4"), "--model")).toEqual(["gpt-5.6-terra"]);
    expect(valuesAfter(buildCodexCliArgs("hello", "codex"), "--model")).toEqual([]);
    expect(valuesAfter(buildCodexCliArgs("hello", "future-model"), "--model")).toEqual(["future-model"]);
  });

  it("starts Codex without local, connected, web, or subagent tools", () => {
    const args = buildCodexCliArgs("hello", "gpt-5.4-mini");
    const disabled = valuesAfter(args, "--disable");
    const config = valuesAfter(args, "--config");

    expect(args).toContain("--ignore-user-config");
    expect(args).toContain("--ignore-rules");
    expect(args).toContain("--strict-config");
    expect(args).toContain("--ephemeral");
    expect(disabled).toEqual(expect.arrayContaining([
      "shell_tool",
      "unified_exec",
      "apps",
      "remote_plugin",
      "multi_agent",
      "goals",
    ]));
    expect(config).toEqual(expect.arrayContaining([
      "apps._default.enabled=false",
      'web_search="disabled"',
      // A project's AGENTS.md would go to OpenAI unreviewed.
      "project_doc_max_bytes=0",
    ]));
    /* `agents` is a map of named AgentRoleToml entries in current Codex.
       Writing agents.enabled=false creates an invalid boolean role. The
       feature flag above is the supported isolation boundary. */
    expect(config).not.toContain("agents.enabled=false");
    expect(args[args.length - 1]).toContain("No Codex tools are available");
  });

  it("starts Claude with an empty tool and MCP surface", () => {
    const args = buildClaudeCliArgs("hello", "sonnet");

    expect(valuesAfter(args, "--tools")).toEqual([""]);
    expect(valuesAfter(args, "--setting-sources")).toEqual([""]);
    expect(valuesAfter(args, "--mcp-config")).toEqual(['{"mcpServers":{}}']);
    expect(args).toEqual(expect.arrayContaining([
      "--strict-mcp-config",
      "--disable-slash-commands",
      "--no-chrome",
      "--no-session-persistence",
    ]));
    expect(args).not.toContain("--resume");
    expect(args).not.toContain("--disallowed-tools");
  });
});
