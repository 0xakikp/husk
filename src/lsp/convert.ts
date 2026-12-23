// Pure conversions between LSP 3.17 shapes and Monaco 0.55 shapes. No Monaco
// runtime here (tests run in Node); enum values are Monaco's numbers, checked
// against monaco.d.ts by convert.test.ts. Anything that needs a Monaco Uri is
// built by a factory the caller passes in.
//
// Every value from a server is checked before use: a malformed position, a
// huge message or an unknown kind is dropped or clamped, never trusted.

import type * as Monaco from "monaco-editor";
import type * as P from "./protocol";

type IRange = Monaco.IRange;
type IMarkdownString = Monaco.IMarkdownString;

const MAX_LINE = 10_000_000;
const MAX_TEXT = 100_000;
const MAX_MESSAGE = 10_000;
export const MAX_DIAGNOSTICS = 2_000;
export const MAX_COMPLETIONS = 5_000;
export const MAX_SYMBOLS = 10_000;

function int(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? Math.min(value, MAX_LINE) : null;
}

export function isPosition(value: unknown): value is P.Position {
  const p = value as P.Position | null;
  return !!p && typeof p === "object" && int(p.line) !== null && int(p.character) !== null;
}

export function isRange(value: unknown): value is P.Range {
  const r = value as P.Range | null;
  return !!r && typeof r === "object" && isPosition(r.start) && isPosition(r.end);
}

// ---- positions ----

export function toPosition(p: P.Position): Monaco.IPosition {
  return { lineNumber: int(p.line)! + 1, column: int(p.character)! + 1 };
}

export function toRange(r: P.Range): IRange {
  let start = toPosition(r.start), end = toPosition(r.end);
  // An inverted range from a server is normalised rather than rejected.
  if (end.lineNumber < start.lineNumber || (end.lineNumber === start.lineNumber && end.column < start.column)) [start, end] = [end, start];
  return { startLineNumber: start.lineNumber, startColumn: start.column, endLineNumber: end.lineNumber, endColumn: end.column };
}

export function fromPosition(p: Monaco.IPosition): P.Position {
  return { line: Math.max(0, p.lineNumber - 1), character: Math.max(0, p.column - 1) };
}

export function fromRange(r: IRange): P.Range {
  return {
    start: { line: Math.max(0, r.startLineNumber - 1), character: Math.max(0, r.startColumn - 1) },
    end: { line: Math.max(0, r.endLineNumber - 1), character: Math.max(0, r.endColumn - 1) },
  };
}

/** Monaco content changes (already ordered end to start, each against the
    text before the event) as LSP incremental changes, in the same order. */
export function fromContentChanges(changes: ReadonlyArray<{ range: IRange; text: string }>): Array<{ range: P.Range; text: string }> {
  return changes.map((change) => ({ range: fromRange(change.range), text: change.text }));
}

// ---- markdown ----

/** Plain text as markdown that renders literally (Monaco's own escaping). */
export function escapeMarkdown(text: string): string {
  return text
    .replace(/[\\`*_{}[\]()#+\-!~|<>]/g, "\\$&")
    .replace(/\n/g, "\n\n");
}

function fence(language: string, value: string): string {
  const longest = Math.max(2, ...Array.from(value.matchAll(/`+/g), (m) => m[0].length));
  const ticks = "`".repeat(longest + 1);
  return `${ticks}${language.replace(/[^\w+#.-]/g, "")}\n${value}\n${ticks}`;
}

/** Server markup as untrusted markdown: no command links, no raw HTML. */
export function markdown(value: string): IMarkdownString {
  return { value: value.slice(0, MAX_TEXT), isTrusted: false, supportHtml: false, supportThemeIcons: false };
}

export function toMarkdown(content: unknown): IMarkdownString | null {
  if (typeof content === "string") return content ? markdown(content) : null;
  if (!content || typeof content !== "object") return null;
  const c = content as { kind?: unknown; value?: unknown; language?: unknown };
  if (typeof c.value !== "string" || !c.value) return null;
  if (c.kind === "markdown") return markdown(c.value);
  if (c.kind === "plaintext") return markdown(escapeMarkdown(c.value.slice(0, MAX_TEXT)));
  if (typeof c.language === "string") return markdown(fence(c.language, c.value.slice(0, MAX_TEXT)));
  return null;
}

/** Hover contents in any of the three LSP forms. */
export function toHoverContents(contents: unknown): IMarkdownString[] {
  const list = Array.isArray(contents) ? contents.slice(0, 32) : [contents];
  return list.map(toMarkdown).filter((value): value is IMarkdownString => !!value);
}

/** Documentation for completion and signature help: plain text stays a string. */
export function toDocumentation(doc: unknown): string | IMarkdownString | undefined {
  if (typeof doc === "string") return doc.slice(0, MAX_TEXT) || undefined;
  if (doc && typeof doc === "object" && (doc as { kind?: unknown }).kind === "plaintext") {
    const value = (doc as { value?: unknown }).value;
    return typeof value === "string" && value ? value.slice(0, MAX_TEXT) : undefined;
  }
  return toMarkdown(doc) ?? undefined;
}

// ---- diagnostics ----

const SEVERITY: Record<number, Monaco.MarkerSeverity> = {
  1: 8 as Monaco.MarkerSeverity, // Error
  2: 4 as Monaco.MarkerSeverity, // Warning
  3: 2 as Monaco.MarkerSeverity, // Info
  4: 1 as Monaco.MarkerSeverity, // Hint
};

export interface UriFactory {
  /** A Monaco Uri for a server URI, or null when it must not be shown. */
  (uri: string): Monaco.Uri | null;
}

export interface LinkFactory {
  /** A Monaco Uri for an http(s) documentation link, or null. */
  (href: string): Monaco.Uri | null;
}

export function toMarker(d: P.Diagnostic, uris: UriFactory, link: LinkFactory): Monaco.editor.IMarkerData | null {
  if (!d || typeof d !== "object" || !isRange(d.range) || typeof d.message !== "string") return null;
  const range = toRange(d.range);
  const code = typeof d.code === "string" || typeof d.code === "number" ? String(d.code).slice(0, 200) : undefined;
  const href = d.codeDescription && typeof d.codeDescription.href === "string" ? d.codeDescription.href : null;
  const target = code && href && /^https?:\/\//i.test(href) ? link(href) : null;
  const tags = Array.isArray(d.tags) ? d.tags.filter((tag) => tag === 1 || tag === 2) as Monaco.MarkerTag[] : undefined;
  const related = Array.isArray(d.relatedInformation)
    ? d.relatedInformation.slice(0, 20).flatMap((info) => {
      if (!info || typeof info !== "object" || typeof info.message !== "string" || !info.location || !isRange(info.location.range)) return [];
      const resource = typeof info.location.uri === "string" ? uris(info.location.uri) : null;
      if (!resource) return [];
      return [{ resource, message: info.message.slice(0, MAX_MESSAGE), ...toRange(info.location.range) }];
    })
    : undefined;
  return {
    severity: SEVERITY[d.severity ?? 1] ?? SEVERITY[1],
    message: d.message.slice(0, MAX_MESSAGE) || "(no message)",
    source: typeof d.source === "string" ? d.source.slice(0, 100) : undefined,
    code: target && code ? { value: code, target } : code,
    ...range,
    ...(tags?.length ? { tags } : {}),
    ...(related?.length ? { relatedInformation: related } : {}),
  };
}

/** Same place and message: how a Monaco marker is matched back to the
    diagnostic it came from (for code action context). */
export function sameDiagnostic(marker: Monaco.editor.IMarkerData, d: P.Diagnostic): boolean {
  if (!isRange(d.range) || typeof d.message !== "string") return false;
  const range = toRange(d.range);
  return marker.startLineNumber === range.startLineNumber && marker.startColumn === range.startColumn
    && marker.endLineNumber === range.endLineNumber && marker.endColumn === range.endColumn
    && marker.message === (d.message.slice(0, MAX_MESSAGE) || "(no message)");
}

// ---- completion ----

const COMPLETION_KIND: Record<number, number> = {
  1: 18, 2: 0, 3: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 7, 9: 8, 10: 9, 11: 12, 12: 13, 13: 15,
  14: 17, 15: 28, 16: 19, 17: 20, 18: 21, 19: 23, 20: 16, 21: 14, 22: 6, 23: 10, 24: 11, 25: 24,
};

export function toCompletionKind(kind: unknown): Monaco.languages.CompletionItemKind {
  return (typeof kind === "number" ? COMPLETION_KIND[kind] ?? 18 : 18) as Monaco.languages.CompletionItemKind;
}

/** Monaco's trigger kind (0-based) as LSP's (1-based). */
export function toLspCompletionTrigger(kind: number): 1 | 2 | 3 {
  return kind === 1 ? 2 : kind === 2 ? 3 : 1;
}

export interface CompletionDefaults {
  /** Word start to cursor, and word start to word end. */
  range: Monaco.languages.CompletionItemRanges;
  line: number;
}

function singleLine(range: IRange, line: number) {
  return range.startLineNumber === line && range.endLineNumber === line;
}

/** One completion item; null when it is malformed or would edit elsewhere. */
export function toCompletionItem(
  item: P.CompletionItem,
  defaults: CompletionDefaults,
  command: (cmd: unknown) => Monaco.languages.Command | undefined,
): Monaco.languages.CompletionItem | null {
  if (!item || typeof item !== "object" || typeof item.label !== "string" || !item.label) return null;
  let range: IRange | Monaco.languages.CompletionItemRanges = defaults.range;
  let insertText = typeof item.insertText === "string" ? item.insertText : item.label;
  const edit = item.textEdit as (P.TextEdit & Partial<P.InsertReplaceEdit>) | undefined;
  if (edit && typeof edit === "object" && typeof edit.newText === "string") {
    insertText = edit.newText;
    if (isRange(edit.range)) {
      range = toRange(edit.range);
      if (!singleLine(range, defaults.line)) return null;
    } else if (isRange(edit.insert) && isRange(edit.replace)) {
      const insert = toRange(edit.insert), replace = toRange(edit.replace);
      if (!singleLine(insert, defaults.line) || !singleLine(replace, defaults.line)) return null;
      range = { insert, replace };
    } else {
      return null;
    }
  }
  const additional = Array.isArray(item.additionalTextEdits)
    ? item.additionalTextEdits.slice(0, 100).filter((e) => e && typeof e.newText === "string" && isRange(e.range)).map(toTextEdit)
    : undefined;
  const label: string | Monaco.languages.CompletionItemLabel = item.labelDetails && typeof item.labelDetails === "object"
    ? {
      label: item.label,
      detail: typeof item.labelDetails.detail === "string" ? item.labelDetails.detail : undefined,
      description: typeof item.labelDetails.description === "string" ? item.labelDetails.description : undefined,
    }
    : item.label;
  const deprecated = item.deprecated === true || (Array.isArray(item.tags) && item.tags.includes(1));
  return {
    label,
    kind: toCompletionKind(item.kind),
    ...(deprecated ? { tags: [1 as Monaco.languages.CompletionItemTag] } : {}),
    detail: typeof item.detail === "string" ? item.detail.slice(0, 1_000) : undefined,
    documentation: toDocumentation(item.documentation),
    sortText: typeof item.sortText === "string" ? item.sortText : undefined,
    filterText: typeof item.filterText === "string" ? item.filterText : undefined,
    preselect: item.preselect === true || undefined,
    insertText,
    insertTextRules: (item.insertTextFormat === 2 ? 4 : 0) as Monaco.languages.CompletionItemInsertTextRule,
    range,
    commitCharacters: Array.isArray(item.commitCharacters) ? item.commitCharacters.filter((c) => typeof c === "string" && c.length === 1) : undefined,
    additionalTextEdits: additional?.length ? additional : undefined,
    command: command(item.command),
  };
}

// ---- edits and locations ----

export function toTextEdit(edit: P.TextEdit): { range: IRange; text: string } {
  return { range: toRange(edit.range), text: edit.newText };
}

export interface NormalizedLocation {
  uri: string;
  range: P.Range;
  /** For links: the part to select at the target. */
  selection?: P.Range;
  origin?: P.Range;
}

/** Location | Location[] | LocationLink[] | null, normalised and checked. */
export function normalizeLocations(result: unknown, limit = 1_000): NormalizedLocation[] {
  const list = Array.isArray(result) ? result : result ? [result] : [];
  const out: NormalizedLocation[] = [];
  for (const value of list.slice(0, limit)) {
    if (!value || typeof value !== "object") continue;
    const link = value as Partial<P.LocationLink>;
    if (typeof link.targetUri === "string" && isRange(link.targetRange)) {
      out.push({
        uri: link.targetUri,
        range: link.targetRange,
        selection: isRange(link.targetSelectionRange) ? link.targetSelectionRange : undefined,
        origin: isRange(link.originSelectionRange) ? link.originSelectionRange : undefined,
      });
      continue;
    }
    const location = value as Partial<P.Location>;
    if (typeof location.uri === "string" && isRange(location.range)) out.push({ uri: location.uri, range: location.range });
  }
  return out;
}

// ---- symbols ----

export function toSymbolKind(kind: unknown): Monaco.languages.SymbolKind {
  return (typeof kind === "number" && Number.isInteger(kind) && kind >= 1 && kind <= 26 ? kind - 1 : 12) as Monaco.languages.SymbolKind;
}

/** DocumentSymbol[] (nested) or SymbolInformation[] (flat, filtered to `uri`). */
export function toDocumentSymbols(result: unknown, uri: string): Monaco.languages.DocumentSymbol[] {
  if (!Array.isArray(result)) return [];
  let budget = MAX_SYMBOLS;
  const tagsOf = (tags: unknown): Monaco.languages.SymbolTag[] => (Array.isArray(tags) && tags.includes(1) ? [1 as Monaco.languages.SymbolTag] : []);
  const nested = (symbol: P.DocumentSymbol, depth: number): Monaco.languages.DocumentSymbol | null => {
    if (budget <= 0 || depth > 64 || !symbol || typeof symbol.name !== "string" || !isRange(symbol.range)) return null;
    budget -= 1;
    const range = toRange(symbol.range);
    return {
      name: symbol.name.slice(0, 500) || "(anonymous)",
      detail: typeof symbol.detail === "string" ? symbol.detail.slice(0, 500) : "",
      kind: toSymbolKind(symbol.kind),
      tags: tagsOf(symbol.tags),
      range,
      selectionRange: isRange(symbol.selectionRange) ? toRange(symbol.selectionRange) : range,
      children: Array.isArray(symbol.children)
        ? symbol.children.map((child) => nested(child, depth + 1)).filter((c): c is Monaco.languages.DocumentSymbol => !!c)
        : undefined,
    };
  };
  const out: Monaco.languages.DocumentSymbol[] = [];
  for (const value of result) {
    if (!value || typeof value !== "object") continue;
    const info = value as Partial<P.SymbolInformation>;
    if (info.location && typeof info.location === "object") {
      if (info.location.uri !== uri || !isRange(info.location.range) || typeof info.name !== "string" || budget <= 0) continue;
      budget -= 1;
      const range = toRange(info.location.range);
      out.push({
        name: info.name.slice(0, 500), detail: "", kind: toSymbolKind(info.kind), tags: tagsOf(info.tags),
        containerName: typeof info.containerName === "string" ? info.containerName : undefined, range, selectionRange: range,
      });
      continue;
    }
    const symbol = nested(value as P.DocumentSymbol, 0);
    if (symbol) out.push(symbol);
  }
  return out;
}

export function toHighlightKind(kind: unknown): Monaco.languages.DocumentHighlightKind {
  return (kind === 2 ? 1 : kind === 3 ? 2 : 0) as Monaco.languages.DocumentHighlightKind;
}

// ---- signature help ----

export function toSignatureHelp(result: unknown): Monaco.languages.SignatureHelp | null {
  const help = result as P.SignatureHelp | null;
  if (!help || typeof help !== "object" || !Array.isArray(help.signatures) || !help.signatures.length) return null;
  const signatures = help.signatures.slice(0, 50).flatMap((signature) => {
    if (!signature || typeof signature.label !== "string") return [];
    const parameters = (Array.isArray(signature.parameters) ? signature.parameters : []).slice(0, 100).flatMap((parameter) => {
      const label = parameter?.label;
      const ok = typeof label === "string"
        || (Array.isArray(label) && label.length === 2 && label.every((n) => Number.isInteger(n) && n >= 0) && label[0] <= label[1] && label[1] <= signature.label.length);
      return ok ? [{ label: label as string | [number, number], documentation: toDocumentation(parameter.documentation) }] : [];
    });
    return [{
      label: signature.label.slice(0, MAX_TEXT),
      documentation: toDocumentation(signature.documentation),
      parameters,
      activeParameter: int(signature.activeParameter) ?? undefined,
    }];
  });
  if (!signatures.length) return null;
  const activeSignature = Math.min(int(help.activeSignature) ?? 0, signatures.length - 1);
  return { signatures, activeSignature, activeParameter: int(help.activeParameter) ?? 0 };
}

/** Monaco's active signature help, back in LSP form, for retriggers. */
export function fromSignatureHelp(help: Monaco.languages.SignatureHelp | undefined): P.SignatureHelp | undefined {
  if (!help) return undefined;
  const doc = (value: string | IMarkdownString | undefined) => (typeof value === "string" ? value : value ? { kind: "markdown" as const, value: value.value } : undefined);
  return {
    activeSignature: help.activeSignature,
    activeParameter: help.activeParameter,
    signatures: help.signatures.map((signature) => ({
      label: signature.label,
      documentation: doc(signature.documentation),
      parameters: signature.parameters.map((parameter) => ({ label: parameter.label, documentation: doc(parameter.documentation) })),
      activeParameter: signature.activeParameter,
    })),
  };
}

// ---- folding ----

export function toFoldingRanges(result: unknown): Array<{ start: number; end: number; kind?: string }> {
  if (!Array.isArray(result)) return [];
  return result.slice(0, 5_000).flatMap((range: P.FoldingRange) => {
    const start = int(range?.startLine), end = int(range?.endLine);
    if (start === null || end === null || end <= start) return [];
    return [{ start: start + 1, end: end + 1, kind: typeof range.kind === "string" ? range.kind : undefined }];
  });
}
