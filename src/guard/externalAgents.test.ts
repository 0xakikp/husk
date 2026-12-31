import { describe, expect, it } from "vitest";
import { externalAgentRefusal } from "./externalAgents";
import type { ProtectionAssignment, ProtectionLocation } from "./policy";

const local = (folder: string | null): { location: ProtectionLocation } => ({ location: { kind: "local", folder } });
const ssh = (host: string): { location: ProtectionLocation } => ({ location: { kind: "ssh", host } });
const assigned: ProtectionAssignment[] = [
  { kind: "workspace", value: "/srv/prod", level: "protected" },
  { kind: "workspace", value: "/srv/staging", level: "reviewed" },
  { kind: "ssh-host", value: "prod-db", level: "protected" },
  { kind: "ssh-host", value: "build-box", level: "trusted" },
];

describe("signed-in CLIs in protected environments", () => {
  it("starts where nothing is Production protected", () => {
    expect(externalAgentRefusal("Claude Code", "/work/app", local("/work/app"), assigned)).toBeNull();
    expect(externalAgentRefusal("Claude Code", "/srv/staging", local("/srv/staging/api"), assigned)).toBeNull();
    expect(externalAgentRefusal("Codex", "/work/app", ssh("build-box"), assigned)).toBeNull();
    // An unassigned host is unknown infrastructure, Reviewed, not protected.
    expect(externalAgentRefusal("Codex", "/work/app", ssh("unlisted"), assigned)).toBeNull();
    expect(externalAgentRefusal("Codex", null, { location: { kind: "unknown", reason: "no terminal is selected" } }, assigned)).toBeNull();
    expect(externalAgentRefusal("Codex", "/srv/prod", local("/srv/prod"), [])).toBeNull();
  });

  it("does not start in a protected workspace, or one inside a protected folder", () => {
    const refusal = externalAgentRefusal("Claude Code", "/srv/prod/api/", local("/work/app"), assigned);
    expect(refusal).toBe(
      "Claude Code did not start: the workspace /srv/prod/api is Production protected. "
      + "Glyph cannot hold a signed-in CLI to the flags that turn its tools off, so it does not run one there. "
      + "Use an API or local model, whose requests Glyph makes itself, or change the assignment in Settings → Permissions.",
    );
    expect(externalAgentRefusal("Kimi Code", "/srv/prod", { location: { kind: "unknown", reason: "x" } }, assigned)).toMatch(/^Kimi Code did not start: the workspace \/srv\/prod is Production protected\./);
  });

  it("does not start for a terminal in a protected folder or on a protected host", () => {
    expect(externalAgentRefusal("Gemini CLI", "/work/app", local("/srv/prod/logs"), assigned)).toMatch(/^Gemini CLI did not start: the terminal's folder \/srv\/prod\/logs is Production protected\./);
    expect(externalAgentRefusal("Gemini CLI", "/work/app", ssh("prod-db"), assigned)).toMatch(/^Gemini CLI did not start: the terminal's SSH host prod-db is Production protected\./);
    expect(externalAgentRefusal("Gemini CLI", null, ssh("PROD-DB"), assigned)).toMatch(/SSH host PROD-DB is Production protected/);
  });

  it("names every protected place once", () => {
    expect(externalAgentRefusal("Codex", "/srv/prod/api", ssh("prod-db"), assigned)).toMatch(/^Codex did not start: the workspace \/srv\/prod\/api and the terminal's SSH host prod-db are Production protected\./);
    expect(externalAgentRefusal("Codex", "/srv/prod/api", local("/srv/prod/api/"), assigned)).toMatch(/^Codex did not start: the workspace \/srv\/prod\/api is Production protected\./);
  });

  it("checks the terminal when the workspace is not a local folder", () => {
    expect(externalAgentRefusal("Codex", "relative/path", local("/work/app"), assigned)).toBeNull();
    expect(externalAgentRefusal("Codex", "", ssh("prod-db"), assigned)).toMatch(/SSH host prod-db/);
  });
});
