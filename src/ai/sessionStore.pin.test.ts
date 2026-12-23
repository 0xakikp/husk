import { describe, expect, it } from "vitest";
import { createSession, getSession, setSessionPinned, updateSession } from "./sessionStore";

describe("pinned conversations", () => {
  it("stores pinning as an optional flag that clears to undefined", () => {
    const session = createSession({ source: "ai-tab", name: "Pin me" });
    expect(getSession(session.id).pinned).toBeUndefined();
    setSessionPinned(session.id, true);
    expect(getSession(session.id).pinned).toBe(true);
    setSessionPinned(session.id, false);
    expect(getSession(session.id).pinned).toBeUndefined();
    // Ordinary updates still record activity.
    const before = getSession(session.id).updatedAt;
    updateSession(session.id, (s) => ({ ...s, input: "draft" }));
    expect(getSession(session.id).updatedAt).toBeGreaterThanOrEqual(before);
  });
});

describe("pinned flag on load", () => {
  it("keeps only a literal true and loads older archives unpinned", async () => {
    const { restoreSession } = await import("./sessionStore");
    const base = { id: "s1", name: "Old", messages: [], createdAt: 1, updatedAt: 2 };
    expect(restoreSession(base)?.pinned).toBeUndefined();
    expect(restoreSession({ ...base, pinned: "yes" })?.pinned).toBeUndefined();
    expect(restoreSession({ ...base, pinned: true })?.pinned).toBe(true);
    expect(restoreSession({ ...base, pinned: true })?.updatedAt).toBe(2);
  });
});
