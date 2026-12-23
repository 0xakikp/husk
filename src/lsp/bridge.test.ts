import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";

vi.mock("../editor/monacoEnv", async () => ({ monaco: (await import("./fakeMonaco")).fake.monaco }));
const aliasLoad = vi.hoisted(() => ({ fail: false }));
vi.mock("./aliases", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./aliases")>();
  return { ...actual, ensureAlias: async (language: string) => (aliasLoad.fail ? null : actual.aliasFor(language)) };
});

import { registerLocalFileOpener } from "../editor/navigation";
import { fake, resetFake, type FakeModel } from "./fakeMonaco";
import { MonacoLanguageBridge, type EditReview } from "./bridge";
import { FakeNative, notifications, settle, type FakeSession, type Message } from "./fakeServer";
import { LanguageServerManager } from "./manager";
import { validateLanguageServerSettings } from "./registry";

type Model = FakeModel;
type Answer = (message: Message, session: FakeSession) => unknown;

const CAPABILITIES = {
  textDocumentSync: 2,
  hoverProvider: true,
  renameProvider: { prepareProvider: true },
  completionProvider: { triggerCharacters: ["."] },
  documentFormattingProvider: true,
  codeActionProvider: { resolveProvider: true },
  executeCommandProvider: { commands: ["fake.fix"] },
};

let native: FakeNative;
let manager: LanguageServerManager;
let bridge: MonacoLanguageBridge;
let review: Mock<(request: EditReview) => Promise<{ applied: boolean; reason?: string }>>;
let notify: Mock<(message: string, variant?: "info" | "error") => void>;
let opened: Array<[string, number, number]>;
let unregister: () => void;

function setup(answers: Record<string, Answer> = {}, capabilities: Record<string, unknown> = CAPABILITIES) {
  native = new FakeNative();
  native.capabilities = capabilities;
  const base = native.answer;
  native.answer = (message, session) => (message.method && answers[message.method] ? answers[message.method](message, session) : base(message, session));
  let wired: MonacoLanguageBridge | null = null;
  manager = new LanguageServerManager({
    native,
    trust: { status: async (dirs) => dirs.map((dir) => ({ canonical: dir, trustedRoot: dir === "/w" || dir.startsWith("/w/") ? "/w" : null })) },
    resolve: async (commands) => commands.map((command) => ({ command, path: `/usr/bin/${command}` })),
    settings: () => validateLanguageServerSettings(undefined),
    onDiagnostics: (client, params) => wired?.onDiagnostics(client, params),
    onApplyEdit: (client, params) => wired!.onApplyEdit(client, params),
    onReady: (client) => wired?.onReady(client),
    onEnded: (client) => wired?.onEnded(client),
    onRefresh: (client) => wired?.onRefresh(client),
  });
  review = vi.fn(async () => ({ applied: true }));
  notify = vi.fn();
  bridge = new MonacoLanguageBridge({ manager, review, readPreview: async () => "preview text\n", notify, log: () => {} });
  wired = bridge;
}

function model(path: string, text: string, language = "typescript") {
  return new fake.Model(fake.Uri.file(path), text, language);
}

async function attached(path = "/w/a.ts", text = "const count = 1;\ncount.toFixed();\n", language = "typescript") {
  const m = model(path, text, language);
  bridge.attach(m as never, path, false);
  await vi.waitFor(() => expect(bridge.keyFor(m as never)).not.toBeNull());
  return m;
}

const provider = (kind: string, language = "glyph-lsp-typescript") => {
  const entries = fake.providers.filter((p) => p.kind === kind && p.language === language && !p.disposed);
  expect(entries.length, `${kind} providers for ${language}`).toBe(1);
  return entries[0].provider;
};
const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() {} }) };
const pos = (lineNumber: number, column: number) => ({ lineNumber, column });

beforeEach(() => {
  aliasLoad.fail = false;
  opened = [];
  unregister = registerLocalFileOpener((path, { line, column }) => { opened.push([path, line, column]); });
});

afterEach(() => {
  bridge?.dispose();
  unregister();
  resetFake();
});

describe("attaching documents", () => {
  it("serves only local file tabs in trusted folders", async () => {
    setup();
    const clientFor = vi.spyOn(manager, "clientFor");
    const remote = model("/w/remote.ts", "x");
    bridge.attach(remote as never, "/w/remote.ts", true);
    const note = new fake.Model(new fake.Uri("glyph-note", "/n/1"), "x", "markdown");
    bridge.attach(note as never, "/n/1", false);
    expect(clientFor).not.toHaveBeenCalled();
    const outside = model("/elsewhere/a.ts", "x");
    bridge.attach(outside as never, "/elsewhere/a.ts", false);
    await vi.waitFor(() => expect(bridge.isPending(outside as never)).toBe(false));
    expect(bridge.keyFor(outside as never)).toBeNull();
    expect(native.sessions).toEqual([]);
    expect(bridge.isRemote(remote as never)).toBe(true);
  });

  it("opens the document on the server under the worker-free alias, and restores it when the server ends", async () => {
    setup();
    const m = await attached();
    expect(m.language).toBe("glyph-lsp-typescript");
    expect(notifications(native.last)[0]).toEqual(["textDocument/didOpen", {
      textDocument: { uri: "file:///w/a.ts", languageId: "typescript", version: 1, text: "const count = 1;\ncount.toFixed();\n" },
    }]);
    await manager.stop(bridge.keyFor(m as never)!, "settings");
    expect(m.language).toBe("typescript");
    expect(bridge.keyFor(m as never)).toBeNull();
  });

  it("keeps Monaco's own support when the alias cannot load", async () => {
    setup();
    aliasLoad.fail = true;
    const m = model("/w/a.ts", "x");
    bridge.attach(m as never, "/w/a.ts", false);
    await vi.waitFor(() => expect(bridge.isPending(m as never)).toBe(false));
    expect(bridge.keyFor(m as never)).toBeNull();
    expect(m.language).toBe("typescript");
  });

  it("serves one editor copy per server document", async () => {
    setup();
    await attached("/w/a.rs", "fn main() {}\n", "rust");
    // A second model whose editor path maps to the same server file.
    vi.spyOn(manager, "serverUri").mockReturnValue("file:///w/a.rs");
    const twin = model("/w/link/a.rs", "fn main() {}\n", "rust");
    bridge.attach(twin as never, "/w/link/a.rs", false);
    await vi.waitFor(() => expect(bridge.isPending(twin as never)).toBe(false));
    expect(bridge.keyFor(twin as never)).toBeNull();
  });

  it("sends incremental changes, full text on flush, saves, and closes on dispose", async () => {
    setup(undefined, { ...CAPABILITIES, textDocumentSync: { openClose: true, change: 2, save: true } });
    const m = await attached();
    m.type(new fake.Range(1, 7, 1, 12), "total");
    m.setValue("reset\n");
    bridge.saved(m as never);
    m.dispose();
    await settle();
    expect(notifications(native.last).slice(1)).toEqual([
      ["textDocument/didChange", { textDocument: { uri: "file:///w/a.ts", version: 2 }, contentChanges: [{ range: { start: { line: 0, character: 6 }, end: { line: 0, character: 11 } }, text: "total" }] }],
      ["textDocument/didChange", { textDocument: { uri: "file:///w/a.ts", version: 3 }, contentChanges: [{ text: "reset\n" }] }],
      ["textDocument/didSave", { textDocument: { uri: "file:///w/a.ts" } }],
      ["textDocument/didClose", { textDocument: { uri: "file:///w/a.ts" } }],
    ]);
  });

  it("re-attaches open documents after a crash restart", async () => {
    vi.useFakeTimers();
    try {
      setup();
      const m = model("/w/a.ts", "x");
      bridge.attach(m as never, "/w/a.ts", false);
      await vi.advanceTimersByTimeAsync(20);
      expect(bridge.keyFor(m as never)).not.toBeNull();
      native.crash(native.last, 1);
      expect(bridge.keyFor(m as never)).toBeNull();
      expect(m.language).toBe("typescript");
      await vi.advanceTimersByTimeAsync(1_100);
      expect(native.sessions.length).toBe(2);
      expect(bridge.keyFor(m as never)).not.toBeNull();
      expect(notifications(native.last)[0][0]).toBe("textDocument/didOpen");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("diagnostics", () => {
  const diagnostic = (message: string, severity = 1) => ({ range: { start: { line: 0, character: 6 }, end: { line: 0, character: 11 } }, message, severity });

  it("shows current diagnostics and drops results for older versions", async () => {
    setup();
    const m = await attached();
    native.notify(native.last, "textDocument/publishDiagnostics", { uri: "file:///w/a.ts", version: 1, diagnostics: [diagnostic("first"), diagnostic("warn", 2)] });
    expect(fake.markers.get(m)).toMatchObject([{ message: "first", severity: 8, startLineNumber: 1, startColumn: 7 }, { message: "warn", severity: 4 }]);
    expect(bridge.problems(m as never)).toEqual({ errors: 1, warnings: 1 });
    m.type(new fake.Range(1, 1, 1, 1), "x");
    native.notify(native.last, "textDocument/publishDiagnostics", { uri: "file:///w/a.ts", version: 1, diagnostics: [diagnostic("stale")] });
    expect(fake.markers.get(m)).toMatchObject([{ message: "first" }, { message: "warn" }]);
    native.notify(native.last, "textDocument/publishDiagnostics", { uri: "file:///w/a.ts", version: 2, diagnostics: [] });
    expect(fake.markers.get(m)).toEqual([]);
  });

  it("shows on-disk diagnostics published before a file opened, but not results for an earlier open copy", async () => {
    setup();
    const a = await attached();
    native.notify(native.last, "textDocument/publishDiagnostics", { uri: "file:///w/b.ts", diagnostics: [diagnostic("on disk")] });
    native.notify(native.last, "textDocument/publishDiagnostics", { uri: "file:///w/c.ts", version: 7, diagnostics: [diagnostic("old copy")] });
    const b = await attached("/w/b.ts", "const count = 2;\n");
    const c = await attached("/w/c.ts", "const count = 3;\n");
    expect(fake.markers.get(b)).toMatchObject([{ message: "on disk" }]);
    expect(fake.markers.get(c)).toBeUndefined();
    expect(a).toBeDefined();
  });
});

describe("pull diagnostics", () => {
  const diagnostic = (message: string) => ({ range: { start: { line: 0, character: 6 }, end: { line: 0, character: 11 } }, message, severity: 1 });
  const PULL = { ...CAPABILITIES, diagnosticProvider: { interFileDependencies: false, workspaceDiagnostics: false } };

  it("pulls after open and edits, drops answers for old text and keeps unchanged results", async () => {
    const pulls: Message[] = [];
    setup({ "textDocument/diagnostic": (message) => { pulls.push(message); return undefined; } }, PULL);
    const m = await attached();
    await vi.waitFor(() => expect(pulls).toHaveLength(1));
    expect(pulls[0].params).toEqual({ textDocument: { uri: "file:///w/a.ts" } });

    // The document changes before the server answers: that answer is stale.
    m.type(new fake.Range(1, 1, 1, 1), "x");
    native.reply(native.last, pulls[0].id!, { kind: "full", resultId: "old", items: [diagnostic("old")] });
    await settle();
    expect(fake.markers.get(m) ?? []).toEqual([]);

    await vi.waitFor(() => expect(pulls).toHaveLength(2));
    native.reply(native.last, pulls[1].id!, { kind: "full", resultId: "a", items: [diagnostic("current")] });
    await vi.waitFor(() => expect(fake.markers.get(m)).toMatchObject([{ message: "current", severity: 8 }]));
    expect(bridge.problems(m as never)).toEqual({ errors: 1, warnings: 0 });

    m.type(new fake.Range(1, 1, 1, 1), "y");
    await vi.waitFor(() => expect(pulls).toHaveLength(3));
    expect(pulls[2].params.previousResultId).toBe("a");
    native.reply(native.last, pulls[2].id!, { kind: "unchanged", resultId: "b" });
    await settle();
    expect(fake.markers.get(m)).toMatchObject([{ message: "current" }]);
  });

  it("pulls again on refresh, retries when the server asks, and shows a diagnostic sent both ways once", async () => {
    const pulls: Message[] = [];
    setup({ "textDocument/diagnostic": (message) => { pulls.push(message); return undefined; } }, PULL);
    const m = await attached();
    await vi.waitFor(() => expect(pulls).toHaveLength(1));
    native.replyError(native.last, pulls[0].id!, { code: -32802, message: "busy", data: { retriggerRequest: true } });
    await vi.waitFor(() => expect(pulls).toHaveLength(2), { timeout: 3_000 });
    native.reply(native.last, pulls[1].id!, { kind: "full", items: [diagnostic("both")] });
    await vi.waitFor(() => expect(fake.markers.get(m)).toHaveLength(1));
    native.notify(native.last, "textDocument/publishDiagnostics", { uri: "file:///w/a.ts", version: 1, diagnostics: [diagnostic("both"), diagnostic("pushed only")] });
    expect((fake.markers.get(m) as Array<{ message: string }>).map((marker) => marker.message)).toEqual(["both", "pushed only"]);

    native.request(native.last, "refresh", "workspace/diagnostic/refresh", undefined);
    await vi.waitFor(() => expect(pulls).toHaveLength(3));
    await vi.waitFor(() => expect(native.last.received.find((r) => r.id === "refresh")).toMatchObject({ result: null }));
  });

  it("never pulls from servers that only push", async () => {
    setup({ "textDocument/diagnostic": () => ({ kind: "full", items: [] }) });
    await attached();
    await settle();
    expect(native.last.received.some((r) => r.method === "textDocument/diagnostic")).toBe(false);
  });
});

describe("providers", () => {
  it("registers one provider per language and answers only for bound documents", async () => {
    setup({ "textDocument/hover": () => ({ contents: { kind: "markdown", value: "**count**" } }) });
    const a = await attached();
    await attached("/w/b.ts", "let b = 1;\n");
    const hover = provider("Hover");
    const result = await hover.provideHover(a as never, pos(1, 8) as never, token as never) as { contents: Array<{ value: string; isTrusted: boolean }> };
    expect(result.contents[0]).toMatchObject({ value: "**count**", isTrusted: false });
    const unbound = model("/w/z.ts", "x", "glyph-lsp-typescript");
    expect(await hover.provideHover(unbound as never, pos(1, 1) as never, token as never)).toBeUndefined();
  });

  it("asks only for its own trigger characters and drops undeclared commands", async () => {
    setup({
      "textDocument/completion": () => ({ isIncomplete: false, items: [
        { label: "toFixed", kind: 2, command: { title: "x", command: "rm.rf" } },
        { label: "toString", kind: 2, command: { title: "hints", command: "editor.action.triggerParameterHints" } },
        { label: "fix", command: { title: "fix", command: "fake.fix" } },
      ] }),
    });
    const m = await attached();
    const completion = provider("CompletionItem");
    expect(completion.triggerCharacters).toEqual(["."]);
    expect(await completion.provideCompletionItems(m as never, pos(2, 7) as never, { triggerKind: 1, triggerCharacter: ":" } as never, token as never)).toBeUndefined();
    const list = await completion.provideCompletionItems(m as never, pos(2, 7) as never, { triggerKind: 1, triggerCharacter: "." } as never, token as never) as {
      suggestions: Array<{ label: string; command?: { id: string; arguments?: unknown[] } }>;
    };
    expect(list.suggestions.map((s) => [s.label, s.command?.id])).toEqual([
      ["toFixed", undefined],
      ["toString", "editor.action.triggerParameterHints"],
      ["fix", "glyph.lsp.serverCommand"],
    ]);
    const sent = native.last.received.filter((r) => r.method === "textDocument/completion");
    expect(sent).toHaveLength(1);
    expect(sent[0].params.context).toEqual({ triggerKind: 2, triggerCharacter: "." });
  });

  it("re-registers completion when another server adds trigger characters", async () => {
    setup();
    await attached();
    const first = fake.providers.filter((p) => p.kind === "CompletionItem" && p.language === "glyph-lsp-typescript");
    expect(first).toHaveLength(1);
    native.capabilities = { ...CAPABILITIES, completionProvider: { triggerCharacters: ["@", "."] } };
    // A second trusted root with its own server for the same language.
    vi.spyOn(manager, "place").mockImplementation(async (path) => ({ trustedRoot: path.startsWith("/w/sub/") ? "/w/sub" : "/w", editorDir: path.replace(/\/[^/]*$/, ""), canonicalDir: path.replace(/\/[^/]*$/, "") }));
    await attached("/w/sub/b.ts", "b\n");
    expect(provider("CompletionItem").triggerCharacters).toEqual([".", "@"]);
    expect(first[0].disposed).toBe(true);
  });

  it("refuses formatting edits that overlap or arrive after the document changed", async () => {
    let edits: unknown = [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } }, newText: "let" }];
    setup({ "textDocument/formatting": () => edits });
    const m = await attached();
    const formatting = provider("DocumentFormattingEdit");
    expect(await formatting.provideDocumentFormattingEdits(m as never, { tabSize: 2, insertSpaces: true } as never, token as never)).toEqual([
      { range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 6 }, text: "let" },
    ]);
    edits = [
      { range: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } }, newText: "a" },
      { range: { start: { line: 0, character: 3 }, end: { line: 0, character: 8 } }, newText: "b" },
    ];
    expect(await formatting.provideDocumentFormattingEdits(m as never, { tabSize: 2, insertSpaces: true } as never, token as never)).toBeUndefined();
    edits = [];
    const pending = formatting.provideDocumentFormattingEdits(m as never, { tabSize: 2, insertSpaces: true } as never, token as never);
    m.type(new fake.Range(1, 1, 1, 1), "x");
    expect(await pending).toBeUndefined();
  });
});

describe("rename", () => {
  const at = (line: number, from: number, to: number) => ({ start: { line, character: from }, end: { line, character: to } });

  it("returns a same-document rename to Monaco with the version it was computed for", async () => {
    setup({ "textDocument/rename": () => ({ changes: { "file:///w/a.ts": [{ range: at(0, 6, 11), newText: "total" }, { range: at(1, 0, 5), newText: "total" }] } }) });
    const m = await attached();
    const rename = provider("Rename");
    const result = await rename.provideRenameEdits(m as never, pos(1, 8) as never, "total", token as never) as { edits: Array<{ versionId: number; resource: unknown }> };
    expect(result.edits).toHaveLength(2);
    expect(result.edits.every((e) => e.versionId === 1 && e.resource === m.uri)).toBe(true);
    expect(review).not.toHaveBeenCalled();
  });

  it("sends a rename across files to review and changes nothing in place", async () => {
    setup({ "textDocument/rename": () => ({ changes: { "file:///w/a.ts": [{ range: at(0, 6, 11), newText: "total" }], "file:///w/b.ts": [{ range: at(0, 0, 5), newText: "total" }] } }) });
    const m = await attached();
    const result = await provider("Rename").provideRenameEdits(m as never, pos(1, 8) as never, "total", token as never);
    expect(result).toEqual({ edits: [] });
    expect(review).toHaveBeenCalledTimes(1);
    expect(review.mock.calls[0][0]).toMatchObject({ title: "Rename to total", edit: { files: [{ path: "/w/a.ts" }, { path: "/w/b.ts" }] } });
    expect(m.value).toBe("const count = 1;\ncount.toFixed();\n");
  });

  it("reviews a one-document rename, with a note, when the server declares the symbol in another file", async () => {
    let declaration: unknown = [{ uri: "file:///w/types.ts", range: at(3, 9, 14) }];
    const asked: string[] = [];
    const where = (message: Message) => { asked.push(message.method!); return message.method === "textDocument/declaration" ? declaration : null; };
    setup({
      "textDocument/rename": () => ({ changes: { "file:///w/a.ts": [{ range: at(0, 6, 11), newText: "total" }, { range: at(1, 0, 5), newText: "total" }] } }),
      "textDocument/declaration": where,
      "textDocument/definition": where,
    }, { ...CAPABILITIES, declarationProvider: true, definitionProvider: true });
    const m = await attached();
    const rename = provider("Rename");
    expect(await rename.provideRenameEdits(m as never, pos(1, 8) as never, "total", token as never)).toEqual({ edits: [] });
    expect(asked.sort()).toEqual(["textDocument/declaration", "textDocument/definition"]);
    expect(review).toHaveBeenCalledTimes(1);
    expect(review.mock.calls[0][0]).toMatchObject({ title: "Rename to total", edit: { files: [{ path: "/w/a.ts" }] }, note: expect.stringMatching(/^Only a\.ts changes, but the server places the declaration in types\.ts\. .*restart the server/) });
    expect(m.value).toBe("const count = 1;\ncount.toFixed();\n");

    // Declared in the same document, or outside the folder: Monaco applies it.
    for (const elsewhere of [[{ uri: "file:///w/a.ts", range: at(0, 6, 11) }], { uri: "file:///usr/include/stdio.h", range: at(0, 0, 1) }, null]) {
      declaration = elsewhere;
      const result = await rename.provideRenameEdits(m as never, pos(1, 8) as never, "total", token as never) as { edits: unknown[] };
      expect(result.edits).toHaveLength(2);
    }
    expect(review).toHaveBeenCalledTimes(1);
  });

  it("refuses renames that create files or reach outside the workspace", async () => {
    let answer: unknown = { documentChanges: [{ kind: "create", uri: "file:///w/new.ts" }] };
    setup({ "textDocument/rename": () => answer });
    const m = await attached();
    const rename = provider("Rename");
    expect(await rename.provideRenameEdits(m as never, pos(1, 8) as never, "x", token as never)).toMatchObject({ edits: [], rejectReason: expect.stringMatching(/create files/) });
    answer = { changes: { "file:///etc/hosts": [{ range: at(0, 0, 1), newText: "x" }] } };
    expect(await rename.provideRenameEdits(m as never, pos(1, 8) as never, "x", token as never)).toMatchObject({ edits: [], rejectReason: expect.stringMatching(/outside the workspace/) });
    expect(review).not.toHaveBeenCalled();
  });

  it("uses the server's prepareRename answer", async () => {
    let answer: unknown = { range: at(0, 6, 11), placeholder: "count" };
    setup({ "textDocument/prepareRename": () => answer });
    const m = await attached();
    const rename = provider("Rename");
    expect(await rename.resolveRenameLocation(m as never, pos(1, 8) as never, token as never)).toMatchObject({ text: "count", range: { startColumn: 7, endColumn: 12 } });
    answer = null;
    expect(await rename.resolveRenameLocation(m as never, pos(1, 8) as never, token as never)).toMatchObject({ rejectReason: "This symbol cannot be renamed." });
  });
});

describe("server edits", () => {
  const at = (line: number, from: number, to: number) => ({ start: { line, character: from }, end: { line, character: to } });

  it("changes the origin document in place only when the person asked there", async () => {
    setup();
    const m = await attached();
    const other = await attached("/w/b.ts", "let b = 1;\n");
    const client = manager.runningClients()[0];
    const edit = { changes: { "file:///w/a.ts": [{ range: at(0, 0, 5), newText: "let" }] } };
    expect(await bridge.applyServerEdit(client, edit, { title: "Fix", origin: other as never, direct: true })).toEqual({ applied: true });
    expect(review).toHaveBeenCalledTimes(1);
    expect(await bridge.applyServerEdit(client, edit, { title: "Fix", origin: m as never, direct: false })).toEqual({ applied: true });
    expect(review).toHaveBeenCalledTimes(2);
    expect(m.value.startsWith("const")).toBe(true);
    expect(await bridge.applyServerEdit(client, edit, { title: "Fix", origin: m as never, direct: true })).toEqual({ applied: true });
    expect(m.value.startsWith("let count")).toBe(true);
    expect(review).toHaveBeenCalledTimes(2);
  });

  it("refuses an in-place edit computed for another version", async () => {
    setup();
    const m = await attached();
    const client = manager.runningClients()[0];
    const edit = { documentChanges: [{ textDocument: { uri: "file:///w/a.ts", version: 9 }, edits: [{ range: at(0, 0, 5), newText: "let" }] }] };
    expect(await bridge.applyServerEdit(client, edit, { title: "Fix", origin: m as never, direct: true })).toEqual({ applied: false, reason: "a.ts changed after the server computed this edit." });
  });

  it("reviews workspace/applyEdit unless it arrives while running the person's command", async () => {
    setup({
      "workspace/executeCommand": (message, session) => {
        native.request(session, "apply-1", "workspace/applyEdit", { label: "Fix all", edit: { changes: { "file:///w/a.ts": [{ range: at(0, 0, 5), newText: "let" }] } } });
        return message.params.command === "fake.fix" ? null : undefined;
      },
    });
    const m = await attached();
    native.request(native.last, "apply-0", "workspace/applyEdit", { label: "Unasked", edit: { changes: { "file:///w/a.ts": [{ range: at(0, 0, 5), newText: "var" }] } } });
    await vi.waitFor(() => expect(review).toHaveBeenCalledTimes(1));
    expect(review.mock.calls[0][0].title).toBe("Unasked");
    expect(m.value.startsWith("const")).toBe(true);

    const run = fake.commands.get("glyph.lsp.serverCommand")!;
    run(undefined as never, bridge.keyFor(m as never) as never, m.uri.toString() as never, { title: "Fix", command: "fake.fix" } as never);
    await vi.waitFor(() => expect(m.value.startsWith("let count")).toBe(true));
    expect(review).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(native.last.received.find((r) => r.id === "apply-1")?.result).toEqual({ applied: true }));
  });

  it("runs only commands the server declared", async () => {
    setup();
    const m = await attached();
    const run = fake.commands.get("glyph.lsp.serverCommand")!;
    run(undefined as never, bridge.keyFor(m as never) as never, m.uri.toString() as never, { title: "x", command: "shell.exec" } as never);
    await settle();
    expect(native.last.received.some((r) => r.method === "workspace/executeCommand")).toBe(false);
    expect(notify).toHaveBeenCalledWith(expect.stringMatching(/did not offer “shell.exec”/), "error");
  });

  it("resolves a code action before applying it", async () => {
    setup({ "codeAction/resolve": (message) => ({ ...message.params, edit: { changes: { "file:///w/a.ts": [{ range: at(0, 0, 5), newText: "let" }] } } }) });
    const m = await attached();
    const run = fake.commands.get("glyph.lsp.codeAction")!;
    run(undefined as never, bridge.keyFor(m as never) as never, m.uri.toString() as never, { title: "Use let", kind: "quickfix", data: { id: 1 } } as never, false as never);
    await vi.waitFor(() => expect(m.value.startsWith("let count")).toBe(true));
  });
});

describe("navigation", () => {
  it("opens local targets, refuses links from remote tabs and leaves same-document moves to Monaco", async () => {
    setup();
    const m = await attached();
    const opener = fake.openers[0];
    const source = (target: Model | null) => ({ getModel: () => target });
    expect(opener.openCodeEditor(source(m) as never, fake.Uri.file("/w/b.ts") as never, { startLineNumber: 4, startColumn: 2, endLineNumber: 4, endColumn: 5 } as never)).toBe(true);
    expect(opener.openCodeEditor(source(m) as never, fake.Uri.file("/w/a.ts") as never, { lineNumber: 1, column: 1 } as never)).toBe(false);
    const remote = model("/w/remote.ts", "x");
    bridge.attach(remote as never, "/w/remote.ts", true);
    expect(opener.openCodeEditor(source(remote) as never, fake.Uri.file("/w/b.ts") as never, undefined as never)).toBe(false);
    expect(opener.openCodeEditor(source(m) as never, new fake.Uri("glyph-preview", "/w/c.ts") as never, { lineNumber: 9, column: 3 } as never)).toBe(true);
    expect(opener.openCodeEditor(source(m) as never, new fake.Uri("https", "//example.com") as never, undefined as never)).toBe(false);
    expect(fake.linkOpeners[0].open(new fake.Uri("file", "/w/d.ts", "L12,5") as never)).toBe(true);
    expect(opened).toEqual([["/w/b.ts", 4, 2], ["/w/c.ts", 9, 3], ["/w/d.ts", 12, 5]]);
  });

  it("creates read-only previews only for targets inside the root", async () => {
    setup({
      "textDocument/definition": () => [
        { uri: "file:///w/lib/b.ts", range: { start: { line: 2, character: 0 }, end: { line: 2, character: 3 } } },
        { uri: "file:///etc/hosts", range: { start: { line: 0, character: 0 }, end: { line: 0, character: 1 } } },
      ],
    }, { ...CAPABILITIES, definitionProvider: true });
    const m = await attached();
    const links = await provider("Definition").provideDefinition(m as never, pos(1, 8) as never, token as never) as Array<{ uri: { scheme: string; path: string } }>;
    expect(links.map((l) => `${l.uri.scheme}:${l.uri.path}`)).toEqual(["glyph-preview:/w/lib/b.ts", "file:/etc/hosts"]);
    expect(fake.models.get("glyph-preview:///w/lib/b.ts")?.language).toBe("glyph-lsp-typescript");
    expect(fake.models.has("glyph-preview:///etc/hosts")).toBe(false);
  });
});
