// Monaco ⇄ language server bridge (Phase 10A §17).
//
// Models are attached one at a time by the editor, never discovered: only a
// local file tab, inside a trusted folder, with an enabled and installed
// server, is ever sent to a server. Remote tabs, notes, diff views and
// previews never are.
//
// Providers are registered once per Monaco language id and answer only for
// models bound to a running server, so unbound models keep Monaco's own
// support. Models of languages Monaco serves from a worker move to an alias
// language while bound (see aliases.ts), so the two never both answer.
//
// Edits from a server change one open document in place only when the person
// asked for them there (rename, a code action, formatting). Anything wider is
// shown for review first and written natively, all or nothing.

import { monaco } from "../editor/monacoEnv";
import { languageFor } from "../editor/languages";
import { openLocalFileAt } from "../editor/navigation";
import { aliasFor, ensureAlias, originalOf } from "./aliases";
import { uriToPath, type LanguageClient } from "./client";
import * as C from "./convert";
import { resolveTextEdits, validTextEdit, validateWorkspaceEdit, type ValidatedEdit } from "./edits";
import { isWithin, type LanguageServerManager } from "./manager";
import { languageIdFor } from "./registry";
import { CONTENT_MODIFIED, REQUEST_CANCELLED, RpcError, SERVER_CANCELLED } from "./rpc";
import { supports } from "./protocol";
import type * as P from "./protocol";

type Model = monaco.editor.ITextModel;

export const MARKER_OWNER = "lsp";
export const PREVIEW_SCHEME = "glyph-preview";
const CODE_ACTION_COMMAND = "glyph.lsp.codeAction";
const SERVER_COMMAND = "glyph.lsp.serverCommand";
const MAX_PREVIEWS = 50;
const PREVIEW_IDLE_MS = 60_000;
const MAX_CACHED_DIAGNOSTIC_FILES = 2_000;
const EDITOR_COMMANDS = new Set(["editor.action.triggerParameterHints", "editor.action.triggerSuggest"]);

interface Binding {
  model: Model;
  /** The editor's path (the model's fsPath). */
  path: string;
  key: string;
  client: LanguageClient;
  /** The URI the server knows the document by (canonical path). */
  uri: string;
  languageId: string;
  /** Monaco language before binding, and the alias in use (if any). */
  original: string;
  alias: string | null;
  subscriptions: monaco.IDisposable[];
  /** Published by the server (push), and answered to textDocument/diagnostic (pull). */
  pushed: P.Diagnostic[];
  pulled: P.Diagnostic[];
  pull: { timer: ReturnType<typeof setTimeout> | null; abort: AbortController | null; resultId?: string };
}

/** Delays before pulling diagnostics again: after typing in the document,
    and for other open documents of a server whose results depend on each other. */
const PULL_AFTER_EDIT_MS = 250;
const PULL_RELATED_MS = 1_000;

/** A validated server edit waiting for review. */
export interface EditReview {
  title: string;
  key: string;
  client: LanguageClient;
  edit: ValidatedEdit;
  /** manager.editGeneration when the edit arrived. */
  generation: number;
  /** Why Glyph doubts the edit is complete, shown above the diff. */
  note?: string;
}

export interface EditOutcome { applied: boolean; reason?: string }

export interface BridgeDeps {
  manager: LanguageServerManager;
  /** Show a multi-file edit for review; resolves once applied or dismissed. */
  review(request: EditReview): Promise<EditOutcome>;
  /** Text of a workspace file for a read-only peek preview. */
  readPreview(path: string, root: string): Promise<string>;
  notify(message: string, variant?: "info" | "error"): void;
  log?(message: string): void;
}

function quiet(error: unknown): boolean {
  if (error instanceof RpcError) return (error.code === REQUEST_CANCELLED && !/timed out/.test(error.message)) || error.code === CONTENT_MODIFIED;
  return false;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class MonacoLanguageBridge {
  private bindings = new Map<Model, Binding>();
  private pending = new Set<Model>();
  private shown = new Set<Model>();
  private remote = new WeakMap<Model, boolean>();
  private reattach = new Map<string, Set<Model>>();
  private providers = new Set<string>();
  private completion = new Map<string, { chars: Set<string>; disposable: monaco.IDisposable | null }>();
  private signature = new Map<string, { chars: Set<string>; retrigger: Set<string>; disposable: monaco.IDisposable | null }>();
  private completionItems = new WeakMap<object, { item: P.CompletionItem; client: LanguageClient }>();
  private diagnosticsCache = new Map<string, { version?: number; diagnostics: P.Diagnostic[] }>();
  private previews = new Map<string, number>();
  private readOnlyEditors = new WeakSet<monaco.editor.ICodeEditor>();
  private applyWindow: { key: string; model: Model | null; until: number } | null = null;
  private listeners = new Set<() => void>();
  private disposables: monaco.IDisposable[] = [];
  private sweepTimer: ReturnType<typeof setInterval> | null = null;

  constructor(private deps: BridgeDeps) {
    this.disposables.push(
      monaco.editor.registerEditorOpener({ openCodeEditor: (source, resource, selection) => this.openEditor(source, resource, selection) }),
      monaco.editor.registerLinkOpener({ open: (resource) => this.openLink(resource) }),
      monaco.editor.registerCommand(CODE_ACTION_COMMAND, (_accessor, key: string, modelUri: string, action: P.CodeAction, bare: boolean) => {
        void this.runCodeAction(key, modelUri, action, bare);
      }),
      monaco.editor.registerCommand(SERVER_COMMAND, (_accessor, key: string, modelUri: string, command: P.Command) => {
        const client = this.deps.manager.clientByKey(key);
        if (client) void this.executeServerCommand(client, command, monaco.editor.getModel(monaco.Uri.parse(modelUri)));
      }),
      monaco.editor.onDidCreateEditor((editor) => this.watchEditor(editor)),
    );
    for (const editor of monaco.editor.getEditors()) this.watchEditor(editor);
    this.sweepTimer = setInterval(() => this.sweepPreviews(), PREVIEW_IDLE_MS);
  }

  dispose() {
    for (const model of [...this.bindings.keys()]) this.detach(model);
    for (const disposable of this.disposables) disposable.dispose();
    for (const state of this.completion.values()) state.disposable?.dispose();
    for (const state of this.signature.values()) state.disposable?.dispose();
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private emit() { for (const listener of this.listeners) { try { listener(); } catch { /* listener bug */ } } }
  private log(line: string) { this.deps.log?.(line); }

  /** The server key serving a model, if bound. */
  keyFor(model: Model | null | undefined): string | null { return model ? this.bindings.get(model)?.key ?? null : null; }
  /** True for a model the editor showed as a remote tab. */
  isRemote(model: Model): boolean { return this.remote.get(model) === true; }
  isPending(model: Model): boolean { return this.pending.has(model); }
  boundModels(): Model[] { return [...this.bindings.keys()]; }

  // ---- attach / detach ----

  /** The editor shows a model. Local file models in trusted folders are
      attached; everything else is only remembered (for navigation rules). */
  attach(model: Model, path: string, remote: boolean) {
    this.remote.set(model, remote);
    if (remote || model.uri.scheme !== "file" || model.isDisposed()) return;
    if (!this.shown.has(model)) {
      this.shown.add(model);
      const sub = model.onWillDispose(() => { this.shown.delete(model); sub.dispose(); });
    }
    if (this.bindings.has(model) || this.pending.has(model)) return;
    this.pending.add(model);
    void this.deps.manager.clientFor(path, false)
      .then((client) => (client ? this.bind(model, path, client) : undefined))
      .catch((error) => this.log(`attach ${path}: ${message(error)}`))
      .finally(() => { this.pending.delete(model); this.emit(); });
  }

  /** Try every shown local model again (trust or Settings changed). */
  retryAll() {
    for (const model of this.shown) {
      if (!model.isDisposed() && !this.bindings.has(model)) this.attach(model, model.uri.fsPath, this.remote.get(model) ?? false);
    }
  }

  private async bind(model: Model, path: string, client: LanguageClient) {
    const manager = this.deps.manager;
    const key = manager.keyFor(client);
    const serverPath = manager.toServerPath(key, path);
    if (!isWithin(serverPath, client.root)) return;
    const uri = manager.serverUri(key, path);
    const original = originalOf(model.getLanguageId());
    const alias = aliasFor(original) ? await ensureAlias(original) : null;
    if (model.isDisposed() || this.bindings.has(model) || client.status !== "running" || monaco.editor.getModel(model.uri) !== model) return;
    if (aliasFor(original) && !alias) return; // the worker would duplicate every answer
    // Two editor paths for one file (a symlinked folder) would both claim the
    // server's single copy and corrupt it; only the first is served. Checked
    // after the await so two binds racing for one file cannot both pass.
    for (const other of this.bindings.values()) if (other.key === key && other.uri === uri) return;
    if (alias) monaco.editor.setModelLanguage(model, alias);
    const language = alias ?? original;
    const binding: Binding = {
      model, path, key, client, uri, languageId: languageIdFor(path, original), original, alias, subscriptions: [],
      pushed: [], pulled: [], pull: { timer: null, abort: null },
    };
    this.bindings.set(model, binding);
    this.ensureProviders(language);
    this.updateTriggers(language, client);
    client.didOpen(uri, binding.languageId, model.getValue());
    binding.subscriptions.push(
      model.onDidChangeContent((event) => {
        if (this.bindings.get(model) !== binding) return;
        const changes = event.isFlush || event.isEolChange ? null : C.fromContentChanges(event.changes);
        binding.client.didChange(binding.uri, changes, () => model.getValue());
        this.schedulePull(binding, PULL_AFTER_EDIT_MS);
        if (this.pullOptions(binding.client)?.interFileDependencies) this.pullOthers(binding, PULL_RELATED_MS);
      }),
      model.onWillDispose(() => this.detach(model)),
    );
    manager.retain(key);
    // Versioned results describe an earlier open copy of this document; only
    // results for the file on disk (no version) still apply.
    const cached = this.diagnosticsCache.get(`${key}\0${path}`);
    if (cached && cached.version === undefined) this.applyDiagnostics(binding, cached.diagnostics);
    this.schedulePull(binding, 0);
    this.emit();
  }

  detach(model: Model, remember = false) {
    const binding = this.bindings.get(model);
    if (!binding) return;
    this.bindings.delete(model);
    this.cancelPull(binding);
    for (const subscription of binding.subscriptions) subscription.dispose();
    binding.client.didClose(binding.uri);
    if (!model.isDisposed()) {
      monaco.editor.setModelMarkers(model, MARKER_OWNER, []);
      if (binding.alias && model.getLanguageId() === binding.alias) monaco.editor.setModelLanguage(model, binding.original);
      if (remember) {
        const models = this.reattach.get(binding.key) ?? new Set<Model>();
        models.add(model);
        this.reattach.set(binding.key, models);
      }
    }
    this.deps.manager.release(binding.key);
    this.emit();
  }

  /** A saved document: tell its server. */
  saved(model: Model) {
    const binding = this.bindings.get(model);
    if (!binding || model.isDisposed()) return;
    binding.client.didSave(binding.uri, model.getValue());
    this.schedulePull(binding, 0);
    if (this.pullOptions(binding.client)?.interFileDependencies) this.pullOthers(binding, 0);
  }

  /** Manager hook: workspace/diagnostic/refresh. Pull every open document again. */
  onRefresh(client: LanguageClient) {
    for (const binding of this.bindings.values()) if (binding.client === client) this.schedulePull(binding, 0);
  }

  /** Manager hook: a client is running (first start or a restart). */
  onReady(client: LanguageClient) {
    const key = this.deps.manager.keyFor(client);
    const models = this.reattach.get(key);
    this.reattach.delete(key);
    for (const model of models ?? []) {
      if (!model.isDisposed() && !this.bindings.has(model) && monaco.editor.getModel(model.uri) === model) {
        void this.bind(model, model.uri.fsPath, client).catch((error) => this.log(`rebind: ${message(error)}`));
      }
    }
    this.emit();
  }

  /** Manager hook: a client ended (stopped, crashed, trust withdrawn). */
  onEnded(client: LanguageClient) {
    const key = this.deps.manager.keyFor(client);
    for (const binding of [...this.bindings.values()]) if (binding.client === client) this.detach(binding.model, true);
    for (const cacheKey of [...this.diagnosticsCache.keys()]) if (cacheKey.startsWith(`${key}\0`)) this.diagnosticsCache.delete(cacheKey);
    this.emit();
  }

  // ---- diagnostics ----

  onDiagnostics(client: LanguageClient, params: P.PublishDiagnosticsParams) {
    if (!params || typeof params !== "object" || typeof params.uri !== "string") return;
    const serverPath = uriToPath(params.uri);
    if (!serverPath) return;
    const key = this.deps.manager.keyFor(client);
    const path = this.deps.manager.toEditorPath(key, serverPath);
    const diagnostics = Array.isArray(params.diagnostics) ? params.diagnostics.slice(0, C.MAX_DIAGNOSTICS) : [];
    const version = Number.isInteger(params.version) ? params.version : undefined;
    const cacheKey = `${key}\0${path}`;
    this.diagnosticsCache.delete(cacheKey);
    if (diagnostics.length) {
      this.diagnosticsCache.set(cacheKey, { version, diagnostics });
      if (this.diagnosticsCache.size > MAX_CACHED_DIAGNOSTIC_FILES) this.diagnosticsCache.delete(this.diagnosticsCache.keys().next().value!);
    }
    const model = monaco.editor.getModel(monaco.Uri.file(path));
    const binding = model ? this.bindings.get(model) : undefined;
    if (binding && binding.client === client) this.applyDiagnostics(binding, diagnostics, version);
    this.emit();
  }

  private applyDiagnostics(binding: Binding, diagnostics: P.Diagnostic[], version?: number) {
    // Diagnostics for an older version describe text that no longer exists;
    // the server publishes again for the current one.
    if (version !== undefined && version < binding.client.version(binding.uri)) return;
    if (binding.model.isDisposed()) return;
    binding.pushed = diagnostics;
    this.renderMarkers(binding);
  }

  /** Pushed and pulled diagnostics together; one a server sends both ways shows once. */
  private diagnosticsOf(binding: Binding): P.Diagnostic[] {
    if (!binding.pulled.length) return binding.pushed;
    if (!binding.pushed.length) return binding.pulled;
    const key = (d: P.Diagnostic) => JSON.stringify([d.range, d.message, d.severity ?? 1, d.code ?? null]);
    const seen = new Set(binding.pushed.map(key));
    return [...binding.pushed, ...binding.pulled.filter((d) => !seen.has(key(d)))];
  }

  private renderMarkers(binding: Binding) {
    const markers = this.diagnosticsOf(binding)
      .map((d) => C.toMarker(d, (uri) => this.editorUri(binding, uri), (href) => { try { return monaco.Uri.parse(href); } catch { return null; } }))
      .filter((marker): marker is monaco.editor.IMarkerData => !!marker);
    monaco.editor.setModelMarkers(binding.model, MARKER_OWNER, markers);
  }

  // ---- pull diagnostics (LSP 3.17 textDocument/diagnostic) ----

  private pullOptions(client: LanguageClient): { identifier?: string; interFileDependencies?: boolean } | null {
    const provider = client.capabilities.diagnosticProvider;
    if (!supports(provider)) return null;
    return typeof provider === "object" && provider ? provider as { identifier?: string; interFileDependencies?: boolean } : {};
  }

  private schedulePull(binding: Binding, delayMs: number, attempt = 0) {
    if (!this.pullOptions(binding.client)) return;
    if (binding.pull.timer) clearTimeout(binding.pull.timer);
    binding.pull.timer = setTimeout(() => { binding.pull.timer = null; void this.pull(binding, attempt); }, delayMs);
  }

  private pullOthers(binding: Binding, delayMs: number) {
    for (const other of this.bindings.values()) if (other !== binding && other.client === binding.client) this.schedulePull(other, delayMs);
  }

  private cancelPull(binding: Binding) {
    if (binding.pull.timer) clearTimeout(binding.pull.timer);
    binding.pull.timer = null;
    binding.pull.abort?.abort();
    binding.pull.abort = null;
  }

  private async pull(binding: Binding, attempt: number) {
    const options = this.pullOptions(binding.client);
    if (!options || this.bindings.get(binding.model) !== binding || binding.client.status !== "running") return;
    binding.pull.abort?.abort();
    const controller = new AbortController();
    binding.pull.abort = controller;
    const version = binding.client.version(binding.uri);
    try {
      const report = await binding.client.request<{ kind?: unknown; resultId?: unknown; items?: unknown }>("textDocument/diagnostic", {
        textDocument: { uri: binding.uri },
        ...(typeof options.identifier === "string" ? { identifier: options.identifier } : {}),
        ...(binding.pull.resultId ? { previousResultId: binding.pull.resultId } : {}),
      }, { signal: controller.signal, timeoutMs: 60_000 });
      // A change since the request means the answer describes old text; the
      // change scheduled another pull.
      if (controller.signal.aborted || this.bindings.get(binding.model) !== binding || binding.client.version(binding.uri) !== version) return;
      if (!report || typeof report !== "object") return;
      binding.pull.resultId = typeof report.resultId === "string" ? report.resultId.slice(0, 200) : undefined;
      if (report.kind === "full" && Array.isArray(report.items)) {
        binding.pulled = (report.items as P.Diagnostic[]).slice(0, C.MAX_DIAGNOSTICS);
        if (!binding.model.isDisposed()) this.renderMarkers(binding);
        this.emit();
      }
      // "unchanged": the previous result stands.
    } catch (error) {
      if (controller.signal.aborted) return;
      const retrigger = error instanceof RpcError && (
        (error.code === SERVER_CANCELLED && (error.data as { retriggerRequest?: unknown } | undefined)?.retriggerRequest !== false)
        || error.code === CONTENT_MODIFIED);
      if (retrigger && attempt < 5) this.schedulePull(binding, 500 * 2 ** attempt, attempt + 1);
      else if (!quiet(error)) this.log(`${binding.client.adapter.name}: textDocument/diagnostic: ${message(error)}`);
    } finally {
      if (binding.pull.abort === controller) binding.pull.abort = null;
    }
  }

  /** Counts for the status line. */
  problems(model: Model | null): { errors: number; warnings: number } | null {
    const binding = model ? this.bindings.get(model) : undefined;
    if (!binding) return null;
    let errors = 0, warnings = 0;
    for (const d of this.diagnosticsOf(binding)) { if ((d.severity ?? 1) === 1) errors += 1; else if (d.severity === 2) warnings += 1; }
    return { errors, warnings };
  }

  // ---- requests ----

  private async request<T>(client: LanguageClient, method: string, params: unknown, token?: monaco.CancellationToken, timeoutMs?: number): Promise<T | undefined> {
    if (token?.isCancellationRequested || client.status !== "running") return undefined;
    const controller = new AbortController();
    const subscription = token?.onCancellationRequested(() => controller.abort());
    try {
      return await client.request<T>(method, params, { signal: controller.signal, timeoutMs });
    } catch (error) {
      if (!quiet(error)) this.log(`${client.adapter.name}: ${method}: ${message(error)}`);
      return undefined;
    } finally {
      subscription?.dispose();
    }
  }

  private doc(binding: Binding) { return { uri: binding.uri }; }

  // ---- providers ----

  private ensureProviders(language: string) {
    if (this.providers.has(language)) return;
    this.providers.add(language);
    const L = language;
    const has = (model: Model, test: (caps: P.ServerCapabilities) => unknown) => {
      const binding = this.bindings.get(model);
      return binding && binding.client.status === "running" && test(binding.client.capabilities) ? binding : null;
    };
    this.disposables.push(
      monaco.languages.registerHoverProvider(L, {
        provideHover: async (model, position, token) => {
          const b = has(model, (c) => supports(c.hoverProvider));
          if (!b) return undefined;
          const result = await this.request<P.Hover>(b.client, "textDocument/hover", { textDocument: this.doc(b), position: C.fromPosition(position) }, token);
          if (!result || typeof result !== "object") return undefined;
          const contents = C.toHoverContents(result.contents);
          return contents.length ? { contents, range: C.isRange(result.range) ? C.toRange(result.range) : undefined } : undefined;
        },
      }),
      monaco.languages.registerDefinitionProvider(L, {
        provideDefinition: (model, position, token) => this.locations(has(model, (c) => supports(c.definitionProvider)), "textDocument/definition", position, token),
      }),
      monaco.languages.registerTypeDefinitionProvider(L, {
        provideTypeDefinition: (model, position, token) => this.locations(has(model, (c) => supports(c.typeDefinitionProvider)), "textDocument/typeDefinition", position, token),
      }),
      monaco.languages.registerImplementationProvider(L, {
        provideImplementation: (model, position, token) => this.locations(has(model, (c) => supports(c.implementationProvider)), "textDocument/implementation", position, token),
      }),
      monaco.languages.registerReferenceProvider(L, {
        provideReferences: async (model, position, context, token) => {
          const b = has(model, (c) => supports(c.referencesProvider));
          if (!b) return undefined;
          const result = await this.request<unknown>(b.client, "textDocument/references", {
            textDocument: this.doc(b), position: C.fromPosition(position), context: { includeDeclaration: context.includeDeclaration },
          }, token, 30_000);
          const links = await this.toMonacoLinks(b, C.normalizeLocations(result, 5_000));
          return links.map((link) => ({ uri: link.uri, range: link.range }));
        },
      }),
      monaco.languages.registerDocumentHighlightProvider(L, {
        provideDocumentHighlights: async (model, position, token) => {
          const b = has(model, (c) => supports(c.documentHighlightProvider));
          if (!b) return undefined;
          const result = await this.request<unknown>(b.client, "textDocument/documentHighlight", { textDocument: this.doc(b), position: C.fromPosition(position) }, token);
          if (!Array.isArray(result)) return undefined;
          return result.slice(0, 5_000).flatMap((h: { range?: unknown; kind?: unknown }) => (C.isRange(h?.range) ? [{ range: C.toRange(h.range), kind: C.toHighlightKind(h.kind) }] : []));
        },
      }),
      monaco.languages.registerDocumentSymbolProvider(L, {
        displayName: "Language server",
        provideDocumentSymbols: async (model, token) => {
          const b = has(model, (c) => supports(c.documentSymbolProvider));
          if (!b) return undefined;
          const result = await this.request<unknown>(b.client, "textDocument/documentSymbol", { textDocument: this.doc(b) }, token);
          return result === undefined ? undefined : C.toDocumentSymbols(result, b.uri);
        },
      }),
      monaco.languages.registerCodeActionProvider(L, {
        provideCodeActions: (model, range, context, token) => this.codeActions(model, range, context, token),
      }, { providedCodeActionKinds: ["quickfix", "refactor", "refactor.extract", "refactor.inline", "refactor.rewrite", "source", "source.organizeImports", "source.fixAll"] }),
      monaco.languages.registerDocumentFormattingEditProvider(L, {
        displayName: "Language server",
        provideDocumentFormattingEdits: (model, options, token) => this.format(model, options, token, null),
      }),
      monaco.languages.registerDocumentRangeFormattingEditProvider(L, {
        displayName: "Language server",
        provideDocumentRangeFormattingEdits: (model, range, options, token) => this.format(model, options, token, range),
      }),
      monaco.languages.registerRenameProvider(L, {
        provideRenameEdits: (model, position, newName, token) => this.rename(model, position, newName, token),
        resolveRenameLocation: (model, position, token) => this.prepareRename(model, position, token),
      }),
      monaco.languages.registerFoldingRangeProvider(L, {
        provideFoldingRanges: async (model, _context, token) => {
          const b = has(model, (c) => supports(c.foldingRangeProvider));
          if (!b) return undefined;
          const result = await this.request<unknown>(b.client, "textDocument/foldingRange", { textDocument: this.doc(b) }, token);
          if (!Array.isArray(result)) return undefined;
          return C.toFoldingRanges(result).map((range) => ({
            start: range.start, end: range.end, ...(range.kind ? { kind: monaco.languages.FoldingRangeKind.fromValue(range.kind) } : {}),
          }));
        },
      }),
    );
  }

  /** Completion and signature-help trigger characters differ per server;
      the provider for a language carries the union and filters per model. */
  private updateTriggers(language: string, client: LanguageClient) {
    const chars = (list: unknown) => (Array.isArray(list) ? list.filter((c): c is string => typeof c === "string" && c.length === 1) : []);
    const caps = client.capabilities;
    const completion = this.completion.get(language) ?? { chars: new Set<string>(), disposable: null };
    const before = completion.chars.size;
    for (const c of chars(caps.completionProvider?.triggerCharacters)) completion.chars.add(c);
    if (!completion.disposable || completion.chars.size !== before) {
      completion.disposable?.dispose();
      completion.disposable = monaco.languages.registerCompletionItemProvider(language, {
        triggerCharacters: [...completion.chars],
        provideCompletionItems: (model, position, context, token) => this.completions(model, position, context, token),
        resolveCompletionItem: (item, token) => this.resolveCompletion(item, token),
      });
    }
    this.completion.set(language, completion);
    const signature = this.signature.get(language) ?? { chars: new Set<string>(), retrigger: new Set<string>(), disposable: null };
    const sizes = signature.chars.size + signature.retrigger.size;
    for (const c of chars(caps.signatureHelpProvider?.triggerCharacters)) signature.chars.add(c);
    for (const c of chars(caps.signatureHelpProvider?.retriggerCharacters)) signature.retrigger.add(c);
    if (!signature.disposable || signature.chars.size + signature.retrigger.size !== sizes) {
      signature.disposable?.dispose();
      signature.disposable = monaco.languages.registerSignatureHelpProvider(language, {
        signatureHelpTriggerCharacters: [...signature.chars],
        signatureHelpRetriggerCharacters: [...signature.retrigger],
        provideSignatureHelp: (model, position, token, context) => this.signatureHelp(model, position, token, context),
      });
    }
    this.signature.set(language, signature);
  }

  private async completions(model: Model, position: monaco.Position, context: monaco.languages.CompletionContext, token: monaco.CancellationToken) {
    const b = this.bindings.get(model);
    const provider = b?.client.status === "running" ? b.client.capabilities.completionProvider : undefined;
    if (!b || !provider) return undefined;
    // TriggerCharacter = 1 in Monaco. Another server's character is not ours.
    if (context.triggerKind === 1 && context.triggerCharacter && !(provider.triggerCharacters ?? []).includes(context.triggerCharacter)) return undefined;
    const result = await this.request<P.CompletionList | P.CompletionItem[] | null>(b.client, "textDocument/completion", {
      textDocument: this.doc(b),
      position: C.fromPosition(position),
      context: {
        triggerKind: C.toLspCompletionTrigger(context.triggerKind),
        ...(context.triggerKind === 1 && context.triggerCharacter ? { triggerCharacter: context.triggerCharacter } : {}),
      },
    }, token);
    if (!result || typeof result !== "object") return undefined;
    const items = Array.isArray(result) ? result : Array.isArray(result.items) ? result.items : [];
    const word = model.getWordUntilPosition(position);
    const wordAt = model.getWordAtPosition(position);
    const line = position.lineNumber;
    const insert = new monaco.Range(line, word.startColumn, line, position.column);
    const replace = new monaco.Range(line, word.startColumn, line, Math.max(position.column, wordAt?.endColumn ?? position.column));
    const suggestions: monaco.languages.CompletionItem[] = [];
    for (const item of items.slice(0, C.MAX_COMPLETIONS)) {
      const converted = C.toCompletionItem(item, { range: { insert, replace }, line }, (command) => this.commandFor(b, command));
      if (!converted) continue;
      this.completionItems.set(converted, { item, client: b.client });
      suggestions.push(converted);
    }
    return { suggestions, incomplete: !Array.isArray(result) && result.isIncomplete === true };
  }

  private async resolveCompletion(item: monaco.languages.CompletionItem, token: monaco.CancellationToken) {
    const entry = this.completionItems.get(item);
    if (!entry || !entry.client.capabilities.completionProvider?.resolveProvider) return item;
    const resolved = await this.request<P.CompletionItem>(entry.client, "completionItem/resolve", entry.item, token);
    if (!resolved || typeof resolved !== "object") return item;
    if (resolved.documentation !== undefined) item.documentation = C.toDocumentation(resolved.documentation);
    if (typeof resolved.detail === "string" && !item.detail) item.detail = resolved.detail.slice(0, 1_000);
    if (Array.isArray(resolved.additionalTextEdits)) {
      const edits = resolved.additionalTextEdits.slice(0, 100).filter(validTextEdit).map(C.toTextEdit);
      if (edits.length) item.additionalTextEdits = edits;
    }
    return item;
  }

  /** A Monaco command for a server-provided one: Monaco's own two, or a server
      command the server declared. Anything else is dropped. */
  private commandFor(b: Binding, command: unknown): monaco.languages.Command | undefined {
    const c = command as P.Command | null;
    if (!c || typeof c !== "object" || typeof c.command !== "string") return undefined;
    const title = typeof c.title === "string" ? c.title : "";
    if (EDITOR_COMMANDS.has(c.command)) return { id: c.command, title };
    if (!this.serverOffers(b.client, c.command)) return undefined;
    return { id: SERVER_COMMAND, title, arguments: [b.key, b.model.uri.toString(), { title, command: c.command, arguments: c.arguments }] };
  }

  private serverOffers(client: LanguageClient, command: string): boolean {
    const commands = client.capabilities.executeCommandProvider?.commands;
    return Array.isArray(commands) && commands.includes(command);
  }

  private async signatureHelp(model: Model, position: monaco.Position, token: monaco.CancellationToken, context: monaco.languages.SignatureHelpContext) {
    const b = this.bindings.get(model);
    const provider = b?.client.status === "running" ? b.client.capabilities.signatureHelpProvider : undefined;
    if (!b || !provider) return undefined;
    const own = [...(provider.triggerCharacters ?? []), ...(provider.retriggerCharacters ?? [])];
    if (context.triggerKind === 2 && context.triggerCharacter && !own.includes(context.triggerCharacter)) return undefined;
    const result = await this.request<unknown>(b.client, "textDocument/signatureHelp", {
      textDocument: this.doc(b),
      position: C.fromPosition(position),
      context: {
        triggerKind: context.triggerKind,
        ...(context.triggerCharacter ? { triggerCharacter: context.triggerCharacter } : {}),
        isRetrigger: context.isRetrigger,
        activeSignatureHelp: C.fromSignatureHelp(context.activeSignatureHelp),
      },
    }, token);
    const value = C.toSignatureHelp(result);
    return value ? { value, dispose() {} } : undefined;
  }

  private async locations(b: Binding | null, method: string, position: monaco.Position, token: monaco.CancellationToken) {
    if (!b) return undefined;
    const result = await this.request<unknown>(b.client, method, { textDocument: this.doc(b), position: C.fromPosition(position) }, token);
    if (result === undefined) return undefined;
    return this.toMonacoLinks(b, C.normalizeLocations(result));
  }

  /** Server locations as Monaco links. A target without an editor model gets
      a read-only preview model so peek views can show it. */
  private async toMonacoLinks(b: Binding, locations: C.NormalizedLocation[]): Promise<monaco.languages.LocationLink[]> {
    const paths = new Map<string, string>();
    const resolved = locations.flatMap((location) => {
      const serverPath = uriToPath(location.uri);
      if (!serverPath) return [];
      const path = this.deps.manager.toEditorPath(b.key, serverPath);
      paths.set(path, path);
      return [{ location, path }];
    });
    const uris = new Map<string, monaco.Uri>();
    const missing = [...paths.keys()].filter((path) => !monaco.editor.getModel(monaco.Uri.file(path)));
    for (const path of paths.keys()) uris.set(path, monaco.Uri.file(path));
    const previewed = await this.ensurePreviews(b, missing.slice(0, MAX_PREVIEWS));
    for (const [path, uri] of previewed) uris.set(path, uri);
    return resolved.map(({ location, path }) => ({
      uri: uris.get(path)!,
      range: C.toRange(location.range),
      ...(location.selection ? { targetSelectionRange: C.toRange(location.selection) } : {}),
      ...(location.origin ? { originSelectionRange: C.toRange(location.origin) } : {}),
    }));
  }

  private async ensurePreviews(b: Binding, paths: string[]): Promise<Map<string, monaco.Uri>> {
    const out = new Map<string, monaco.Uri>();
    const root = this.deps.manager.editorRoot(b.key);
    if (!root) return out;
    const queue = paths.filter((path) => isWithin(path, root));
    const worker = async () => {
      for (let path = queue.shift(); path; path = queue.shift()) {
        const uri = monaco.Uri.from({ scheme: PREVIEW_SCHEME, path });
        if (monaco.editor.getModel(uri)) { this.previews.set(uri.toString(), Date.now()); out.set(path, uri); continue; }
        try {
          const text = await this.deps.readPreview(path, root);
          const language = languageFor(path);
          const alias = aliasFor(language) ? await ensureAlias(language) : null;
          if (!monaco.editor.getModel(uri)) monaco.editor.createModel(text, alias ?? language, uri);
          this.previews.set(uri.toString(), Date.now());
          out.set(path, uri);
        } catch { /* too large or unreadable: the link still opens the file */ }
      }
    };
    await Promise.all(Array.from({ length: Math.min(8, queue.length) }, worker));
    return out;
  }

  private sweepPreviews() {
    const inUse = new Set(monaco.editor.getEditors().map((editor) => editor.getModel()?.uri.toString()));
    for (const [uri, at] of this.previews) {
      if (inUse.has(uri)) { this.previews.set(uri, Date.now()); continue; }
      if (Date.now() - at < PREVIEW_IDLE_MS) continue;
      monaco.editor.getModel(monaco.Uri.parse(uri))?.dispose();
      this.previews.delete(uri);
    }
  }

  /** Peek editors showing a preview are read-only: the text is a snapshot. */
  private watchEditor(editor: monaco.editor.ICodeEditor) {
    const update = () => {
      const preview = editor.getModel()?.uri.scheme === PREVIEW_SCHEME;
      if (preview) {
        editor.updateOptions({ readOnly: true, readOnlyMessage: { value: "Preview only. Open the file to edit it." } });
        this.readOnlyEditors.add(editor);
      } else if (this.readOnlyEditors.has(editor)) {
        editor.updateOptions({ readOnly: false });
        this.readOnlyEditors.delete(editor);
      }
    };
    const subscription = editor.onDidChangeModel(update);
    editor.onDidDispose(() => subscription.dispose());
    update();
  }

  private editorUri(b: Binding, uri: string): monaco.Uri | null {
    const serverPath = uriToPath(uri);
    return serverPath ? monaco.Uri.file(this.deps.manager.toEditorPath(b.key, serverPath)) : null;
  }

  // ---- navigation ----

  private openEditor(source: monaco.editor.ICodeEditor, resource: monaco.Uri, selection?: monaco.IRange | monaco.IPosition): boolean {
    const path = resource.scheme === PREVIEW_SCHEME ? resource.path : resource.scheme === "file" ? resource.fsPath : null;
    if (!path) return false;
    const sourceModel = source.getModel();
    // Same document: Monaco moves the selection itself.
    if (resource.scheme === "file" && sourceModel?.uri.toString() === resource.toString()) return false;
    // A remote tab's links name remote paths; never open them locally.
    if (sourceModel && this.remote.get(sourceModel)) return false;
    const line = selection ? ("startLineNumber" in selection ? selection.startLineNumber : selection.lineNumber) : 1;
    const column = selection ? ("startColumn" in selection ? selection.startColumn : selection.column) : 1;
    return openLocalFileAt(path, line, column);
  }

  /** `file:` links in hovers (`#L12,5` or `#L12`) open in the editor. */
  private openLink(resource: monaco.Uri): boolean {
    if (resource.scheme !== "file" || !resource.fsPath) return false;
    const match = /^L(\d+)(?:[,:](\d+))?/.exec(resource.fragment ?? "");
    return openLocalFileAt(resource.fsPath, match ? Number(match[1]) : 1, match?.[2] ? Number(match[2]) : 1);
  }

  // ---- code actions and commands ----

  private async codeActions(model: Model, range: monaco.Range, context: monaco.languages.CodeActionContext, token: monaco.CancellationToken) {
    const b = this.bindings.get(model);
    if (!b || b.client.status !== "running" || !supports(b.client.capabilities.codeActionProvider)) return undefined;
    const diagnostics = this.diagnosticsOf(b).filter((d) => context.markers.some((marker) => C.sameDiagnostic(marker, d)));
    const result = await this.request<unknown>(b.client, "textDocument/codeAction", {
      textDocument: this.doc(b),
      range: C.fromRange(range),
      context: { diagnostics, ...(context.only ? { only: [context.only] } : {}), triggerKind: context.trigger === 2 ? 2 : 1 },
    }, token);
    if (!Array.isArray(result)) return undefined;
    const actions = result.slice(0, 200).flatMap((entry: P.CodeAction | P.Command): monaco.languages.CodeAction[] => {
      if (!entry || typeof entry !== "object" || typeof entry.title !== "string") return [];
      const bare = typeof (entry as P.Command).command === "string";
      const action = entry as P.CodeAction;
      const markers = !bare && Array.isArray(action.diagnostics)
        ? context.markers.filter((marker) => action.diagnostics!.some((d) => C.sameDiagnostic(marker, d)))
        : undefined;
      return [{
        title: entry.title.slice(0, 300),
        kind: !bare && typeof action.kind === "string" ? action.kind : undefined,
        isPreferred: !bare && action.isPreferred === true,
        disabled: !bare && action.disabled && typeof action.disabled.reason === "string" ? action.disabled.reason : undefined,
        diagnostics: markers?.length ? markers : undefined,
        command: { id: CODE_ACTION_COMMAND, title: entry.title, arguments: [b.key, model.uri.toString(), entry, bare] },
      }];
    });
    return { actions, dispose() {} };
  }

  private async runCodeAction(key: string, modelUri: string, entry: P.CodeAction | P.Command, bare: boolean) {
    const client = this.deps.manager.clientByKey(key);
    if (!client) { this.deps.notify("The language server for this file is not running.", "error"); return; }
    const model = monaco.editor.getModel(monaco.Uri.parse(modelUri));
    if (bare) { await this.executeServerCommand(client, entry as P.Command, model); return; }
    let action = entry as P.CodeAction;
    const provider = client.capabilities.codeActionProvider;
    if (!action.edit && action.data !== undefined && typeof provider === "object" && provider?.resolveProvider) {
      const resolved = await this.request<P.CodeAction>(client, "codeAction/resolve", action, undefined, 30_000);
      if (resolved && typeof resolved === "object") action = resolved;
    }
    if (action.edit) {
      const outcome = await this.applyServerEdit(client, action.edit, { title: action.title, origin: model, direct: true });
      if (!outcome.applied) { if (outcome.reason) this.deps.notify(outcome.reason, "error"); return; }
    }
    if (action.command && typeof action.command === "object") await this.executeServerCommand(client, action.command, model);
  }

  private async executeServerCommand(client: LanguageClient, command: P.Command, model: Model | null) {
    if (!command || typeof command.command !== "string") return;
    if (!this.serverOffers(client, command.command)) {
      this.deps.notify(`${client.adapter.name} did not offer “${command.command.slice(0, 80)}”, so Glyph did not run it.`, "error");
      return;
    }
    const key = this.deps.manager.keyFor(client);
    // Edits the server sends while running this command come from the
    // person's own action in this file.
    this.applyWindow = { key, model, until: Date.now() + 10_000 };
    try {
      await client.request("workspace/executeCommand", {
        command: command.command, ...(Array.isArray(command.arguments) ? { arguments: command.arguments } : {}),
      }, { timeoutMs: 5 * 60_000 });
    } catch (error) {
      if (!quiet(error)) this.deps.notify(`${client.adapter.name}: ${message(error)}`, "error");
    } finally {
      this.applyWindow = null;
    }
  }

  /** Manager hook: workspace/applyEdit from a server. */
  async onApplyEdit(client: LanguageClient, params: P.ApplyWorkspaceEditParams): Promise<P.ApplyWorkspaceEditResult> {
    const key = this.deps.manager.keyFor(client);
    const window = this.applyWindow && this.applyWindow.key === key && Date.now() < this.applyWindow.until ? this.applyWindow : null;
    const label = params && typeof params.label === "string" ? params.label.slice(0, 120) : `${client.adapter.name} change`;
    const outcome = await this.applyServerEdit(client, params?.edit, { title: label, origin: window?.model ?? null, direct: !!window });
    return outcome.applied ? { applied: true } : { applied: false, failureReason: outcome.reason ?? "Not applied." };
  }

  /** The one place a server edit is applied. `direct` permits an in-place
      change to `origin` when the edit touches only that document. */
  async applyServerEdit(client: LanguageClient, edit: P.WorkspaceEdit | undefined, options: { title: string; origin: Model | null; direct: boolean }): Promise<EditOutcome> {
    const manager = this.deps.manager;
    const key = manager.keyFor(client);
    const generation = manager.editGeneration;
    const checked = validateWorkspaceEdit(edit, client.root);
    if (!checked.ok) return { applied: false, reason: checked.reason };
    const single = this.singleFileTarget(client, checked.edit);
    if (single && options.direct && (!options.origin || options.origin === single.binding.model)) {
      try {
        this.applyToModel(single.binding, single.file.edits, single.file.version);
        return { applied: true };
      } catch (error) {
        return { applied: false, reason: message(error) };
      }
    }
    return this.deps.review({ title: options.title, key, client, edit: checked.edit, generation });
  }

  private singleFileTarget(client: LanguageClient, edit: ValidatedEdit) {
    if (edit.files.length !== 1) return null;
    const file = edit.files[0];
    const key = this.deps.manager.keyFor(client);
    const model = monaco.editor.getModel(monaco.Uri.file(this.deps.manager.toEditorPath(key, file.path)));
    const binding = model ? this.bindings.get(model) : undefined;
    return binding && binding.client === client ? { binding, file } : null;
  }

  /** Apply edits to a bound model as one undo step, after the same checks
      a review would make: current version, valid and non-overlapping ranges. */
  private applyToModel(b: Binding, edits: P.TextEdit[], version: number | null) {
    if (version !== null && version !== b.client.version(b.uri)) throw new Error(`${b.path.split("/").pop()} changed after the server computed this edit.`);
    resolveTextEdits(b.model.getValue(), edits);
    b.model.pushStackElement();
    b.model.pushEditOperations([], edits.map((e) => ({ range: C.toRange(e.range), text: e.newText })), () => null);
    b.model.pushStackElement();
  }

  // ---- formatting and rename ----

  private async format(model: Model, options: monaco.languages.FormattingOptions, token: monaco.CancellationToken, range: monaco.Range | null) {
    const b = this.bindings.get(model);
    const caps = b?.client.status === "running" ? b.client.capabilities : undefined;
    if (!b || !caps || !supports(range ? caps.documentRangeFormattingProvider : caps.documentFormattingProvider)) return undefined;
    const version = model.getVersionId();
    const result = await this.request<unknown>(b.client, range ? "textDocument/rangeFormatting" : "textDocument/formatting", {
      textDocument: this.doc(b), ...(range ? { range: C.fromRange(range) } : {}), options: { tabSize: options.tabSize, insertSpaces: options.insertSpaces },
    }, token, 30_000);
    if (!Array.isArray(result) || model.isDisposed() || model.getVersionId() !== version) return undefined;
    if (!result.every(validTextEdit)) return undefined;
    try { resolveTextEdits(model.getValue(), result); } catch { return undefined; }
    return result.map(C.toTextEdit);
  }

  private async prepareRename(model: Model, position: monaco.Position, token: monaco.CancellationToken): Promise<(monaco.languages.RenameLocation & monaco.languages.Rejection) | undefined> {
    const b = this.bindings.get(model);
    const provider = b?.client.status === "running" ? b.client.capabilities.renameProvider : undefined;
    if (!b || !provider) return undefined;
    if (!(typeof provider === "object" && provider.prepareProvider)) return undefined; // Monaco uses the word
    const result = await this.request<unknown>(b.client, "textDocument/prepareRename", { textDocument: this.doc(b), position: C.fromPosition(position) }, token);
    const word = model.getWordAtPosition(position);
    const wordRange = word ? new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn) : new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column);
    if (result === undefined) return undefined;
    if (!result) return { range: wordRange, text: word?.word ?? "", rejectReason: "This symbol cannot be renamed." };
    const r = result as { range?: unknown; placeholder?: unknown; defaultBehavior?: unknown };
    if (C.isRange(result)) { const range = C.toRange(result); return { range, text: model.getValueInRange(range) }; }
    if (C.isRange(r.range)) {
      const range = C.toRange(r.range);
      return { range, text: typeof r.placeholder === "string" ? r.placeholder : model.getValueInRange(range) };
    }
    if (r.defaultBehavior) return word ? { range: wordRange, text: word.word } : undefined;
    return { range: wordRange, text: word?.word ?? "", rejectReason: "This symbol cannot be renamed." };
  }

  private async rename(model: Model, position: monaco.Position, newName: string, token: monaco.CancellationToken): Promise<(monaco.languages.WorkspaceEdit & monaco.languages.Rejection) | undefined> {
    const b = this.bindings.get(model);
    if (!b || b.client.status !== "running" || !supports(b.client.capabilities.renameProvider)) return undefined;
    const version = model.getVersionId();
    const result = await this.request<P.WorkspaceEdit | null>(b.client, "textDocument/rename", {
      textDocument: this.doc(b), position: C.fromPosition(position), newName,
    }, token, 60_000);
    if (result === undefined) return { edits: [], rejectReason: "The language server did not answer." };
    if (!result) return { edits: [], rejectReason: "Nothing to rename here." };
    const checked = validateWorkspaceEdit(result, b.client.root);
    if (!checked.ok) return { edits: [], rejectReason: checked.reason };
    const generation = this.deps.manager.editGeneration;
    const single = this.singleFileTarget(b.client, checked.edit);
    let note: string | undefined;
    if (single && single.binding === b) {
      const elsewhere = await this.declaredElsewhere(b, position, single.file.path, token);
      if (!elsewhere) {
        try { resolveTextEdits(model.getValue(), single.file.edits); } catch (error) { return { edits: [], rejectReason: message(error) }; }
        // Monaco applies these as one undoable rename and refuses them if the
        // document changed since `version`.
        return { edits: single.file.edits.map((e) => ({ resource: model.uri, textEdit: C.toTextEdit(e), versionId: version })) };
      }
      const name = (path: string) => path.split("/").pop();
      note = `Only ${name(single.file.path)} changes, but the server places the declaration in ${name(elsewhere)}. `
        + "If that file should change too, the server's index is probably out of date: cancel, restart the server from the status bar and rename again.";
    }
    void this.deps.review({ title: `Rename to ${newName}`, key: b.key, client: b.client, edit: checked.edit, generation, ...(note ? { note } : {}) })
      .then((outcome) => { if (!outcome.applied && outcome.reason) this.deps.notify(outcome.reason, "error"); });
    return { edits: [] };
  }

  /** Another file in the folder where the server declares or defines the
      symbol at `position`. A rename that stays in one document while the
      symbol is declared elsewhere usually comes from an index that is out of
      date: clangd, for one, does not reindex files written outside the
      editor until they are opened or it restarts. */
  private async declaredElsewhere(b: Binding, position: monaco.Position, edited: string, token: monaco.CancellationToken): Promise<string | null> {
    const caps = b.client.capabilities;
    const methods = [
      supports(caps.declarationProvider) ? "textDocument/declaration" : null,
      supports(caps.definitionProvider) ? "textDocument/definition" : null,
    ].filter((method): method is string => method !== null);
    const params = { textDocument: this.doc(b), position: C.fromPosition(position) };
    const answers = await Promise.all(methods.map((method) => this.request<unknown>(b.client, method, params, token, 5_000)));
    for (const answer of answers) {
      for (const location of C.normalizeLocations(answer, 50)) {
        const path = uriToPath(location.uri);
        if (path && path !== edited && isWithin(path, b.client.root)) return path;
      }
    }
    return null;
  }
}
