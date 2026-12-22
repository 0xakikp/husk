import { describe, expect, it } from "vitest";
import { askActivity } from "./askActivity";

describe("Ask Glyph activity from real lifecycle state", () => {
  it("is idle and static without a request or review", () => {
    expect(askActivity({ busy: false })).toEqual({ state: "idle", label: "", animated: false });
  });

  it("reads before the first token, streams once text arrives, works while a tool runs", () => {
    expect(askActivity({ busy: true, streamingText: "" })).toMatchObject({ state: "reading", animated: true });
    expect(askActivity({ busy: true, streamingText: "Hello" })).toMatchObject({ state: "streaming", animated: true });
    expect(askActivity({ busy: true, streamingText: "Hello", runningTool: "workspace.read" }))
      .toEqual({ state: "working", label: "Working · workspace.read", animated: true });
  });

  it("labels automatic command analysis separately", () => {
    expect(askActivity({ busy: false, automaticBusy: true }).label).toBe("Reading command result");
  });

  it("stops animating on completion or cancellation and surfaces pending reviews", () => {
    expect(askActivity({ busy: false, streamingText: "partial", runningTool: "x" }).animated).toBe(false);
    expect(askActivity({ busy: false, pendingReviews: 2 })).toEqual({ state: "review", label: "Needs review · 2", animated: false });
  });
});
