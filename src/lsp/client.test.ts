import { afterEach, describe, expect, it, vi } from "vitest";
import { CancelledError, LanguageClient, configurationFor, pathToUri, uriToPath, type ClientHooks } from "./client";
import { FakeNative, methods, notifications, settle } from "./fakeServer";
import { BUILTIN_ADAPTERS } from "./registry";

const adapter = (id: string) => BUILTIN_ADAPTERS.find((a) => a.id === id)!;

function client(native: FakeNative, id = "typescript", root = "/w/my project", hooks: ClientHooks = {}) {
  return new LanguageClient(adapter(id), root, adapter(id).launch[0].command, adapter(id).launch[0].args, native, hooks);
}

async function running(capabilities?: Record<string, unknown>, id = "typescript", hooks: ClientHooks = {}) {
  const native = new FakeNative();
  if (capabilities) native.capabilities = capabilities;
  const c = client(native, id, "/w/my project", hooks);
  await c.start();
  await settle();
  return { client: c, native, session: native.last };
}

afterEach(() => { vi.useRealTimers(); });

describe("initialize", () => {
  it("sends honest capabilities, the real parent pid and no network features", async () => {
    const { client: c, session } = await running();
    const init = session.received[0];
    expect(init.method).toBe("initialize");
    expect(init.params.processId).toBe(4242);
    expect(init.params.rootUri).toBe("file:///w/my%20project");
    expect(init.params.workspaceFolders).toEqual([{ uri: "file:///w/my%20project", name: "my project" }]);
    expect(init.params.capabilities.general.positionEncodings).toEqual(["utf-16"]);
    expect(init.params.capabilities.textDocument.diagnostic).toEqual({ dynamicRegistration: false, relatedDocumentSupport: false });
    // No file creation, rename or deletion from servers.
    expect(init.params.capabilities.workspace.workspaceEdit.resourceOperations).toEqual([]);
    // tsserver would otherwise run npm for @types.
    expect(init.params.initializationOptions.disableAutomaticTypingAcquisition).toBe(true);
    // Renames reach every use instead of aliasing imports (they are reviewed).
    expect(init.params.initializationOptions.preferences).toEqual({ providePrefixAndSuffixTextForRename: false, allowRenameOfImportPath: false });
    expect(methods(session)).toEqual(["initialize", "initialized", "workspace/didChangeConfiguration"]);
    expect(session.received[2].params.settings.typescript).toEqual({ preferences: { useAliasesForRenames: false } });
    expect(configurationFor("typescript", "javascript")).toEqual({ preferences: { useAliasesForRenames: false } });
    expect(configurationFor("typescript", "formattingOptions")).toBeNull();
    expect(c.status).toBe("running");
    expect(c.serverInfo).toEqual({ name: "fake", version: "1.0" });
    expect(c.program).toBe("/usr/bin/typescript-language-server");
  });

  it("keeps remote schemas off for JSON and YAML", async () => {
    expect((await running(undefined, "json")).session.received[0].params.initializationOptions.handledSchemaProtocols).toEqual(["file"]);
    const { session } = await running(undefined, "yaml");
    const sent = session.received.find((m) => m.method === "workspace/didChangeConfiguration");
    expect(sent?.params.settings.yaml.schemaStore).toEqual({ enable: false, url: "" });
    expect(configurationFor("yaml", "yaml.schemaStore")).toEqual({ enable: false, url: "" });
    expect(configurationFor("gopls", "gopls")).toBeNull();
  });

  it("refuses a server whose positions are not UTF-16, and stops it", async () => {
    const native = new FakeNative();
    native.capabilities = { positionEncoding: "utf-8" };
    const c = client(native);
    await expect(c.start()).rejects.toThrow(/utf-8 positions/);
    expect(c.status).toBe("error");
    expect(native.last.stopped).toBe(true);
    native.capabilities = { positionEncoding: "utf-16" };
    const ok = client(native);
    await ok.start();
    expect(ok.status).toBe("running");
  });

  it("treats a malformed initialize result as no capabilities", async () => {
    const native = new FakeNative();
    native.answer = (m) => (m.method === "initialize" ? "nonsense" : undefined);
    const c = client(native);
    await c.start();
    expect(c.capabilities).toEqual({});
    c.didOpen("file:///w/a.ts", "typescript", "x");
    expect(notifications(native.last)).toEqual([]);
  });

  it("answers a server message that arrives before the start result", async () => {
    const native = new FakeNative();
    native.beforeReturn = (session) => native.request(session, "early", "workspace/configuration", { items: [{ section: "x" }] });
    const c = client(native);
    await c.start();
    await settle();
    expect(c.status).toBe("running");
    expect(native.last.received.find((m) => m.id === "early")).toMatchObject({ result: [null] });
  });
});

describe("cancellation and exits", () => {
  it("a stop while the process starts ends it the moment it exists", async () => {
    const native = new FakeNative();
    let open!: () => void;
    native.gate = new Promise((resolve) => { open = resolve; });
    const c = client(native);
    const start = c.start();
    await c.stop();
    open();
    await expect(start).rejects.toBeInstanceOf(CancelledError);
    expect(c.status).toBe("stopped");
    expect(native.last.stopped).toBe(true);
    expect(native.last.received).toEqual([]);
  });

  it("a stop during initialize cancels it", async () => {
    const native = new FakeNative();
    native.answer = () => undefined;
    const onExit = vi.fn();
    const c = client(native, "typescript", "/w", { onExit });
    const start = c.start();
    await settle();
    expect(methods(native.last)).toEqual(["initialize"]);
    await c.stop();
    await expect(start).rejects.toBeInstanceOf(CancelledError);
    expect(c.status).toBe("stopped");
    expect(c.error).toBeNull();
    expect(onExit).toHaveBeenCalledWith(expect.objectContaining({ expected: true }));
  });

  it("a crash reports the exit code and last stderr line and forgets documents", async () => {
    const onExit = vi.fn();
    const { client: c, native, session } = await running(undefined, "typescript", { onExit });
    c.didOpen("file:///w/a.ts", "typescript", "x");
    native.crash(session, 3, ["", "panic: boom", " "]);
    expect(c.status).toBe("error");
    expect(c.error).toBe("Exited with code 3: panic: boom");
    expect(onExit).toHaveBeenCalledWith(expect.objectContaining({ expected: false, code: 3 }));
    expect(c.openDocuments.size).toBe(0);
    await expect(c.request("textDocument/hover", {})).rejects.toThrow(/not running/);
  });

  it("an exit while starting keeps its reason; the rustup proxy gets the fix", async () => {
    for (const [stderr, expected] of [
      [["error: Unknown binary 'rust-analyzer' in official toolchain 'stable-aarch64-apple-darwin'."], /rustup component add rust-analyzer/],
      [["node: not found"], /^Exited with code 127: node: not found$/],
    ] as const) {
      const native = new FakeNative();
      native.answer = () => undefined;
      const c = client(native, "rust-analyzer", "/w");
      const start = c.start();
      await settle();
      native.crash(native.last, 127, [...stderr]);
      await expect(start).rejects.toThrow();
      expect(c.status).toBe("error");
      expect(c.error).toMatch(expected);
    }
  });

  it("a transport failure stops the process and keeps the reason", async () => {
    const { client: c, session } = await running();
    session.failSends = true;
    c.notify("workspace/didChangeConfiguration", { settings: {} });
    await settle();
    expect(session.stopped).toBe(true);
    expect(c.status).toBe("error");
    expect(c.error).toBe("send failed");
  });
});

describe("stop", () => {
  it("sends shutdown, then exit, then ends the process group", async () => {
    const onExit = vi.fn();
    const { client: c, session } = await running(undefined, "typescript", { onExit });
    await c.stop();
    expect(methods(session).slice(-2)).toEqual(["shutdown", "exit"]);
    expect(session.stopped).toBe(true);
    expect(c.status).toBe("stopped");
    await settle();
    expect(onExit).toHaveBeenCalledWith(expect.objectContaining({ expected: true }));
    await c.stop();
  });

  it("does not wait more than two seconds for a hung server", async () => {
    vi.useFakeTimers();
    const native = new FakeNative();
    native.answer = (m) => (m.method === "initialize" ? { capabilities: {} } : undefined);
    const c = client(native);
    const start = c.start();
    await vi.advanceTimersByTimeAsync(5);
    await start;
    const stopping = c.stop();
    await vi.advanceTimersByTimeAsync(2_100);
    await stopping;
    expect(native.last.stopped).toBe(true);
    expect(methods(native.last)).not.toContain("exit");
    expect(c.status).toBe("stopped");
  });
});

describe("document sync", () => {
  const uri = "file:///w/a.ts";
  const range = { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } };

  it("sends incremental changes with increasing versions", async () => {
    const { client: c, session } = await running({ textDocumentSync: 2 });
    c.didOpen(uri, "typescript", "a");
    c.didOpen(uri, "typescript", "ignored");
    c.didChange(uri, [{ range, text: "b" }], () => "full");
    c.didChange(uri, null, () => "flushed");
    expect(c.version(uri)).toBe(3);
    c.didClose(uri);
    await settle();
    expect(notifications(session)).toEqual([
      ["textDocument/didOpen", { textDocument: { uri, languageId: "typescript", version: 1, text: "a" } }],
      ["textDocument/didChange", { textDocument: { uri, version: 2 }, contentChanges: [{ range, text: "b" }] }],
      ["textDocument/didChange", { textDocument: { uri, version: 3 }, contentChanges: [{ text: "flushed" }] }],
      ["textDocument/didClose", { textDocument: { uri } }],
    ]);
    expect(c.isOpen(uri)).toBe(false);
  });

  it("sends the full text to full-sync servers", async () => {
    const { client: c, session } = await running({ textDocumentSync: { openClose: true, change: 1 } });
    c.didOpen(uri, "typescript", "a");
    c.didChange(uri, [{ range, text: "b" }], () => "ba");
    await settle();
    expect(notifications(session)[1]).toEqual(["textDocument/didChange", { textDocument: { uri, version: 2 }, contentChanges: [{ text: "ba" }] }]);
  });

  it("sends nothing a server did not ask for", async () => {
    const { client: c, session } = await running({ textDocumentSync: { openClose: true, change: 0 } });
    c.didOpen(uri, "typescript", "a");
    c.didChange(uri, [{ range, text: "b" }], () => "ba");
    c.didSave(uri, "ba");
    await settle();
    expect(notifications(session).map(([method]) => method)).toEqual(["textDocument/didOpen"]);
    const none = await running({});
    none.client.didOpen(uri, "typescript", "a");
    expect(none.client.isOpen(uri)).toBe(true);
    expect(notifications(none.session)).toEqual([]);
  });

  it("includes saved text only when asked", async () => {
    const withText = await running({ textDocumentSync: { openClose: true, change: 2, save: { includeText: true } } });
    withText.client.didOpen(uri, "typescript", "a");
    withText.client.didSave(uri, "saved");
    await settle();
    expect(notifications(withText.session).pop()).toEqual(["textDocument/didSave", { textDocument: { uri }, text: "saved" }]);
    const bare = await running({ textDocumentSync: { openClose: true, change: 2, save: true } });
    bare.client.didOpen(uri, "typescript", "a");
    bare.client.didSave(uri, "saved");
    await settle();
    expect(notifications(bare.session).pop()).toEqual(["textDocument/didSave", { textDocument: { uri } }]);
  });
});

describe("server requests", () => {
  it("refuses server edits without a review hook", async () => {
    const { native, session } = await running();
    native.request(session, 9, "workspace/applyEdit", { edit: { changes: {} } });
    await settle();
    expect(session.received.find((m) => m.id === 9)?.result).toEqual({ applied: false, failureReason: "Glyph applies server edits only after review." });
  });

  it("caps configuration answers and declines documents and dynamic registration", async () => {
    const { native, session } = await running(undefined, "yaml");
    native.request(session, 1, "workspace/configuration", { items: Array.from({ length: 100 }, () => ({ section: "yaml" })) });
    native.request(session, 2, "window/showDocument", { uri: "https://example.com" });
    native.request(session, 3, "client/registerCapability", { registrations: [{ id: "x", method: "workspace/didChangeWatchedFiles" }] });
    await settle();
    const answers = new Map(session.received.filter((m) => m.method === undefined).map((m) => [m.id, m.result]));
    expect((answers.get(1) as unknown[]).length).toBe(64);
    expect(answers.get(2)).toEqual({ success: false });
    expect(answers.get(3)).toBeNull();
  });

  it("tracks progress from begin to end", async () => {
    const onStatus = vi.fn();
    const { client: c, native, session } = await running(undefined, "typescript", { onStatus });
    native.notify(session, "$/progress", { token: "t", value: { kind: "begin", title: "Indexing" } });
    native.notify(session, "$/progress", { token: "t", value: { kind: "report", message: "3/9", percentage: 33.4 } });
    expect(c.progress).toBe("Indexing · 3/9 33%");
    native.notify(session, "$/progress", { token: "t", value: { kind: "end" } });
    expect(c.progress).toBeNull();
    native.notify(session, "$/progress", { token: { bad: 1 }, value: { kind: "begin" } });
    expect(c.progress).toBeNull();
    expect(onStatus).toHaveBeenCalled();
  });

  it("keeps the latest error or warning meant for the person until it is dismissed", async () => {
    const onStatus = vi.fn();
    const { client: c, native, session } = await running(undefined, "kotlin", { onStatus });
    // Routine log lines and logged warnings are not notices.
    native.notify(session, "window/logMessage", { type: 3, message: "Indexing 40 files" });
    native.notify(session, "window/logMessage", { type: 2, message: "Slow file" });
    expect(c.notice).toBeNull();
    // A logged error (the Kotlin server reports a failed import this way) keeps its first line.
    onStatus.mockClear();
    native.notify(session, "window/logMessage", { type: 1, message: "\n  Failed to install the Maven import plugin: Cannot execute [mvn]\n  at stack" });
    expect(c.notice).toEqual({ level: "error", text: "Failed to install the Maven import plugin: Cannot execute [mvn]" });
    expect(onStatus).toHaveBeenCalled();
    // A shown warning replaces it; malformed and empty messages are ignored.
    native.notify(session, "window/showMessage", { type: 2, message: "No go.mod file was found." });
    native.notify(session, "window/showMessage", { type: 1, message: 42 });
    native.notify(session, "window/showMessage", { type: 1, message: "   " });
    expect(c.notice).toEqual({ level: "warning", text: "No go.mod file was found." });
    native.request(session, 5, "window/showMessageRequest", { type: 1, message: "x".repeat(400), actions: [{ title: "Retry" }] });
    await settle();
    expect(c.notice?.text).toHaveLength(300);
    expect(c.log.some((line) => line.startsWith("[request] x"))).toBe(true);
    c.dismissNotice();
    expect(c.notice).toBeNull();
  });
});

describe("file URIs", () => {
  it("encodes every path segment and decodes it back", () => {
    const path = "/Users/a b/#x?y%z/ü.ts";
    expect(pathToUri(path)).toBe("file:///Users/a%20b/%23x%3Fy%25z/%C3%BC.ts");
    expect(uriToPath(pathToUri(path))).toBe(path);
    expect(pathToUri("C:\\Work\\a b.ts")).toBe("file:///C:/Work/a%20b.ts");
    expect(uriToPath("file:///C:/Work/a%20b.ts")).toBe("C:/Work/a b.ts");
    expect(uriToPath("file://localhost/w/a.ts")).toBe("/w/a.ts");
  });

  it("refuses remote hosts, other schemes and control characters", () => {
    expect(uriToPath("file://server/share/a.ts")).toBeNull();
    expect(uriToPath("https://example.com/a.ts")).toBeNull();
    expect(uriToPath("untitled:Untitled-1")).toBeNull();
    expect(uriToPath("file:///w/a%00b")).toBeNull();
    expect(uriToPath("file:///w/a%0Ab")).toBeNull();
    expect(uriToPath(42 as never)).toBeNull();
    expect(uriToPath(`file:///${"a".repeat(9000)}`)).toBeNull();
  });
});
