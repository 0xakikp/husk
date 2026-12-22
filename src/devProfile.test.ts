import { afterEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));

async function load() {
  vi.resetModules();
  const profile = await import("./devProfile");
  const shim = await import("./clipboard/sandboxClipboard");
  return { profile, shim };
}

function target(sandbox: boolean) {
  const calls: Array<[string, unknown]> = [];
  const internals = {
    invoke: vi.fn(async (cmd: string, args?: Record<string, unknown>) => {
      calls.push([cmd, args]);
      if (cmd === "dev_profile_info") return { active: true, sandbox };
      if (cmd === "dev_sandbox_clipboard_read") return "synthetic";
      return undefined;
    }),
  };
  return { calls, t: { __TAURI_INTERNALS__: internals, navigator: {} as { clipboard?: unknown } } };
}

afterEach(() => {
  vi.unstubAllEnvs();
  invoke.mockReset();
});

describe("Glyph Dev sandbox clipboard", () => {
  it("does nothing outside the dev profile build", async () => {
    vi.stubEnv("VITE_GLYPH_DEV_PROFILE", "");
    const { profile } = await load();
    const { t, calls } = target(true);
    expect(await profile.initDevProfile(t)).toEqual({ active: false, sandbox: false });
    expect(calls).toEqual([]);
    expect(profile.isGlyphDevSandbox()).toBe(false);
    expect(t.navigator.clipboard).toBeUndefined();
  });

  it("keeps the system clipboard in the personal dev profile, with the plugin's own IPC calls", async () => {
    vi.stubEnv("VITE_GLYPH_DEV_PROFILE", "1");
    const { profile, shim } = await load();
    const { t } = target(false);
    expect((await profile.initDevProfile(t)).sandbox).toBe(false);
    expect(t.navigator.clipboard).toBeUndefined();
    invoke.mockResolvedValueOnce("system");
    expect(await shim.readText()).toBe("system");
    await shim.writeText("copied");
    await shim.clear();
    expect(invoke.mock.calls).toEqual([
      ["plugin:clipboard-manager|read_text"],
      ["plugin:clipboard-manager|write_text", { label: undefined, text: "copied" }],
      ["plugin:clipboard-manager|clear"],
    ]);
  });

  it("routes plugin and WebKit clipboard access to the sandbox store", async () => {
    vi.stubEnv("VITE_GLYPH_DEV_PROFILE", "1");
    const { profile, shim } = await load();
    const { t, calls } = target(true);
    expect((await profile.initDevProfile(t)).sandbox).toBe(true);
    invoke.mockResolvedValueOnce("synthetic");
    expect(await shim.readText()).toBe("synthetic");
    await shim.writeText("copied");
    await shim.clear();
    expect(invoke.mock.calls).toEqual([
      ["dev_sandbox_clipboard_read"],
      ["dev_sandbox_clipboard_write", { text: "copied" }],
      ["dev_sandbox_clipboard_write", { text: "" }],
    ]);
    const clip = t.navigator.clipboard as { readText(): Promise<string>; writeText(s: string): Promise<void> };
    expect(await clip.readText()).toBe("synthetic");
    await clip.writeText("web");
    expect(calls).toContainEqual(["dev_sandbox_clipboard_write", { text: "web" }]);
    expect(calls.map(([c]) => c).some((c) => c.startsWith("plugin:clipboard-manager"))).toBe(false);
  });

  it("refuses to install without Tauri internals", async () => {
    const { profile } = await load();
    expect(() => profile.installSandboxClipboard({ navigator: {} })).toThrow();
  });
});

describe("Glyph Dev sandbox native clipboard events", () => {
  it("stops native copy and paste before page handlers and replays paste with sandbox text", async () => {
    vi.stubEnv("VITE_GLYPH_DEV_PROFILE", "1");
    const { profile } = await load();
    const { t, calls } = target(true);
    const listeners = new Map<string, (event: Event) => void>();
    const full = Object.assign(t, {
      addEventListener: (type: string, listener: (event: Event) => void) => listeners.set(type, listener),
      getSelection: () => ({ toString: () => "selected" }),
    });
    await profile.initDevProfile(full);
    expect([...listeners.keys()].sort()).toEqual(["copy", "cut", "paste"]);

    const copy = new Event("copy", { cancelable: true });
    listeners.get("copy")!(copy);
    expect(copy.defaultPrevented).toBe(true);
    expect(calls).toContainEqual(["dev_sandbox_clipboard_write", { text: "selected" }]);

    class FakeTransfer { data = new Map<string, string>(); setData(k: string, v: string) { this.data.set(k, v); } }
    class FakeClipboardEvent extends Event {
      clipboardData: FakeTransfer;
      constructor(type: string, init: EventInit & { clipboardData: FakeTransfer }) { super(type, init); this.clipboardData = init.clipboardData; }
    }
    vi.stubGlobal("DataTransfer", FakeTransfer);
    vi.stubGlobal("ClipboardEvent", FakeClipboardEvent);
    const element = new EventTarget();
    const received: string[] = [];
    element.addEventListener("paste", (event) => {
      listeners.get("paste")!(event); // the window capture listener sees the replay too
      received.push((event as FakeClipboardEvent).clipboardData.data.get("text/plain")!);
    });
    const paste = new Event("paste", { cancelable: true });
    Object.defineProperty(paste, "target", { value: element });
    listeners.get("paste")!(paste);
    expect(paste.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(received).toEqual(["synthetic"]));
    vi.unstubAllGlobals();
  });
});
