// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";

const KEY = "husk:clipboard-history";
// Synthetic values only. The token shapes match the detector's patterns.
const FAKE_GITHUB_TOKEN = "ghp_" + "A".repeat(36);
const FAKE_AWS_KEY = "AKIA" + "B".repeat(16);

async function load(mode?: "saved" | "session" | "off", saved?: unknown[]) {
  vi.resetModules();
  localStorage.clear();
  if (saved) localStorage.setItem(KEY, JSON.stringify(saved));
  const prefs = await import("../settings/preferences");
  if (mode) prefs.setPrefs({ clipboardHistory: mode });
  return { prefs, store: await import("./store") };
}

describe("clipboard history privacy", () => {
  beforeEach(() => localStorage.clear());

  it("keeps ordinary text, as before", async () => {
    const { store } = await load("saved");
    expect(store.pushClip("git status")).toBeNull();
    expect(store.getClips().map(c => c.text)).toEqual(["git status"]);
    expect(JSON.parse(localStorage.getItem(KEY)!)[0].text).toBe("git status");
  });

  it("does not record values that look like secrets or carry a private marker", async () => {
    const { store } = await load("saved");
    expect(store.pushClip(`export GITHUB_TOKEN=${FAKE_GITHUB_TOKEN}`)).toBe("looks-sensitive");
    expect(store.pushClip(FAKE_AWS_KEY)).toBe("looks-sensitive");
    expect(store.pushClip("correct horse battery", { private: true })).toBe("private-marker");
    expect(store.getClips()).toEqual([]);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it("records nothing when history is off and keeps the saved copy untouched", async () => {
    const saved = [{ id: "1", text: "kept", createdAt: 1 }];
    const { store } = await load("off", saved);
    expect(store.pushClip("new")).toBe("history-off");
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(saved);
    expect(store.savedClipCount()).toBe(1);
  });

  it("keeps this-launch-only history in memory and never writes it to disk", async () => {
    const saved = [{ id: "1", text: "older", createdAt: 1 }];
    const { store } = await load("session", saved);
    store.pushClip("only now");
    expect(store.getClips().map(c => c.text)).toEqual(["only now"]);
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(saved);
  });

  it("finds existing saved secrets for review and removes only what the user chooses", async () => {
    const saved = [
      { id: "a", text: "npm test", createdAt: 3 },
      { id: "b", text: `token=${FAKE_GITHUB_TOKEN}`, createdAt: 2 },
      { id: "c", text: FAKE_AWS_KEY, createdAt: 1 },
    ];
    const { store } = await load("saved", saved);
    // Loading never deletes anything by itself.
    expect(store.getClips()).toHaveLength(3);
    expect(store.sensitiveClips().map(c => c.id).sort()).toEqual(["b", "c"]);
    store.removeClips(["b"]);
    expect(JSON.parse(localStorage.getItem(KEY)!).map((c: { id: string }) => c.id)).toEqual(["a", "c"]);
    store.clearClips();
    expect(localStorage.getItem(KEY)).toBeNull();
  });
});
