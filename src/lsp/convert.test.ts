import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import type * as Monaco from "monaco-editor";
import * as C from "./convert";

const range = (sl: number, sc: number, el: number, ec: number) => ({ start: { line: sl, character: sc }, end: { line: el, character: ec } });
const fakeUri = (value: string) => ({ toString: () => value, value }) as unknown as Monaco.Uri;

/** Enum members as declared by the installed Monaco, so a Monaco upgrade
    that renumbers them fails here instead of mislabelling every item. */
function monacoEnum(name: string): Record<string, number> {
  const require = createRequire(import.meta.url);
  const text = readFileSync(require.resolve("monaco-editor/esm/vs/editor/editor.api.d.ts"), "utf8");
  const body = new RegExp(`enum ${name} \\{([^}]*)\\}`).exec(text)?.[1];
  if (!body) throw new Error(`enum ${name} not found`);
  return Object.fromEntries([...body.matchAll(/(\w+)\s*=\s*(\d+)/g)].map((m) => [m[1], Number(m[2])]));
}

describe("Monaco enum tables", () => {
  it("maps every LSP completion kind to Monaco's member of the same name", () => {
    const monaco = monacoEnum("CompletionItemKind");
    const lsp = ["Text", "Method", "Function", "Constructor", "Field", "Variable", "Class", "Interface", "Module", "Property", "Unit", "Value", "Enum",
      "Keyword", "Snippet", "Color", "File", "Reference", "Folder", "EnumMember", "Constant", "Struct", "Event", "Operator", "TypeParameter"];
    lsp.forEach((name, index) => expect(C.toCompletionKind(index + 1), name).toBe(monaco[name]));
    expect(C.toCompletionKind(999)).toBe(monaco.Text);
  });

  it("maps symbol kinds, highlight kinds, severities, tags and trigger kinds", () => {
    const symbols = monacoEnum("SymbolKind");
    const lspSymbols = ["File", "Module", "Namespace", "Package", "Class", "Method", "Property", "Field", "Constructor", "Enum", "Interface", "Function",
      "Variable", "Constant", "String", "Number", "Boolean", "Array", "Object", "Key", "Null", "EnumMember", "Struct", "Event", "Operator", "TypeParameter"];
    lspSymbols.forEach((name, index) => expect(C.toSymbolKind(index + 1), name).toBe(symbols[name]));
    const highlight = monacoEnum("DocumentHighlightKind");
    expect([C.toHighlightKind(1), C.toHighlightKind(2), C.toHighlightKind(3), C.toHighlightKind(undefined)]).toEqual([highlight.Text, highlight.Read, highlight.Write, highlight.Text]);
    const severity = monacoEnum("MarkerSeverity");
    const marker = (s: 1 | 2 | 3 | 4) => C.toMarker({ range: range(0, 0, 0, 1), message: "m", severity: s }, () => null, () => null)!.severity;
    expect([marker(1), marker(2), marker(3), marker(4)]).toEqual([severity.Error, severity.Warning, severity.Info, severity.Hint]);
    expect(monacoEnum("MarkerTag")).toEqual({ Unnecessary: 1, Deprecated: 2 });
    const trigger = monacoEnum("CompletionTriggerKind");
    expect([C.toLspCompletionTrigger(trigger.Invoke), C.toLspCompletionTrigger(trigger.TriggerCharacter), C.toLspCompletionTrigger(trigger.TriggerForIncompleteCompletions)]).toEqual([1, 2, 3]);
    expect(monacoEnum("SignatureHelpTriggerKind")).toEqual({ Invoke: 1, TriggerCharacter: 2, ContentChange: 3 });
    expect(monacoEnum("CodeActionTriggerType")).toEqual({ Invoke: 1, Auto: 2 });
    expect(monacoEnum("CompletionItemInsertTextRule").InsertAsSnippet).toBe(4);
    expect(monacoEnum("CompletionItemTag").Deprecated).toBe(1);
  });
});

describe("positions", () => {
  it("converts both ways (0-based ⇄ 1-based) and normalises inverted ranges", () => {
    expect(C.toRange(range(1, 2, 3, 4))).toEqual({ startLineNumber: 2, startColumn: 3, endLineNumber: 4, endColumn: 5 });
    expect(C.toRange(range(3, 4, 1, 2))).toEqual({ startLineNumber: 2, startColumn: 3, endLineNumber: 4, endColumn: 5 });
    expect(C.fromRange({ startLineNumber: 2, startColumn: 3, endLineNumber: 4, endColumn: 5 })).toEqual(range(1, 2, 3, 4));
    expect(C.isRange(range(0, 0.5, 0, 1))).toBe(false);
    expect(C.isRange({ start: { line: -1, character: 0 }, end: { line: 0, character: 0 } })).toBe(false);
  });

  it("keeps Monaco's end-to-start change order for incremental sync", () => {
    const changes = [
      { range: { startLineNumber: 3, startColumn: 1, endLineNumber: 3, endColumn: 2 }, text: "b" },
      { range: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 1 }, text: "a" },
    ];
    expect(C.fromContentChanges(changes)).toEqual([{ range: range(2, 0, 2, 1), text: "b" }, { range: range(0, 0, 0, 0), text: "a" }]);
  });
});

describe("markdown", () => {
  it("marks server markdown untrusted, without HTML or command links", () => {
    expect(C.toMarkdown({ kind: "markdown", value: "**x** <b>y</b>" })).toEqual({ value: "**x** <b>y</b>", isTrusted: false, supportHtml: false, supportThemeIcons: false });
  });

  it("renders plain text literally and fences code safely", () => {
    expect(C.toMarkdown({ kind: "plaintext", value: "a*b*_c_ [x](y)" })!.value).toBe("a\\*b\\*\\_c\\_ \\[x\\]\\(y\\)");
    expect(C.toMarkdown({ language: "ts", value: "const a = `x` + ```y```;" })!.value).toBe("````ts\nconst a = `x` + ```y```;\n````");
    expect(C.toHoverContents(["one", { language: "rust", value: "fn x()" }, null, 3])).toHaveLength(2);
  });

  it("keeps plain documentation a plain string", () => {
    expect(C.toDocumentation({ kind: "plaintext", value: "plain" })).toBe("plain");
    expect(C.toDocumentation("plain")).toBe("plain");
    expect(C.toDocumentation({ kind: "markdown", value: "*m*" })).toMatchObject({ value: "*m*", isTrusted: false });
  });
});

describe("diagnostics", () => {
  it("keeps only http(s) documentation links and resolvable related locations", () => {
    const marker = C.toMarker({
      range: range(0, 0, 0, 3), message: "bad", code: "E1", codeDescription: { href: "https://example.com/E1" }, tags: [1, 2, 9 as 1], source: "tsc",
      relatedInformation: [
        { location: { uri: "file:///w/a.ts", range: range(1, 0, 1, 1) }, message: "here" },
        { location: { uri: "untitled:x", range: range(1, 0, 1, 1) }, message: "dropped" },
      ],
    }, (uri) => (uri.startsWith("file:") ? fakeUri(uri) : null), (href) => fakeUri(href))!;
    expect(marker).toMatchObject({ message: "bad", source: "tsc", tags: [1, 2], startLineNumber: 1, endColumn: 4 });
    expect((marker.code as { value: string }).value).toBe("E1");
    expect(marker.relatedInformation).toHaveLength(1);
    const unsafe = C.toMarker({ range: range(0, 0, 0, 1), message: "m", code: 5, codeDescription: { href: "command:evil" } }, () => null, () => fakeUri("x"))!;
    expect(unsafe.code).toBe("5");
  });

  it("drops malformed diagnostics and matches markers back to their source", () => {
    expect(C.toMarker({ range: range(0, 0, 0, 1) } as never, () => null, () => null)).toBeNull();
    const d = { range: range(2, 1, 2, 4), message: "unused" };
    const marker = C.toMarker(d, () => null, () => null)!;
    expect(C.sameDiagnostic(marker, d)).toBe(true);
    expect(C.sameDiagnostic(marker, { ...d, message: "other" })).toBe(false);
  });
});

describe("completion", () => {
  const defaults: C.CompletionDefaults = {
    range: { insert: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 3 }, replace: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 5 } },
    line: 1,
  };
  const noCommand = () => undefined;

  it("uses the item's own edit, snippet format and tags", () => {
    const item = C.toCompletionItem({
      label: "log", kind: 2, insertTextFormat: 2, textEdit: { range: range(0, 0, 0, 2), newText: "log(${1})" }, tags: [1],
      labelDetails: { detail: "(msg)", description: "console" }, documentation: { kind: "markdown", value: "Logs." },
    }, defaults, noCommand)!;
    expect(item).toMatchObject({ insertText: "log(${1})", insertTextRules: 4, tags: [1], range: { startLineNumber: 1, startColumn: 1, endColumn: 3 } });
    expect(item.label).toEqual({ label: "log", detail: "(msg)", description: "console" });
  });

  it("supports insert/replace edits and falls back to the word range", () => {
    const item = C.toCompletionItem({ label: "x", textEdit: { newText: "x", insert: range(0, 0, 0, 1), replace: range(0, 0, 0, 3) } }, defaults, noCommand)!;
    expect(item.range).toEqual({ insert: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 2 }, replace: { startLineNumber: 1, startColumn: 1, endLineNumber: 1, endColumn: 4 } });
    expect(C.toCompletionItem({ label: "y" }, defaults, noCommand)).toMatchObject({ insertText: "y", range: defaults.range, insertTextRules: 0 });
  });

  it("refuses items that would edit another line or are malformed", () => {
    expect(C.toCompletionItem({ label: "x", textEdit: { range: range(0, 0, 1, 0), newText: "x" } }, defaults, noCommand)).toBeNull();
    expect(C.toCompletionItem({ label: "" }, defaults, noCommand)).toBeNull();
    expect(C.toCompletionItem({ label: "x", textEdit: { newText: "x" } as never }, defaults, noCommand)).toBeNull();
  });

  it("passes commands through the given filter only", () => {
    const item = C.toCompletionItem({ label: "x", command: { title: "t", command: "server.do" } }, defaults, (cmd) => ((cmd as { command: string }).command === "server.do" ? { id: "ok", title: "t" } : undefined))!;
    expect(item.command).toEqual({ id: "ok", title: "t" });
  });
});

describe("locations, symbols, signatures and folding", () => {
  it("normalises Location, Location[] and LocationLink[]", () => {
    expect(C.normalizeLocations({ uri: "file:///a", range: range(0, 0, 0, 1) })).toEqual([{ uri: "file:///a", range: range(0, 0, 0, 1) }]);
    expect(C.normalizeLocations([{ targetUri: "file:///b", targetRange: range(1, 0, 3, 0), targetSelectionRange: range(1, 4, 1, 8) }, { bogus: true }, null]))
      .toEqual([{ uri: "file:///b", range: range(1, 0, 3, 0), selection: range(1, 4, 1, 8), origin: undefined }]);
    expect(C.normalizeLocations(null)).toEqual([]);
  });

  it("converts nested symbols and filters flat ones to the document", () => {
    const nested = C.toDocumentSymbols([{ name: "A", kind: 5, range: range(0, 0, 9, 0), selectionRange: range(0, 6, 0, 7), children: [{ name: "m", kind: 6, range: range(1, 0, 2, 0), selectionRange: range(1, 2, 1, 3) }] }], "file:///a");
    expect(nested[0]).toMatchObject({ name: "A", kind: 4, detail: "", tags: [], children: [{ name: "m", kind: 5 }] });
    const flat = C.toDocumentSymbols([
      { name: "f", kind: 12, location: { uri: "file:///a", range: range(0, 0, 1, 0) }, containerName: "mod" },
      { name: "g", kind: 12, location: { uri: "file:///other", range: range(0, 0, 1, 0) } },
    ], "file:///a");
    expect(flat.map((s) => s.name)).toEqual(["f"]);
  });

  it("validates parameter label offsets and the active signature", () => {
    const help = C.toSignatureHelp({ signatures: [{ label: "f(a, b)", parameters: [{ label: [2, 3] }, { label: [5, 99] }, { label: "b" }] }], activeSignature: 7 })!;
    expect(help.signatures[0].parameters.map((p) => p.label)).toEqual([[2, 3], "b"]);
    expect(help.activeSignature).toBe(0);
    expect(C.toSignatureHelp({ signatures: [] })).toBeNull();
  });

  it("drops empty and inverted folding ranges", () => {
    expect(C.toFoldingRanges([{ startLine: 0, endLine: 3, kind: "imports" }, { startLine: 4, endLine: 4 }, { startLine: 9, endLine: 2 }])).toEqual([{ start: 1, end: 4, kind: "imports" }]);
  });
});
