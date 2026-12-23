// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ClipVaultBackend, VaultStatus } from "./store";

const LEGACY = "husk:clipboard-history";
// Synthetic values only. The token shapes match the detector's patterns.
const FAKE_GITHUB_TOKEN = "ghp_" + "A".repeat(36);
const FAKE_AWS_KEY = "AKIA" + "B".repeat(16);

/** In-memory stand-in for src-tauri/src/clipboard_vault.rs. */
function fakeVault(options: { available?: boolean; reason?: string; file?: unknown[] | null } = {}) {
  const state = {
    file: options.file === undefined || options.file === null ? null as string | null : JSON.stringify(options.file),
    status: { available: options.available ?? true, reason: options.reason ?? null, exists: !!options.file } as VaultStatus,
    failWrite: false, corruptRead: false, writes: 0,
  };
  const backend: ClipVaultBackend = {
    status: vi.fn(async () => ({ ...state.status, exists: state.file !== null })),
    read: vi.fn(async () => {
      if (!state.status.available) throw new Error("unavailable");
      return state.corruptRead ? "[]" : state.file;
    }),
    write: vi.fn(async (json: string) => {
      if (!state.status.available) throw new Error("unavailable");
      if (state.failWrite) throw new Error("disk full");
      state.writes += 1;
      state.file = json;
    }),
    clear: vi.fn(async () => { state.file = null; }),
  };
  return { state, backend, items: () => (state.file ? JSON.parse(state.file) : null) as { id: string; text: string }[] | null };
}

async function load(mode: "saved" | "session" | "off", vault = fakeVault(), legacy?: unknown[]) {
  vi.resetModules();
  localStorage.clear();
  if (legacy) localStorage.setItem(LEGACY, JSON.stringify(legacy));
  const prefs = await import("../settings/preferences");
  prefs.setPrefs({ clipboardHistory: mode });
  const store = await import("./store");
  store.setClipVaultBackendForTests(vault.backend);
  await store.hydrateClipVault();
  await store.settleClipVault();
  return { prefs, store, vault };
}

describe("clipboard history privacy", () => {
  beforeEach(() => localStorage.clear());

  it("keeps ordinary text, encrypted rather than in localStorage", async () => {
    const { store, vault } = await load("saved");
    expect(store.pushClip("git status")).toBeNull();
    await store.settleClipVault();
    expect(store.getClips().map(c => c.text)).toEqual(["git status"]);
    expect(vault.items()!.map(c => c.text)).toEqual(["git status"]);
    expect(localStorage.getItem(LEGACY)).toBeNull();
    expect(store.getClipVault().phase).toBe("ready");
  });

  it("does not record values that look like secrets or carry a private marker", async () => {
    const { store, vault } = await load("saved");
    expect(store.pushClip(`export GITHUB_TOKEN=${FAKE_GITHUB_TOKEN}`)).toBe("looks-sensitive");
    expect(store.pushClip(FAKE_AWS_KEY)).toBe("looks-sensitive");
    expect(store.pushClip("correct horse battery", { private: true })).toBe("private-marker");
    await store.settleClipVault();
    expect(store.getClips()).toEqual([]);
    expect(vault.items() ?? []).toEqual([]);
  });

  it("records nothing when history is off, never opens the keychain, and keeps saved data", async () => {
    const vault = fakeVault({ file: [{ id: "1", text: "kept", createdAt: 1 }] });
    const { store } = await load("off", vault);
    expect(store.pushClip("new")).toBe("history-off");
    expect(vault.backend.status).not.toHaveBeenCalled();
    expect(vault.items()).toEqual([{ id: "1", text: "kept", createdAt: 1 }]);
  });

  it("keeps this-launch-only history in memory and never writes it", async () => {
    const vault = fakeVault({ file: [{ id: "1", text: "older", createdAt: 1 }] });
    const { store } = await load("session", vault);
    store.pushClip("only now");
    await store.settleClipVault();
    expect(store.getClips().map(c => c.text)).toEqual(["only now"]);
    expect(vault.state.writes).toBe(0);
  });

  it("finds saved secrets for review and removes only what the user chooses", async () => {
    const vault = fakeVault({ file: [
      { id: "a", text: "npm test", createdAt: 3 },
      { id: "b", text: `token=${FAKE_GITHUB_TOKEN}`, createdAt: 2 },
      { id: "c", text: FAKE_AWS_KEY, createdAt: 1 },
    ] });
    const { store } = await load("saved", vault);
    // Loading never deletes anything by itself.
    expect(store.getClips()).toHaveLength(3);
    expect(store.sensitiveClips().map(c => c.id).sort()).toEqual(["b", "c"]);
    await store.removeClips(["b"]);
    expect(vault.items()!.map(c => c.id)).toEqual(["a", "c"]);
    await store.clearClips();
    expect(vault.items()).toBeNull();
    expect(store.getClips()).toEqual([]);
  });
});

describe("encrypted storage and migration", () => {
  const legacy = [
    { id: "l1", text: "kubectl get pods", createdAt: 20 },
    { id: "l2", text: "make test", createdAt: 10 },
  ];

  it("moves plaintext history into the vault and removes it only after verifying the copy", async () => {
    const { store, vault } = await load("saved", fakeVault(), legacy);
    expect(vault.items()!.map(c => c.id)).toEqual(["l1", "l2"]);
    expect(localStorage.getItem(LEGACY)).toBeNull();
    expect(store.getClips().map(c => c.id)).toEqual(["l1", "l2"]);
    expect(store.getClipVault()).toMatchObject({ phase: "ready", legacyCount: 0, problem: null });
  });

  it("keeps the plaintext copy when the encrypted copy does not read back intact", async () => {
    const vault = fakeVault();
    vault.state.corruptRead = true;
    const { store } = await load("saved", vault, legacy);
    expect(JSON.parse(localStorage.getItem(LEGACY)!)).toEqual(legacy);
    expect(store.getClipVault().legacyCount).toBe(2);
    expect(store.getClipVault().problem).toContain("unencrypted copy was kept");
  });

  it("keeps the plaintext copy when writing fails, and is idempotent when run again", async () => {
    const vault = fakeVault();
    vault.state.failWrite = true;
    const first = await load("saved", vault, legacy);
    expect(JSON.parse(localStorage.getItem(LEGACY)!)).toEqual(legacy);
    expect(first.store.getClipVault().problem).toContain("not migrated");
    // An interrupted run may already have written the vault: re-running merges by id.
    vault.state.failWrite = false;
    vault.state.file = JSON.stringify([legacy[0]]);
    vi.resetModules();
    const prefs = await import("../settings/preferences");
    prefs.setPrefs({ clipboardHistory: "saved" });
    const store = await import("./store");
    store.setClipVaultBackendForTests(vault.backend);
    await store.hydrateClipVault();
    await store.settleClipVault();
    expect(vault.items()!.map(c => c.id)).toEqual(["l1", "l2"]);
    expect(localStorage.getItem(LEGACY)).toBeNull();
  });

  it("never falls back to plaintext when secure storage is unavailable, and keeps older data", async () => {
    const vault = fakeVault({ available: false, reason: "The keychain did not allow access" });
    const { store } = await load("saved", vault, legacy);
    store.pushClip("copied while unavailable");
    await store.settleClipVault();
    expect(store.getClipVault()).toMatchObject({ phase: "unavailable", reason: "The keychain did not allow access", legacyCount: 2 });
    expect(JSON.parse(localStorage.getItem(LEGACY)!)).toEqual(legacy);
    expect(vault.backend.write).not.toHaveBeenCalled();
    expect(store.getClips().map(c => c.text)).toEqual(["copied while unavailable"]);
    expect(store.savedClipCount()).toBe(2);
  });

  it("migrates plaintext left by an earlier version even when history is now off", async () => {
    const { store, vault } = await load("off", fakeVault(), legacy);
    expect(vault.items()!.map(c => c.id)).toEqual(["l1", "l2"]);
    expect(localStorage.getItem(LEGACY)).toBeNull();
    expect(store.getClips()).toEqual([]);
  });

  it("keeps items copied while the vault was opening", async () => {
    vi.resetModules();
    localStorage.clear();
    const prefs = await import("../settings/preferences");
    prefs.setPrefs({ clipboardHistory: "saved" });
    const store = await import("./store");
    const vault = fakeVault({ file: [{ id: "old", text: "older", createdAt: 1 }] });
    store.setClipVaultBackendForTests(vault.backend);
    const opening = store.hydrateClipVault();
    store.pushClip("during open");
    await opening;
    await store.settleClipVault();
    expect(store.getClips().map(c => c.text)).toEqual(["during open", "older"]);
    expect(vault.items()!.map(c => c.text)).toEqual(["during open", "older"]);
  });
});
