// The subset of LSP 3.17 types Glyph uses. Hand-written to avoid a runtime
// dependency; field names match the specification.

export interface Position { line: number; character: number }
export interface Range { start: Position; end: Position }
export interface Location { uri: string; range: Range }
export interface LocationLink { originSelectionRange?: Range; targetUri: string; targetRange: Range; targetSelectionRange: Range }
export interface TextEdit { range: Range; newText: string }
export interface InsertReplaceEdit { newText: string; insert: Range; replace: Range }
export type MarkupContent = { kind: "markdown" | "plaintext"; value: string };
export type MarkedString = string | { language: string; value: string };

export interface Diagnostic {
  range: Range;
  severity?: 1 | 2 | 3 | 4;
  code?: string | number;
  codeDescription?: { href: string };
  source?: string;
  message: string;
  tags?: Array<1 | 2>;
  relatedInformation?: Array<{ location: Location; message: string }>;
  data?: unknown;
}
export interface PublishDiagnosticsParams { uri: string; version?: number; diagnostics: Diagnostic[] }

export interface TextDocumentEdit { textDocument: { uri: string; version: number | null }; edits: Array<TextEdit | (TextEdit & { annotationId: string })> }
export interface WorkspaceEdit {
  changes?: Record<string, TextEdit[]>;
  documentChanges?: Array<TextDocumentEdit | { kind: "create" | "rename" | "delete" }>;
}
export interface ApplyWorkspaceEditParams { label?: string; edit: WorkspaceEdit }
export interface ApplyWorkspaceEditResult { applied: boolean; failureReason?: string }

export interface CompletionItem {
  label: string;
  labelDetails?: { detail?: string; description?: string };
  kind?: number;
  tags?: number[];
  detail?: string;
  documentation?: string | MarkupContent;
  deprecated?: boolean;
  preselect?: boolean;
  sortText?: string;
  filterText?: string;
  insertText?: string;
  insertTextFormat?: 1 | 2;
  textEdit?: TextEdit | InsertReplaceEdit;
  additionalTextEdits?: TextEdit[];
  commitCharacters?: string[];
  command?: unknown;
  data?: unknown;
}
export interface CompletionList { isIncomplete: boolean; items: CompletionItem[] }

export interface Hover { contents: MarkupContent | MarkedString | MarkedString[]; range?: Range }
export interface ParameterInformation { label: string | [number, number]; documentation?: string | MarkupContent }
export interface SignatureInformation { label: string; documentation?: string | MarkupContent; parameters?: ParameterInformation[]; activeParameter?: number }
export interface SignatureHelp { signatures: SignatureInformation[]; activeSignature?: number; activeParameter?: number }

export interface DocumentSymbol { name: string; detail?: string; kind: number; tags?: number[]; range: Range; selectionRange: Range; children?: DocumentSymbol[] }
export interface SymbolInformation { name: string; kind: number; location: Location; containerName?: string; tags?: number[] }
export interface WorkspaceSymbol { name: string; kind: number; location: Location | { uri: string }; containerName?: string }

export interface CodeAction {
  title: string;
  kind?: string;
  diagnostics?: Diagnostic[];
  isPreferred?: boolean;
  disabled?: { reason: string };
  edit?: WorkspaceEdit;
  command?: { title: string; command: string; arguments?: unknown[] };
  data?: unknown;
}
export interface Command { title: string; command: string; arguments?: unknown[] }

export interface FoldingRange { startLine: number; startCharacter?: number; endLine: number; endCharacter?: number; kind?: string }
export interface InlayHint { position: Position; label: string | Array<{ value: string; tooltip?: string | MarkupContent }>; kind?: 1 | 2; tooltip?: string | MarkupContent; paddingLeft?: boolean; paddingRight?: boolean }
export interface SemanticTokens { resultId?: string; data: number[] }
export interface CallHierarchyItem { name: string; kind: number; detail?: string; uri: string; range: Range; selectionRange: Range; data?: unknown }
export interface CallHierarchyIncomingCall { from: CallHierarchyItem; fromRanges: Range[] }
export interface CallHierarchyOutgoingCall { to: CallHierarchyItem; fromRanges: Range[] }
export interface PrepareRenameResult { range: Range; placeholder: string }

type Provider = boolean | Record<string, unknown> | undefined;
export interface ServerCapabilities {
  positionEncoding?: string;
  textDocumentSync?: number | { openClose?: boolean; change?: number; save?: boolean | { includeText?: boolean } };
  completionProvider?: { triggerCharacters?: string[]; resolveProvider?: boolean };
  hoverProvider?: Provider;
  signatureHelpProvider?: { triggerCharacters?: string[]; retriggerCharacters?: string[] };
  declarationProvider?: Provider;
  definitionProvider?: Provider;
  typeDefinitionProvider?: Provider;
  implementationProvider?: Provider;
  referencesProvider?: Provider;
  documentHighlightProvider?: Provider;
  documentSymbolProvider?: Provider;
  workspaceSymbolProvider?: Provider;
  codeActionProvider?: boolean | { codeActionKinds?: string[]; resolveProvider?: boolean };
  documentFormattingProvider?: Provider;
  documentRangeFormattingProvider?: Provider;
  renameProvider?: boolean | { prepareProvider?: boolean };
  foldingRangeProvider?: Provider;
  selectionRangeProvider?: Provider;
  callHierarchyProvider?: Provider;
  inlayHintProvider?: boolean | { resolveProvider?: boolean };
  semanticTokensProvider?: { legend: { tokenTypes: string[]; tokenModifiers: string[] }; full?: boolean | { delta?: boolean }; range?: boolean };
  diagnosticProvider?: { identifier?: string; interFileDependencies?: boolean; workspaceDiagnostics?: boolean };
  executeCommandProvider?: { commands: string[] };
}
export interface InitializeResult { capabilities: ServerCapabilities; serverInfo?: { name: string; version?: string } }

/** True when a provider capability is declared (true or an options object). */
export function supports(value: unknown): boolean {
  return value === true || (!!value && typeof value === "object");
}
