import { describe, expect, it } from "vitest";
import { terminalTask } from "./taskOverview";
import { createAiTask } from "./taskMode";
import type { AiSession } from "./sessionStore";

const session = (id: string, more: Partial<AiSession> = {}) => ({ id, name: id, messages: [], createdAt: 1, updatedAt: 1, ...more }) as AiSession;

describe("a terminal's task", () => {
  it("is its conversation's task, with that conversation's engine or the default one", () => {
    const task = createAiTask("Fix the flaky login test", "/work/app.worktrees/login", { now: 5 });
    const sessions = [session("tab-1", { task }), session("tab-2", { task, model: { providerId: "codex", model: "gpt-5", source: "chosen" } }), session("tab-3")];
    expect(terminalTask(1, "anthropic", sessions)).toEqual({ objective: "Fix the flaky login test", status: "running", engine: "Anthropic (Claude)" });
    expect(terminalTask(2, "anthropic", sessions)?.engine).toBe("Codex (my subscription)");
    expect(terminalTask(3, "anthropic", sessions)).toBeNull();
    expect(terminalTask(4, "anthropic", sessions)).toBeNull();
  });
});
