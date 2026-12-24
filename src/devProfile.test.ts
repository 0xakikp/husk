// @vitest-environment happy-dom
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

describe("Glyph Dev sandbox security policy status", () => {
  const statusLabel = () =>
    [...document.querySelectorAll('[role="status"]')]
      .map((element) => element.getAttribute("aria-label") ?? "")
      .filter((label) => label.startsWith("Glyph Dev security policy"));
  const report = (directive: string, blocked: string, legacy = false, source?: [string, number, number]) =>
    document.body.dispatchEvent(Object.assign(
      new Event("securitypolicyviolation", { bubbles: true }),
      legacy ? { violatedDirective: directive, blockedURI: blocked } : { effectiveDirective: directive, blockedURI: blocked },
      source ? { sourceFile: source[0], lineNumber: source[1], columnNumber: source[2] } : {},
    ));
  afterEach(() => document.body.replaceChildren());

  it("counts the window's policy reports from before startup ends, behind an eval control", async () => {
    vi.stubEnv("VITE_GLYPH_DEV_PROFILE", "1");
    const { profile } = await load();
    const refused = () => { throw new EvalError("Refused to evaluate a string as JavaScript"); };
    const policy = profile.watchContentSecurityPolicy(document, refused);
    report("worker-src", "https://example.test/early.js");
    expect(statusLabel()).toEqual([]);
    policy.show();
    expect(statusLabel()).toEqual(["Glyph Dev security policy: eval refused; 1 report: worker-src https://example.test/early.js"]);
    report("script-src", "eval");
    report("img-src", "https://example.test/a.png");
    report("img-src", "https://example.test/a.png");
    report("frame-src", "x".repeat(300), true);
    const [label] = statusLabel();
    expect(label).toContain("eval refused; 5 reports: ");
    expect(label).toContain("script-src eval; img-src https://example.test/a.png (2); frame-src ");
    expect(label).toContain(`frame-src ${"x".repeat(100)}`);
    expect(label).not.toContain("x".repeat(101));
    for (let i = 0; i < 4; i++) report("connect-src", `https://example.test/${i}`);
    expect(statusLabel()[0]).toMatch(/9 reports: .*; 2 more$/);
    policy.stop();
    report("connect-src", "https://example.test/after-stop");
    expect(statusLabel()[0]).toMatch(/9 reports/);
  });

  it("names where each report came from, without the app's origin, so two causes of one directive stay apart", async () => {
    const { profile } = await load();
    const policy = profile.watchContentSecurityPolicy(document, () => { throw new EvalError("refused"); });
    policy.show();
    report("script-src", "eval", false, ["tauri://localhost/assets/index-a1.js", 1, 2045]);
    report("script-src", "eval", false, ["tauri://localhost/assets/schemas-b2.js", 1, 377]);
    report("script-src", "eval", false, ["tauri://localhost/assets/schemas-b2.js", 1, 377]);
    report("img-src", "https://example.test/x.png", false, ["http://localhost:1420/" + "d/".repeat(60) + "deep.js", 3, 4]);
    const [label] = statusLabel();
    expect(label).toContain("4 reports: script-src eval at assets/index-a1.js:1:2045; script-src eval at assets/schemas-b2.js:1:377 (2); ");
    expect(label).not.toContain("tauri://");
    expect(label).not.toContain("localhost:1420");
    expect(label).toContain(`img-src https://example.test/x.png at ${("d/".repeat(60) + "deep.js").slice(0, 80)}:3:4`);
  });

  it("says when the policy is not in force, or the control failed for another reason", async () => {
    const { profile } = await load();
    profile.watchContentSecurityPolicy(document, () => 0).show();
    expect(statusLabel()).toEqual(["Glyph Dev security policy: eval allowed; 0 reports"]);
    document.body.replaceChildren();
    profile.watchContentSecurityPolicy(document, () => { throw new TypeError("other"); }).show();
    expect(statusLabel()).toEqual(["Glyph Dev security policy: eval probe failed; 0 reports"]);
  });

  it("counts a report that arrives while startup still waits for the native profile", async () => {
    vi.stubEnv("VITE_GLYPH_DEV_PROFILE", "1");
    const { profile } = await load();
    let answer: (info: unknown) => void = () => {};
    const internals = {
      invoke: vi.fn((cmd: string) => (cmd === "dev_profile_info" ? new Promise((resolve) => { answer = resolve; }) : Promise.resolve(undefined))),
    };
    const started = profile.initDevProfile({ __TAURI_INTERNALS__: internals, navigator: {}, document });
    report("img-src", "https://example.test/startup.png");
    answer({ active: true, sandbox: true });
    await started;
    expect(statusLabel()[0]).toMatch(/1 report: img-src https:\/\/example\.test\/startup\.png$/);
  });

  it("shows the status in the sandbox only, never in the personal dev profile or a production build", async () => {
    for (const [env, isSandbox, shown] of [["1", true, 1], ["1", false, 0], ["", true, 0]] as const) {
      vi.stubEnv("VITE_GLYPH_DEV_PROFILE", env);
      const { profile } = await load();
      const { t } = target(isSandbox);
      const listen = vi.spyOn(document, "addEventListener");
      const unlisten = vi.spyOn(document, "removeEventListener");
      await profile.initDevProfile(Object.assign(t, { document }));
      expect(statusLabel()).toHaveLength(shown);
      const listened = listen.mock.calls.filter(([type]) => type === "securitypolicyviolation").length;
      const removed = unlisten.mock.calls.filter(([type]) => type === "securitypolicyviolation").length;
      expect([listened, removed]).toEqual(env === "" ? [0, 0] : isSandbox ? [1, 0] : [1, 1]);
      listen.mockRestore();
      unlisten.mockRestore();
      document.body.replaceChildren();
    }
  });
});
