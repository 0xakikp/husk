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

/* Phase 12 audit: every window runs its own copy of the store. Two module
   instances share localStorage and one vault, as Glyph's main and Settings
   windows do; the storage event that tells the other window is dispatched by
   hand (happy-dom does not send it between instances). */
describe("several windows", () => {
  const REMOVED = "glyph.clipboard.removed.v1";
  const file = () => [
    { id: "a", text: "npm test", createdAt: 3 },
    { id: "b", text: `token=${FAKE_GITHUB_TOKEN}`, createdAt: 2 },
    { id: "c", text: "make build", createdAt: 1 },
  ];

  async function secondWindow(vault: ReturnType<typeof fakeVault>) {
    vi.resetModules();
    const store = await import("./store");
    store.setClipVaultBackendForTests(vault.backend);
    await store.hydrateClipVault();
    await store.settleClipVault();
    return store;
  }
  const tell = () => window.dispatchEvent(new StorageEvent("storage", { key: REMOVED }));

  it("a removal in Settings stays removed when the main window saves next", async () => {
    const vault = fakeVault({ file: file() });
    const { store: main } = await load("saved", vault);
    const settings = await secondWindow(vault);
    await settings.removeClips(["b"]);
    expect(vault.items()!.map(c => c.id)).toEqual(["a", "c"]);
    // The main window copies before it hears of the removal.
    main.pushClip("git log");
    await main.settleClipVault();
    expect(vault.items()!.map(c => c.text)).toEqual(["git log", "npm test", "make build"]);
    tell();
    await main.settleClipVault();
    expect(main.getClips().map(c => c.id)).not.toContain("b");
    expect(main.sensitiveClips()).toEqual([]);
    expect(localStorage.getItem(REMOVED)).not.toContain("token");
  });

  it("a removal in Settings keeps what the main window copied after Settings opened", async () => {
    const vault = fakeVault({ file: file() });
    const { store: main } = await load("saved", vault);
    const settings = await secondWindow(vault);
    main.pushClip("copied later");
    await main.settleClipVault();
    await settings.removeClips(["b"]);
    expect(vault.items()!.map(c => c.text)).toEqual(["copied later", "npm test", "make build"]);
  });

  it("a Clear in Settings clears the main window too, and nothing comes back", async () => {
    const vault = fakeVault({ file: file() });
    const { store: main } = await load("saved", vault);
    const settings = await secondWindow(vault);
    main.pushClip("only the main window knows");
    await main.settleClipVault();
    await settings.clearClips();
    expect(vault.items()).toBeNull();
    // A write from the main window before it hears of the Clear.
    main.pushClip("in flight");
    await main.settleClipVault();
    expect(vault.items()!.length).toBeGreaterThan(0);
    tell();
    await main.settleClipVault();
    expect(main.getClips()).toEqual([]);
    expect(vault.items()).toEqual([]);
    // Copying works as before afterwards, in either window's view.
    main.pushClip("after the clear");
    await main.settleClipVault();
    expect(vault.items()!.map(c => c.text)).toEqual(["after the clear"]);
    tell();
    await settings.settleClipVault();
    expect(settings.getClips()).toEqual([]);
  });

  it("a deletion in the main window reaches Settings' review list", async () => {
    const vault = fakeVault({ file: file() });
    const { store: main } = await load("saved", vault);
    const settings = await secondWindow(vault);
    expect(settings.sensitiveClips().map(c => c.id)).toEqual(["b"]);
    main.deleteClip("b");
    await main.settleClipVault();
    tell();
    expect(settings.sensitiveClips()).toEqual([]);
    expect(settings.savedClipCount()).toBe(2);
  });

  it("a window that opens later does not show, and drops, an item another window removed", async () => {
    const vault = fakeVault({ file: file() });
    const { store: main } = await load("saved", vault);
    main.deleteClip("b");
    await main.settleClipVault();
    // An older write brought it back before this window opened.
    vault.state.file = JSON.stringify(file());
    const settings = await secondWindow(vault);
    expect(settings.getClips().map(c => c.id)).toEqual(["a", "c"]);
    expect(vault.items()!.map(c => c.id)).toEqual(["a", "c"]);
  });

  it("a removal while history is not saved rewrites the file from what it holds", async () => {
    const vault = fakeVault({ file: file() });
    const { store: main } = await load("saved", vault);
    main.pushClip("copied later");
    await main.settleClipVault();
    const settings = await secondWindow(vault);
    (await import("../settings/preferences")).setPrefs({ clipboardHistory: "session" });
    vault.state.file = JSON.stringify([{ id: "z", text: "written elsewhere", createdAt: 9 }, ...file()]);
    await settings.removeClips(["b"]);
    expect(vault.items()!.map(c => c.id)).toEqual(["z", "a", "c"]);
  });
});
