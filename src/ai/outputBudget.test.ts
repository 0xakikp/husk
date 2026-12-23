import { expect, it } from "vitest";
import { replyBudget, replyTask } from "./outputBudget";

it("chooses the task from the request, not only from edit access", () => {
  expect(replyTask({ editAccess: true, prompt: "hi", hasCodeContext: false })).toBe("edit");
  expect(replyTask({ editAccess: false, prompt: "Review the router module for races", hasCodeContext: true })).toBe("analysis");
  expect(replyTask({ editAccess: false, prompt: "Explain how the cache invalidation flows", hasCodeContext: true })).toBe("analysis");
  expect(replyTask({ editAccess: false, prompt: "Plan the migration", hasCodeContext: true, taskMode: true })).toBe("analysis");
  expect(replyTask({ editAccess: false, prompt: "what does ls -la do", hasCodeContext: true })).toBe("conversation");
});

it("treats detailed technical conversations as analysis even without attached code", () => {
  expect(replyTask({ editAccess: false, prompt: "Compare Raft and Paxos trade-offs for a small cluster", hasCodeContext: false })).toBe("analysis");
  expect(replyTask({ editAccess: false, prompt: "Write a script that rotates nginx logs daily", hasCodeContext: false })).toBe("analysis");
  expect(replyTask({ editAccess: false, prompt: `${"We run a queue service with several consumers. ".repeat(14)}`, hasCodeContext: false })).toBe("analysis");
  // A review word alone, with nothing technical attached, stays a conversation.
  expect(replyTask({ editAccess: false, prompt: "review my lunch plan", hasCodeContext: false })).toBe("conversation");
});

it("sizes adaptive budgets by task, keeps the ceiling, honours model limits and leaves CLIs alone", () => {
  expect(replyBudget({ task: "conversation", providerKind: "openai" }).tokens).toBe(4096);
  expect(replyBudget({ task: "analysis", providerKind: "anthropic" }).tokens).toBe(8192);
  expect(replyBudget({ task: "edit", providerKind: "openai-compatible" }).tokens).toBe(16384);
  expect(replyBudget({ task: "edit", providerKind: "openai", modelMaxOutput: 4096 })).toMatchObject({ tokens: 4096, reason: "Edits · model limit" });
  expect(replyBudget({ task: "conversation", providerKind: "openai", modelMaxOutput: 100_000 }).tokens).toBe(4096);
  expect(replyBudget({ task: "edit", providerKind: "cli", length: "extended" })).toMatchObject({ tokens: undefined, reason: "Set by the signed-in CLI" });
});

it("applies the optional reply-length preference without ever truncating edits or passing the ceiling", () => {
  expect(replyBudget({ task: "analysis", providerKind: "openai", length: "concise" })).toMatchObject({ tokens: 2048, reason: "Detailed or analytical request · Concise replies preference" });
  expect(replyBudget({ task: "edit", providerKind: "openai", length: "concise" }).tokens).toBe(16384);
  expect(replyBudget({ task: "conversation", providerKind: "openai", length: "extended" }).tokens).toBe(16384);
  expect(replyBudget({ task: "conversation", providerKind: "openai", length: "extended", modelMaxOutput: 8000 }).tokens).toBe(8000);
  // Unknown stored values fall back to adaptive.
  expect(replyBudget({ task: "conversation", providerKind: "openai", length: "huge" as never }).tokens).toBe(4096);
});
