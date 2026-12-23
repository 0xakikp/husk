// One language-server session for one (trusted root, adapter) pair: native
// process, JSON-RPC, capability negotiation and document sync. Features come
// from the server's declared capabilities; nothing is assumed. The client
// capabilities below list only what the Monaco bridge actually implements.

import { RpcConnection, type Transport } from "./rpc";
import type { ServerAdapter } from "./registry";
import type * as P from "./protocol";

export type ClientStatus = "starting" | "running" | "stopping" | "stopped" | "error";

export interface NativeStart { id: number; clientPid: number; program: string }

export interface NativeBridge {
  start(root: string, serverId: string, command: string, args: string[], onEvent: (event: NativeEvent) => void): Promise<NativeStart>;
  send(id: number, bodies: string[]): Promise<void>;
  stop(id: number): Promise<void>;
}

export type NativeEvent =
  | { kind: "message"; body: string }
  | { kind: "exited"; code: number | null; error: string | null; stderr: string[] };

export interface ClientHooks {
  onDiagnostics?: (params: P.PublishDiagnosticsParams) => void;
  /** workspace/applyEdit from the server. Resolves after review. */
  onApplyEdit?: (params: P.ApplyWorkspaceEditParams) => Promise<P.ApplyWorkspaceEditResult>;
  onStatus?: () => void;
  onExit?: (detail: { code: number | null; error: string | null; stderr: string[]; expected: boolean }) => void;
  onRefresh?: (kind: "diagnostics") => void;
}

export class CancelledError extends Error {
  constructor() { super("Cancelled"); }
}

export function pathToUri(path: string): string {
  // Encode each segment, keep separators; Windows drive letters stay as-is.
  const normalized = path.replace(/\\/g, "/");
  const prefix = /^[A-Za-z]:\//.test(normalized) ? "/" : "";
  return `file://${prefix}${normalized.split("/").map((part, index) => (index === 0 && /^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part))).join("/")}`;
}

/** A local absolute path for a `file:` URI, or null for anything else
    (other schemes, remote hosts, NUL or control characters). */
export function uriToPath(uri: string): string | null {
  if (typeof uri !== "string" || !uri.startsWith("file://") || uri.length > 8192) return null;
  try {
    const url = new URL(uri);
    if (url.host && url.host !== "localhost") return null;
    let path = decodeURIComponent(url.pathname);
    if (/[\0-\x1f]/.test(path)) return null;
    if (/^\/[A-Za-z]:\//.test(path)) path = path.slice(1);
    return path;
  } catch { return null; }
}

const SYMBOL_KINDS = Array.from({ length: 26 }, (_, i) => i + 1);

/** Only what the bridge implements (§17 capability table). */
export const CLIENT_CAPABILITIES = {
  general: { positionEncodings: ["utf-16"] },
  window: { workDoneProgress: true, showMessage: { messageActionItem: { additionalPropertiesSupport: false } }, showDocument: { support: false } },
  workspace: {
    workspaceFolders: true, configuration: true, applyEdit: true,
    workspaceEdit: { documentChanges: true, resourceOperations: [], failureHandling: "abort", normalizesLineEndings: false, changeAnnotationSupport: { groupsOnLabel: false } },
    symbol: { symbolKind: { valueSet: SYMBOL_KINDS } },
    diagnostics: { refreshSupport: true },
    didChangeConfiguration: { dynamicRegistration: false },
    executeCommand: { dynamicRegistration: false },
  },
  textDocument: {
    synchronization: { didSave: true, willSave: false, willSaveWaitUntil: false, dynamicRegistration: false },
    completion: {
      contextSupport: true,
      completionItem: {
        snippetSupport: true, documentationFormat: ["markdown", "plaintext"], deprecatedSupport: true, insertReplaceSupport: true,
        labelDetailsSupport: true, tagSupport: { valueSet: [1] }, resolveSupport: { properties: ["documentation", "detail", "additionalTextEdits"] },
      },
      completionItemKind: { valueSet: Array.from({ length: 25 }, (_, i) => i + 1) },
    },
    hover: { contentFormat: ["markdown", "plaintext"] },
    signatureHelp: { signatureInformation: { documentationFormat: ["markdown", "plaintext"], parameterInformation: { labelOffsetSupport: true }, activeParameterSupport: true }, contextSupport: true },
    definition: { linkSupport: true }, typeDefinition: { linkSupport: true }, implementation: { linkSupport: true },
    references: {}, documentHighlight: {},
    documentSymbol: { hierarchicalDocumentSymbolSupport: true, symbolKind: { valueSet: SYMBOL_KINDS } },
    codeAction: {
      codeActionLiteralSupport: { codeActionKind: { valueSet: ["", "quickfix", "refactor", "refactor.extract", "refactor.inline", "refactor.rewrite", "source", "source.organizeImports", "source.fixAll"] } },
      isPreferredSupport: true, disabledSupport: true, dataSupport: true, resolveSupport: { properties: ["edit"] },
    },
    formatting: {}, rangeFormatting: {}, rename: { prepareSupport: true },
    publishDiagnostics: { relatedInformation: true, versionSupport: true, tagSupport: { valueSet: [1, 2] }, codeDescriptionSupport: true },
    // Pulled per open document (bridge.ts); related documents are not used.
    diagnostic: { dynamicRegistration: false, relatedDocumentSupport: false },
    foldingRange: { lineFoldingOnly: true, rangeLimit: 5000 },
  },
};

/** TypeScript renames every use instead of aliasing imports
    (`import { a as b }`): a rename that reaches other files is reviewed. */
const TYPESCRIPT_SETTINGS = { preferences: { useAliasesForRenames: false } };

/** Settings answered for workspace/configuration, per section. Network
    features that would fetch on their own are switched off. */
export function configurationFor(adapterId: string, section: string | undefined): unknown {
  if (adapterId === "typescript") {
    if (section === "typescript" || section === "javascript") return TYPESCRIPT_SETTINGS;
    if (section === undefined) return { typescript: TYPESCRIPT_SETTINGS, javascript: TYPESCRIPT_SETTINGS };
    return null;
  }
  if (adapterId === "yaml" && (section === "yaml" || section === undefined)) {
    const yaml = { schemaStore: { enable: false, url: "" }, schemas: {}, validate: true, hover: true, completion: true, format: { enable: true } };
    return section === undefined ? { yaml } : yaml;
  }
  if (adapterId === "yaml" && section === "yaml.schemaStore") return { enable: false, url: "" };
  return null;
}

/** initializationOptions that keep servers from installing or fetching. */
export function initializationOptionsFor(adapter: ServerAdapter, root: string): unknown {
  switch (adapter.id) {
    // tsserver's Automatic Type Acquisition runs npm install for @types.
    case "typescript": return {
      disableAutomaticTypingAcquisition: true,
      tsserver: { logVerbosity: "off" },
      // tsserver preferences (typescript-language-server); TypeScript 7 reads
      // the same choice from workspace/configuration.
      preferences: { providePrefixAndSuffixTextForRename: false, allowRenameOfImportPath: false },
    };
    // Only file: schemas are read by the server; others would be fetched.
    case "json": return { provideFormatter: true, handledSchemaProtocols: ["file"] };
    case "html": case "css": return { provideFormatter: true };
    case "vue": return { typescript: { tsdk: `${root.replace(/\/+$/, "")}/node_modules/typescript/lib` } };
    default: return undefined;
  }
}

/** A short version string. Some servers (gopls) send their whole build
    manifest as JSON; its module version is what a person wants to see. */
export function serverVersion(value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  let version = value.trim();
  if (version.startsWith("{")) {
    try {
      const info = JSON.parse(version) as { Version?: unknown; Main?: { Version?: unknown } };
      version = typeof info.Version === "string" ? info.Version : typeof info.Main?.Version === "string" ? info.Main.Version : "";
    } catch { version = ""; }
  }
  return version ? version.slice(0, 60) : undefined;
}

export class LanguageClient {
  status: ClientStatus = "starting";
  error: string | null = null;
  capabilities: P.ServerCapabilities = {};
  serverInfo: { name?: string; version?: string } | null = null;
  progress: string | null = null;
  program: string | null = null;
  readonly log: string[] = [];
  /** The latest error or warning the server meant for the person
      (window/showMessage), or an error it logged, such as a failed project
      import. The status bar shows it until it is dismissed. */
  notice: { level: "error" | "warning"; text: string } | null = null;
  startedAt = Date.now();
  private nativeId: number | null = null;
  private rpc: RpcConnection;
  private stopping = false;
  private cancelled = false;
  private exited = false;
  private versions = new Map<string, number>();
  private progressTokens = new Map<string | number, string>();
  /** Settles when the native start returns: anything sent earlier (a reply
      to a message that overtook the start result) waits for the session id. */
  private started: Promise<number>;
  private settleStarted!: { resolve: (id: number) => void; reject: (error: Error) => void };

  constructor(
    readonly adapter: ServerAdapter,
    readonly root: string,
    readonly command: string,
    readonly args: string[],
    private native: NativeBridge,
    private hooks: ClientHooks = {},
  ) {
    this.started = new Promise<number>((resolve, reject) => { this.settleStarted = { resolve, reject }; });
    this.started.catch(() => {});
    const transport: Transport = {
      send: async (bodies) => this.native.send(this.nativeId ?? await this.started, bodies),
    };
    this.rpc = new RpcConnection(transport);
    this.rpc.onTransportError = (error) => {
      if (this.stopping || this.exited) return;
      this.error = error.message;
      if (this.nativeId !== null) void this.native.stop(this.nativeId).catch(() => {});
    };
    this.registerHandlers();
  }

  get openDocuments(): ReadonlySet<string> { return new Set(this.versions.keys()); }

  private folders() { return [{ uri: pathToUri(this.root), name: this.root.split("/").filter(Boolean).pop() || this.root }]; }

  private registerHandlers() {
    const rpc = this.rpc;
    rpc.onRequest("workspace/configuration", (params) => {
      const items = (params as { items?: Array<{ section?: unknown }> } | undefined)?.items;
      return (Array.isArray(items) ? items.slice(0, 64) : []).map((item) => configurationFor(this.adapter.id, typeof item?.section === "string" ? item.section : undefined));
    });
    rpc.onRequest("workspace/workspaceFolders", () => this.folders());
    // Dynamic registration is declared unsupported; accept and ignore.
    rpc.onRequest("client/registerCapability", () => null);
    rpc.onRequest("client/unregisterCapability", () => null);
    rpc.onRequest("window/workDoneProgress/create", () => null);
    rpc.onRequest("window/showMessageRequest", (params) => { this.message(params, true, "[request] "); return null; });
    rpc.onRequest("window/showDocument", () => ({ success: false }));
    rpc.onRequest("workspace/applyEdit", async (params) => this.hooks.onApplyEdit
      ? this.hooks.onApplyEdit(params as P.ApplyWorkspaceEditParams)
      : { applied: false, failureReason: "Glyph applies server edits only after review." });
    rpc.onRequest("workspace/diagnostic/refresh", () => { this.hooks.onRefresh?.("diagnostics"); return null; });
    rpc.onNotification("textDocument/publishDiagnostics", (params) => this.hooks.onDiagnostics?.(params as P.PublishDiagnosticsParams));
    rpc.onNotification("window/logMessage", (params) => this.message(params, false));
    rpc.onNotification("window/showMessage", (params) => this.message(params, true));
    rpc.onNotification("$/progress", (params) => {
      const { token, value } = (params ?? {}) as { token?: string | number; value?: { kind?: string; title?: string; message?: string; percentage?: number } };
      if ((typeof token !== "string" && typeof token !== "number") || !value || typeof value !== "object") return;
      if (value.kind === "begin") this.progressTokens.set(token, String(value.title ?? "Working").slice(0, 80));
      if (value.kind === "end") this.progressTokens.delete(token);
      const title = this.progressTokens.get(token);
      const message = typeof value.message === "string" ? value.message.slice(0, 80) : "";
      this.progress = value.kind === "end" ? [...this.progressTokens.values()].pop() ?? null
        : `${title ?? "Working"}${message ? ` · ${message}` : ""}${typeof value.percentage === "number" ? ` ${Math.round(value.percentage)}%` : ""}`;
      if (this.progressTokens.size === 0 && value.kind === "end") this.progress = null;
      this.hooks.onStatus?.();
    });
  }

  /** MessageType 1 is Error and 2 Warning. Logged warnings are routine for
      many servers, so only logged errors become a notice. */
  private message(params: unknown, shown: boolean, prefix = "") {
    const { type, message } = (params ?? {}) as { type?: unknown; message?: unknown };
    const text = typeof message === "string" ? message : "";
    this.pushLog(text ? prefix + text : "");
    const level = type === 1 ? "error" : type === 2 && shown ? "warning" : null;
    const line = text.split("\n").map((part) => part.trim()).find(Boolean);
    if (!level || !line) return;
    this.notice = { level, text: line.slice(0, 300) };
    this.hooks.onStatus?.();
  }

  dismissNotice() {
    if (!this.notice) return;
    this.notice = null;
    this.hooks.onStatus?.();
  }

  private pushLog(line: string) {
    if (!line) return;
    this.log.push(line.slice(0, 500));
    if (this.log.length > 100) this.log.splice(0, this.log.length - 100);
  }

  /** Start the process and complete initialize. `cancel()` at any point
      stops it; a cancelled start rejects with CancelledError. */
  async start(initTimeoutMs = 60_000): Promise<void> {
    this.status = "starting";
    this.hooks.onStatus?.();
    try {
      const started = await this.native.start(this.root, this.adapter.id, this.command, this.args, (event) => {
        if (event.kind === "message") this.rpc.receive(event.body);
        else this.handleExit(event);
      });
      this.nativeId = started.id;
      this.settleStarted.resolve(started.id);
      this.program = started.program;
      if (this.cancelled) throw new CancelledError();
      if (this.exited) throw new Error(this.error ?? "The server exited while starting.");
      const result = await this.rpc.request<P.InitializeResult>("initialize", {
        processId: started.clientPid,
        clientInfo: { name: "Glyph" },
        locale: "en",
        rootUri: pathToUri(this.root),
        rootPath: this.root,
        workspaceFolders: this.folders(),
        capabilities: CLIENT_CAPABILITIES,
        initializationOptions: initializationOptionsFor(this.adapter, this.root),
        trace: "off",
      }, { timeoutMs: initTimeoutMs });
      if (this.cancelled) throw new CancelledError();
      const capabilities = result && typeof result === "object" && result.capabilities && typeof result.capabilities === "object" ? result.capabilities : {};
      // Monaco columns are UTF-16 code units; any other encoding would put
      // every edit and diagnostic in the wrong place.
      if (capabilities.positionEncoding !== undefined && capabilities.positionEncoding !== "utf-16") {
        throw new Error(`The server uses ${String(capabilities.positionEncoding)} positions; Glyph supports UTF-16.`);
      }
      this.capabilities = capabilities;
      this.serverInfo = result?.serverInfo && typeof result.serverInfo === "object"
        ? { name: typeof result.serverInfo.name === "string" ? result.serverInfo.name.slice(0, 80) : undefined, version: serverVersion(result.serverInfo.version) }
        : null;
      this.rpc.notify("initialized", {});
      if (this.adapter.id === "yaml" || this.adapter.id === "typescript") {
        this.rpc.notify("workspace/didChangeConfiguration", { settings: configurationFor(this.adapter.id, undefined) });
      }
      this.status = "running";
      this.startedAt = Date.now();
    } catch (error) {
      const cancelled = error instanceof CancelledError || this.cancelled;
      this.settleStarted.reject(new Error("The language server did not start."));
      this.status = cancelled ? "stopped" : "error";
      // An exit while starting already recorded why (code and stderr).
      if (!cancelled) this.error = this.exited && this.error ? this.error : this.explain(error instanceof Error ? error.message : String(error));
      this.rpc.close();
      if (this.nativeId !== null) await this.native.stop(this.nativeId).catch(() => {});
      throw cancelled ? new CancelledError() : error;
    } finally {
      this.hooks.onStatus?.();
    }
  }

  /** Clearer words for failures people can fix. */
  private explain(message: string): string {
    const tail = this.lastStderr ?? "";
    if (/Unknown binary '([^']+)' in official toolchain/.test(tail) || /Unknown binary/.test(message)) {
      return "The rust-analyzer on PATH is a rustup proxy without the component. Run: rustup component add rust-analyzer";
    }
    return message;
  }

  private lastStderr: string | null = null;

  private handleExit(event: Extract<NativeEvent, { kind: "exited" }>) {
    this.exited = true;
    const expected = this.stopping || this.cancelled;
    this.lastStderr = event.stderr.join("\n");
    this.rpc.close();
    this.versions.clear();
    if (!expected && !this.error) {
      const last = event.stderr.filter((line) => line.trim()).pop();
      this.error = this.explain(event.error ?? `Exited${event.code === null ? "" : ` with code ${event.code}`}${last ? `: ${last}` : ""}`);
    }
    if (this.status !== "starting") this.status = expected ? "stopped" : "error";
    this.hooks.onExit?.({ ...event, expected });
    this.hooks.onStatus?.();
  }

  request<T>(method: string, params: unknown, options?: { timeoutMs?: number; signal?: AbortSignal }): Promise<T> {
    if (this.status !== "running") return Promise.reject(new Error("The language server is not running."));
    return this.rpc.request<T>(method, params, options);
  }

  notify(method: string, params?: unknown) { if (this.status === "running") this.rpc.notify(method, params); }

  // ---- document sync ----
  private syncKind(): 0 | 1 | 2 {
    const sync = this.capabilities.textDocumentSync;
    const kind = typeof sync === "number" ? sync : sync && typeof sync === "object" ? sync.change ?? 0 : 0;
    return kind === 1 || kind === 2 ? kind : 0;
  }

  private wantsOpenClose(): boolean {
    const sync = this.capabilities.textDocumentSync;
    if (typeof sync === "number") return sync > 0;
    if (sync && typeof sync === "object") return sync.openClose ?? false;
    return false;
  }

  isOpen(uri: string) { return this.versions.has(uri); }

  didOpen(uri: string, languageId: string, text: string) {
    if (this.status !== "running" || this.versions.has(uri)) return;
    this.versions.set(uri, 1);
    if (this.wantsOpenClose() || this.syncKind() > 0) {
      this.rpc.notify("textDocument/didOpen", { textDocument: { uri, languageId, version: 1, text } });
    }
  }

  /** `changes` are already LSP-shaped (0-based, ordered end to start);
      `fullText` is used for full sync, flushes and line-ending changes. */
  didChange(uri: string, changes: Array<{ range: P.Range; text: string }> | null, fullText: () => string) {
    if (this.status !== "running" || !this.versions.has(uri)) return;
    const kind = this.syncKind();
    if (kind === 0) return;
    const version = (this.versions.get(uri) ?? 1) + 1;
    this.versions.set(uri, version);
    const contentChanges = kind === 2 && changes ? changes : [{ text: fullText() }];
    this.rpc.notify("textDocument/didChange", { textDocument: { uri, version }, contentChanges });
  }

  didSave(uri: string, text: string) {
    if (this.status !== "running" || !this.versions.has(uri)) return;
    const sync = this.capabilities.textDocumentSync;
    const save = typeof sync === "object" && sync ? sync.save : undefined;
    if (!save) return;
    const includeText = typeof save === "object" && save.includeText;
    this.rpc.notify("textDocument/didSave", { textDocument: { uri }, ...(includeText ? { text } : {}) });
  }

  didClose(uri: string) {
    if (!this.versions.delete(uri) || this.status !== "running") return;
    if (this.wantsOpenClose() || this.syncKind() > 0) this.rpc.notify("textDocument/didClose", { textDocument: { uri } });
  }

  version(uri: string) { return this.versions.get(uri) ?? 0; }

  /** Stop at any stage. During start this cancels; when running it sends
      shutdown and exit first, then ends the process group natively. */
  async stop(): Promise<void> {
    if (this.status === "stopped") return;
    if (this.status === "starting") {
      this.cancelled = true;
      if (this.nativeId !== null) await this.native.stop(this.nativeId).catch(() => {});
      return;
    }
    this.stopping = true;
    const wasRunning = this.status === "running";
    this.status = "stopping";
    this.hooks.onStatus?.();
    if (wasRunning && !this.exited) {
      try {
        await this.rpc.request("shutdown", undefined, { timeoutMs: 2_000 });
        this.rpc.notify("exit");
        await this.rpc.drain();
      } catch { /* the native stop ends it */ }
    }
    if (this.nativeId !== null) await this.native.stop(this.nativeId).catch(() => {});
    this.rpc.close();
    this.versions.clear();
    this.status = "stopped";
    this.hooks.onStatus?.();
  }
}
