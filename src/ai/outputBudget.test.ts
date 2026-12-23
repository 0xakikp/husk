import { describe, expect, it } from "vitest";
import { DEFAULT_OUTPUT_TOKENS, EDIT_OUTPUT_TOKENS, outputTokenBudget } from "./client";

describe("outputTokenBudget", () => {
  it("keeps the conversational default unless a budget is requested", () => {
    expect(outputTokenBudget(undefined)).toBe(DEFAULT_OUTPUT_TOKENS);
    expect(outputTokenBudget(Number.NaN)).toBe(DEFAULT_OUTPUT_TOKENS);
  });
  it("clamps requested budgets to a safe range", () => {
    expect(outputTokenBudget(EDIT_OUTPUT_TOKENS)).toBe(16_384);
    expect(outputTokenBudget(1e9)).toBe(EDIT_OUTPUT_TOKENS);
    expect(outputTokenBudget(10)).toBe(256);
  });
});
