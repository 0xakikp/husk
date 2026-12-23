import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeNative, settle } from "./fakeServer";
import { LanguageServerManager, editorRootFor, isWithin, translate, type ManagerDeps } from "./manager";
import { validateLanguageServerSettings, type LanguageServerSettings } from "./registry";

type Setup = { roots?: Record<string, string>; canonical?: (dir: string) => string; installed?: (command: string) => boolean; settings?: unknown };

/** Trusted roots map an editor-side prefix to the canonical root that serves it. */
function setup({ roots = { "/w": "/w" }, canonical = (dir) => dir, installed = () => true, settings }: Setup = {}) {
  const native = new FakeNative();
  let current: LanguageServerSettings = validateLanguageServerSettings(settings);
  const trust = {
    status: vi.fn(async (dirs: string[]) => dirs.map((dir) => {
      const canon = canonical(dir);
      const root = Object.values(roots).filter((r) => isWithin(canon, r)).sort((a, b) => b.length - a.length)[0] ?? null;
      return { canonical: canon, trustedRoot: root };
    })),
  };
  const resolve = vi.fn(async (commands: string[]) => commands.map((command) => ({ command, path: installed(command) ? `/usr/bin/${command}` : null })));
  const deps: ManagerDeps = {
    native, trust, resolve, settings: () => current,
    onReady: vi.fn(), onEnded: vi.fn(), onDiagnostics: vi.fn(),
  };
  const manager = new LanguageServerManager(deps);
  return { manager, native, trust, resolve, deps, setSettings: (value: unknown) => { current = validateLanguageServerSettings(value); } };
}

afterEach(() => { vi.useRealTimers(); });

describe("path helpers", () => {
  it("compares whole components and refuses dot segments", () => {
    expect(isWithin("/w/a", "/w")).toBe(true);
    expect(isWithin("/w", "/w/")).toBe(true);
    expect(isWithin("/wx/a", "/w")).toBe(false);
    expect(isWithin("/w/../etc/passwd", "/w")).toBe(false);
    expect(isWithin("/w/./a", "/w")).toBe(false);
    expect(isWithin("", "/w")).toBe(false);
    expect(isWithin("C:\\w\\a", "C:/w")).toBe(true);
  });

  it("derives the editor's spelling of a canonical root", () => {
    expect(editorRootFor("/tmp/w/src", "/private/tmp/w/src", "/private/tmp/w")).toBe("/tmp/w");
    expect(editorRootFor("/private/tmp/w", "/private/tmp/w", "/private/tmp/w")).toBe("/private/tmp/w");
    expect(editorRootFor("/tmp/xsrc", "/private/tmp/w/src", "/private/tmp/w")).toBeNull();
    expect(editorRootFor("/tmp/w/src", "/elsewhere/src", "/private/tmp/w")).toBeNull();
    expect(translate("/tmp/w/src/a.ts", "/tmp/w", "/private/tmp/w")).toBe("/private/tmp/w/src/a.ts");
    expect(translate("/tmp/v/a.ts", "/tmp/w", "/private/tmp/w")).toBeNull();
  });
});

describe("eligibility", () => {
  it("never starts a server for untrusted folders, remote files, switched-off or unknown types", async () => {
    const { manager, native, resolve } = setup();
    expect(await manager.clientFor("/elsewhere/a.ts", false)).toBeNull();
    expect((await manager.eligibility("/elsewhere/a.ts", false)).reason).toMatch(/not trusted/);
    expect(await manager.clientFor("/w/a.ts", true)).toBeNull();
    expect((await manager.eligibility("/w/a.ts", true)).reason).toMatch(/remote host/);
    expect(await manager.clientFor("/w/index.html", false)).toBeNull();
    expect((await manager.eligibility("/w/index.html", false)).reason).toMatch(/switched off/);
    expect(await manager.clientFor("/w/notes.unknown", false)).toBeNull();
    expect(native.sessions).toEqual([]);
    expect(resolve).not.toHaveBeenCalled();
  });

  it("reports a missing executable without starting anything", async () => {
    const { manager, native } = setup({ installed: () => false });
    expect(await manager.clientFor("/w/a.go", false)).toBeNull();
    expect(native.sessions).toEqual([]);
    const [status] = manager.statuses();
    expect(status.state).toEqual({ kind: "unavailable", message: "gopls not found on PATH" });
    const adapter = manager.adapterFor("/w/a.go")!;
    expect(await manager.detect(adapter, "/w")).toBeNull();
  });

  it("tries launch candidates in order and uses the first that is installed", async () => {
    const { manager, native } = setup({ installed: (command) => command === "pylsp" });
    const client = await manager.clientFor("/w/a.py", false);
    expect(client?.command).toBe("pylsp");
    expect(native.last.command).toBe("pylsp");
  });
});

describe("one server per trusted root", () => {
  it("shares one start between concurrent callers", async () => {
    const { manager, native, deps } = setup();
    const [a, b, c] = await Promise.all([manager.clientFor("/w/a.ts", false), manager.clientFor("/w/b.ts", false), manager.clientFor("/w/src/c.tsx", false)]);
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(native.sessions.length).toBe(1);
    expect(deps.onReady).toHaveBeenCalledTimes(1);
  });

  it("serves a nested trusted worktree with its own server", async () => {
    const { manager, native } = setup({ roots: { "/w": "/w", "/w/worktrees/x": "/w/worktrees/x" } });
    const outer = await manager.clientFor("/w/a.ts", false);
    const inner = await manager.clientFor("/w/worktrees/x/a.ts", false);
    expect(outer?.root).toBe("/w");
    expect(inner?.root).toBe("/w/worktrees/x");
    expect(native.sessions.map((s) => s.root)).toEqual(["/w", "/w/worktrees/x"]);
  });

  it("starts the server at the canonical root and translates paths both ways", async () => {
    const { manager, native } = setup({ roots: { "/private/tmp/w": "/private/tmp/w" }, canonical: (dir) => dir.replace(/^\/tmp\//, "/private/tmp/") });
    const client = await manager.clientFor("/tmp/w/src/a.ts", false);
    expect(client?.root).toBe("/private/tmp/w");
    expect(native.last.root).toBe("/private/tmp/w");
    const key = manager.keyFor(client!);
    expect(manager.editorRoot(key)).toBe("/tmp/w");
    expect(manager.toServerPath(key, "/tmp/w/src/a.ts")).toBe("/private/tmp/w/src/a.ts");
    expect(manager.toEditorPath(key, "/private/tmp/w/lib/b.ts")).toBe("/tmp/w/lib/b.ts");
    expect(manager.serverUri(key, "/tmp/w/src/a b.ts")).toBe("file:///private/tmp/w/src/a%20b.ts");
  });

  it("passes on diagnostics only for files inside the server's root", async () => {
    const { manager, native, deps } = setup();
    await manager.clientFor("/w/a.ts", false);
    native.notify(native.last, "textDocument/publishDiagnostics", { uri: "file:///etc/passwd", diagnostics: [] });
    native.notify(native.last, "textDocument/publishDiagnostics", { uri: "https://example.com/a.ts", diagnostics: [] });
    native.notify(native.last, "textDocument/publishDiagnostics", { uri: "file:///w/../etc/passwd", diagnostics: [] });
    native.notify(native.last, "textDocument/publishDiagnostics", { uri: "file:///w/a.ts", diagnostics: [] });
    expect(deps.onDiagnostics).toHaveBeenCalledTimes(1);
    expect(vi.mocked(deps.onDiagnostics!).mock.calls[0][1].uri).toBe("file:///w/a.ts");
  });
});

describe("stopping", () => {
  it("a stop during start cancels it cleanly", async () => {
    const { manager, native, deps } = setup();
    let open!: () => void;
    native.gate = new Promise((resolve) => { open = resolve; });
    const pending = manager.clientFor("/w/a.ts", false);
    await settle();
    const [status] = manager.statuses();
    expect(status.state.kind).toBe("starting");
    await manager.stop(status.key);
    open();
    expect(await pending).toBeNull();
    expect(native.last.stopped).toBe(true);
    expect(deps.onReady).not.toHaveBeenCalled();
  });

  it("a person's stop holds until restart; idle, trust and settings stops do not", async () => {
    const { manager, native } = setup();
    const first = await manager.clientFor("/w/a.ts", false);
    const key = manager.keyFor(first!);
    await manager.stop(key);
    expect(await manager.clientFor("/w/a.ts", false)).toBeNull();
    expect(native.sessions.length).toBe(1);
    await manager.restart(key);
    expect(manager.clientByKey(key)).not.toBeNull();
    expect(native.sessions.length).toBe(2);
    for (const reason of ["idle", "trust", "settings"] as const) {
      await manager.stop(key, reason);
      expect(await manager.clientFor("/w/a.ts", false), reason).not.toBeNull();
    }
    expect(native.sessions.length).toBe(5);
  });

  it("stops an idle server after its last document closes, unless one reopens", async () => {
    vi.useFakeTimers();
    const { manager, native } = setup({ settings: { idleMinutes: 1 } });
    const pending = manager.clientFor("/w/a.ts", false);
    await vi.advanceTimersByTimeAsync(10);
    const client = (await pending)!;
    const key = manager.keyFor(client);
    client.didOpen("file:///w/a.ts", "typescript", "x");
    client.didClose("file:///w/a.ts");
    manager.release(key);
    await vi.advanceTimersByTimeAsync(30_000);
    manager.retain(key);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(client.status).toBe("running");
    manager.release(key);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(client.status).toBe("stopped");
    expect(native.last.stopped).toBe(true);
  });

  it("never idles out while a document is open, or when idle stop is off", async () => {
    vi.useFakeTimers();
    const { manager, setSettings } = setup({ settings: { idleMinutes: 1 } });
    const pending = manager.clientFor("/w/a.ts", false);
    await vi.advanceTimersByTimeAsync(10);
    const client = (await pending)!;
    const key = manager.keyFor(client);
    client.didOpen("file:///w/a.ts", "typescript", "x");
    manager.release(key);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(client.status).toBe("running");
    setSettings({ idleMinutes: 0 });
    client.didClose("file:///w/a.ts");
    manager.release(key);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(client.status).toBe("running");
  });

  it("withdrawing trust stops only the servers under that folder", async () => {
    const { manager } = setup({ roots: { "/w": "/w", "/v": "/v" } });
    const w = await manager.clientFor("/w/a.ts", false);
    const v = await manager.clientFor("/v/a.ts", false);
    await manager.stopWithin("/w");
    expect(w?.status).toBe("stopped");
    expect(v?.status).toBe("running");
  });

  it("stops servers that Settings switch off or launch differently", async () => {
    const { manager, native, setSettings } = setup();
    const ts = await manager.clientFor("/w/a.ts", false);
    const go = await manager.clientFor("/w/a.go", false);
    setSettings({ overrides: { typescript: { enabled: false }, gopls: { command: "/opt/go/bin/gopls" } } });
    await manager.applySettings();
    expect(ts?.status).toBe("stopped");
    expect(go?.status).toBe("stopped");
    expect(await manager.clientFor("/w/a.ts", false)).toBeNull();
    const relaunched = await manager.clientFor("/w/a.go", false);
    expect(relaunched?.command).toBe("/opt/go/bin/gopls");
    expect(native.last.command).toBe("/opt/go/bin/gopls");
  });
});

describe("crash recovery", () => {
  it("restarts after a crash with backoff and gives up after three crashes in five minutes", async () => {
    vi.useFakeTimers();
    const { manager, native, deps } = setup();
    const pending = manager.clientFor("/w/a.rs", false);
    await vi.advanceTimersByTimeAsync(10);
    const key = manager.keyFor((await pending)!);

    native.crash(native.last, 101, ["thread 'main' panicked"]);
    expect(deps.onEnded).toHaveBeenCalledTimes(1);
    expect(manager.statusFor(key)?.state).toEqual({ kind: "error", message: "Exited with code 101: thread 'main' panicked" });
    await vi.advanceTimersByTimeAsync(999);
    expect(native.sessions.length).toBe(1);
    await vi.advanceTimersByTimeAsync(20);
    expect(native.sessions.length).toBe(2);
    expect(manager.clientByKey(key)).not.toBeNull();

    native.crash(native.last, 101);
    await vi.advanceTimersByTimeAsync(2_020);
    expect(native.sessions.length).toBe(3);

    native.crash(native.last, 101);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(native.sessions.length).toBe(3);
    expect(await manager.clientFor("/w/a.rs", false)).toBeNull();
    expect(manager.statusFor(key)?.restarts).toBe(2);

    // A restart by the person clears the record.
    const restarting = manager.restart(key);
    await vi.advanceTimersByTimeAsync(10);
    await restarting;
    expect(manager.clientByKey(key)).not.toBeNull();
    expect(native.sessions.length).toBe(4);
  });

  it("does not restart a server that was stopped on purpose", async () => {
    vi.useFakeTimers();
    const { manager, native } = setup();
    const pending = manager.clientFor("/w/a.rs", false);
    await vi.advanceTimersByTimeAsync(10);
    const key = manager.keyFor((await pending)!);
    native.crash(native.last, 1);
    await manager.stop(key);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(native.sessions.length).toBe(1);
  });
});
