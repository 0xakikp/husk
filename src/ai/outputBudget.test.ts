import { expect, it } from "vitest";
import { replyBudget, replyTask } from "./outputBudget";

it("chooses the task from the request, not only from edit access", () => {
  expect(replyTask({ editAccess: true, prompt: "hi", hasCodeContext: false })).toBe("edit");
  expect(replyTask({ editAccess: false, prompt: "Review the router module for races", hasCodeContext: true })).toBe("analysis");
  expect(replyTask({ editAccess: false, prompt: "Explain how the cache invalidation flows", hasCodeContext: true })).toBe("analysis");
  expect(replyTask({ editAccess: false, prompt: "Plan the migration", hasCodeContext: true, taskMode: true })).toBe("analysis");
  // Without code context a review word stays a conversation (nothing to analyse).
  expect(replyTask({ editAccess: false, prompt: "review my plan for lunch", hasCodeContext: false })).toBe("conversation");
  expect(replyTask({ editAccess: false, prompt: "what does ls -la do", hasCodeContext: true })).toBe("conversation");
});

it("sizes budgets by task, keeps the ceiling, honours model limits and leaves CLIs alone", () => {
  expect(replyBudget({ task: "conversation", providerKind: "openai" }).tokens).toBe(2048);
  expect(replyBudget({ task: "analysis", providerKind: "anthropic" }).tokens).toBe(8192);
  expect(replyBudget({ task: "edit", providerKind: "openai-compatible" }).tokens).toBe(16384);
  expect(replyBudget({ task: "edit", providerKind: "openai", modelMaxOutput: 4096 })).toMatchObject({ tokens: 4096, reason: "Edits · model limit" });
  expect(replyBudget({ task: "conversation", providerKind: "openai", modelMaxOutput: 100_000 }).tokens).toBe(2048);
  expect(replyBudget({ task: "edit", providerKind: "cli" })).toMatchObject({ tokens: undefined, reason: "Set by the signed-in CLI" });
});
