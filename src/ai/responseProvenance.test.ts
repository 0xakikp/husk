import { describe, expect, it } from "vitest";
import { describeResponseProvenance, formatTraceBytes } from "./responseProvenance";
import type { AiReplyTrace } from "./sessionStore";
import { transcript } from "./popout";

const trace: AiReplyTrace = {
  providerLabel: "Codex (my subscription)", modelLabel: "gpt-5", mode: "subscription",
  workspacePath: "/sandbox/projects/relay", workspaceEditAccess: true,
  context: [{ label: "router.ts", bytes: 2048 }, { label: "terminal output", bytes: 300 }],
  tools: [{ name: "read_file", state: "complete" }, { name: "apply_patch", state: "refused" }],
  historyMessagesOmitted: 4,
};
const row = (t: AiReplyTrace, key: string) => describeResponseProvenance(t).rows.find((r) => r.key === key);

describe("response provenance", () => {
  it("summarises model, mode and context and keeps every detail", () => {
    const p = describeResponseProvenance(trace);
    expect(p.summary).toBe("gpt-5 · Signed-in · 2 sources");
    expect(p.rows.map((r) => r.key)).toEqual(["model", "mode", "access", "workspace", "context", "tools", "history"]);
    expect(row(trace, "model")?.items).toEqual(["Codex (my subscription)"]);
    expect(row(trace, "mode")?.value).toBe("Signed-in Codex subscription");
    expect(row(trace, "workspace")).toMatchObject({ value: "relay", items: ["/sandbox/projects/relay"] });
    expect(row(trace, "context")).toMatchObject({ value: "2 sources · 2.3 KB", items: ["router.ts · 2.0 KB", "terminal output · 300 B"] });
    expect(row(trace, "tools")?.items).toEqual(["read_file · done", "apply_patch · refused"]);
    expect(row(trace, "history")?.value).toContain("4 older messages omitted");
    expect(p.label).toContain("Reviewed changes");
  });

  it("states granted access from the saved trace, not current settings", () => {
    expect(row({ ...trace, workspaceEditAccess: false }, "access")?.value).toBe("Read-only");
    expect(row({ ...trace, workspaceAutoApply: true }, "access")?.value).toBe("Auto-apply enabled");
    expect(row({ ...trace, workspaceEditAccess: undefined }, "access")?.items?.[0]).toContain("Recorded before edit access");
  });

  it("names remote and general workspaces and message-only replies", () => {
    const remote = { ...trace, workspacePath: undefined, remoteWorkspace: { host: "build-01", path: "/srv/relay" } } as AiReplyTrace;
    expect(row(remote, "workspace")).toMatchObject({ value: "relay on build-01", items: ["SSH build-01:/srv/relay"] });
    const general = { ...trace, workspacePath: undefined, context: [], tools: [], historyMessagesOmitted: 0, mode: "api" as const, providerLabel: "OpenAI" };
    expect(describeResponseProvenance(general).summary).toBe("gpt-5 · API · no context");
    expect(row(general, "workspace")?.value).toBe("General chat · no workspace selected");
    expect(row(general, "context")?.value).toBe("Message only");
    expect(row(general, "tools")).toBeUndefined();
  });

  it("formats sizes", () => {
    expect([0, 512, 1536, 20480, 3 * 1024 * 1024].map(formatTraceBytes)).toEqual(["0 B", "512 B", "1.5 KB", "20 KB", "3.0 MB"]);
  });

  it("projects described provenance to the detached window, never raw context", () => {
    const [user, reply, streaming] = transcript([
      { role: "user", content: "q" },
      { role: "assistant", content: "a", trace },
      { role: "assistant", content: "b", streaming: true, trace },
    ]);
    expect(JSON.parse(JSON.stringify(user))).toEqual({ role: "user", content: "q" });
    expect(reply.provenance?.summary).toBe("gpt-5 · Signed-in · 2 sources");
    expect(JSON.stringify(reply)).not.toContain("bytes");
    expect(streaming.provenance).toBeUndefined();
  });

  it("shows the recorded reply limit and its reason, and nothing for older replies", () => {
    expect(row(trace, "limit")).toBeUndefined();
    expect(row({ ...trace, replyLimit: { tokens: 8192, reason: "Read-only analysis" } }, "limit"))
      .toMatchObject({ label: "Reply limit", value: "8,192 tokens", items: ["Read-only analysis"] });
    expect(row({ ...trace, replyLimit: { tokens: Number.NaN, reason: "x" } }, "limit")).toBeUndefined();
  });
});
