import { afterEach, expect, it, vi } from "vitest";
import { onAiReviewRequest, requestAiReview, takeAiReviewRequest } from "./aiReviewRequests";

afterEach(() => { takeAiReviewRequest(); });

it("holds a request until Source Control takes it, once", () => {
  requestAiReview({ kind: "commit", commit: "a".repeat(40) });
  expect(takeAiReviewRequest()).toEqual({ kind: "commit", commit: "a".repeat(40) });
  expect(takeAiReviewRequest()).toBeNull();
});

it("tells listeners, keeps only the newest request, and stops telling one that left", () => {
  const listener = vi.fn();
  const stop = onAiReviewRequest(listener);
  requestAiReview({ kind: "branch", base: "refs/heads/main" });
  requestAiReview({ kind: "selection", file: "/repo/a.ts", startLine: 3, text: "a();" });
  expect(listener).toHaveBeenCalledTimes(2);
  expect(takeAiReviewRequest()).toEqual({ kind: "selection", file: "/repo/a.ts", startLine: 3, text: "a();" });
  stop();
  requestAiReview({ kind: "branch", base: "refs/heads/main" });
  expect(listener).toHaveBeenCalledTimes(2);
});
