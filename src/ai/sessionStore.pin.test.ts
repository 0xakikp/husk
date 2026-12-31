import { describe, expect, it, vi } from "vitest";
import { createSession, getSession, setSessionPinned, subscribeSessions, updateExistingSession, updateSession } from "./sessionStore";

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

describe("recency", () => {
  it("is left alone by an update that changes nothing, and moves with one that does", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(1_000_000);
      const session = createSession({ source: "ai-tab", name: "Idle" });
      const notices = vi.fn();
      const stop = subscribeSessions(notices);
      vi.setSystemTime(9_000_000);
      expect(updateExistingSession(session.id, (current) => current)).toBe(true);
      updateSession(session.id, (current) => current);
      expect(getSession(session.id).updatedAt).toBe(1_000_000);
      expect(notices).not.toHaveBeenCalled();
      updateSession(session.id, (current) => ({ ...current, input: "draft" }));
      expect(getSession(session.id).updatedAt).toBe(9_000_000);
      expect(notices).toHaveBeenCalledOnce();
      stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
