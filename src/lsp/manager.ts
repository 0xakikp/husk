// Lifecycle for language servers: one client per (trusted root, adapter),
// started lazily when a matching local file opens, stopped when idle, and
// restarted after a crash with backoff (three tries in five minutes). Status
// is observable for Settings and the editor's status line.
//
// Roots are canonical (symlinks resolved natively). A file is served by the
// most specific trusted folder that contains it, so a worktree nested inside
// another trusted checkout gets its own server. Paths are translated between
// the editor's spelling (which may go through an alias such as macOS /tmp)
// and the canonical one the server sees.

import { CancelledError, LanguageClient, pathToUri, uriToPath, type NativeBridge } from "./client";
import {
  adapterForPath, allAdapters, serverEnabled, validateLanguageServerSettings,
  type LanguageServerSettings, type ServerAdapter,
} from "./registry";
import type * as P from "./protocol";

export type ServerState =
  | { kind: "starting" | "running" | "stopping" | "stopped" }
  | { kind: "error"; message: string }
  | { kind: "unavailable"; message: string };

export interface ServerStatus {
  key: string;
  root: string;
  adapter: ServerAdapter;
  state: ServerState;
  command: string | null;
  program: string | null;
  version: string | null;
  progress: string | null;
  /** The server's latest error or warning for the person (client.notice). */
  notice: { level: "error" | "warning"; text: string } | null;
  documents: number;
  startedAt: number | null;
  restarts: number;
}

/** Where a local file sits relative to trust, from the native side. */
export interface Placement {
  /** The canonical trusted folder serving it, or null when untrusted. */
  trustedRoot: string | null;
  /** The file's directory as the editor spells it, and canonically. */
  editorDir: string;
  canonicalDir: string | null;
}

export interface TrustService {
  /** Placement for each folder (canonical form and containing trusted root). */
  status(dirs: string[]): Promise<Array<{ canonical: string | null; trustedRoot: string | null }>>;
}

type Entry = {
  key: string;
  root: string;
  adapter: ServerAdapter;
  launch: { command: string; args: string[] } | null;
  client: LanguageClient | null;
  starting: Promise<LanguageClient | null> | null;
  idleTimer: ReturnType<typeof setTimeout> | null;
  restartTimer: ReturnType<typeof setTimeout> | null;
  crashes: number[];
  restarts: number;
  lastError: string | null;
  disposed: boolean;
  /** Stopped by the person: not started again until they restart it. */
  held: boolean;
  /** Editor-side spelling of the canonical root, for translating paths. */
  editorRoot: string;
};

export interface ManagerDeps {
  native: NativeBridge;
  trust: TrustService;
  resolve(commands: string[], root: string): Promise<Array<{ command: string; path: string | null }>>;
  settings(): LanguageServerSettings;
  onDiagnostics?(client: LanguageClient, params: P.PublishDiagnosticsParams): void;
  onApplyEdit?(client: LanguageClient, params: P.ApplyWorkspaceEditParams): Promise<P.ApplyWorkspaceEditResult>;
  /** A client reached running (first start or after a restart). */
  onReady?(client: LanguageClient): void;
  /** A client ended; its diagnostics must be cleared. */
  onEnded?(client: LanguageClient): void;
  onRefresh?(client: LanguageClient): void;
  now?(): number;
}

const CRASH_WINDOW_MS = 5 * 60_000;
const MAX_CRASHES = 3;
const PLACEMENT_TTL_MS = 30_000;

/** `path` is inside `root` (component-wise, no `..` escapes). Lexical only:
    the native side decides trust and the changeset command re-checks writes. */
export function isWithin(path: string, root: string): boolean {
  if (!path || !root) return false;
  const norm = (value: string) => value.replace(/\\/g, "/").replace(/\/+$/, "");
  const p = norm(path), r = norm(root);
  if (!r || p.split("/").some((part) => part === ".." || part === ".")) return false;
  return p === r || p.startsWith(`${r}/`);
}

function dirname(path: string): string {
  const index = path.replace(/\\/g, "/").lastIndexOf("/");
  return index <= 0 ? "/" : path.slice(0, index);
}

/** The editor's spelling of `canonicalRoot`, given one directory in both
    spellings; null when the relation cannot be derived. */
export function editorRootFor(editorDir: string, canonicalDir: string, canonicalRoot: string): string | null {
  if (!isWithin(canonicalDir, canonicalRoot)) return null;
  const relative = canonicalDir.slice(canonicalRoot.replace(/\/+$/, "").length);
  if (!relative) return editorDir;
  return editorDir.endsWith(relative) ? editorDir.slice(0, editorDir.length - relative.length) || "/" : null;
}

export function translate(path: string, from: string, to: string): string | null {
  if (!isWithin(path, from)) return null;
  const base = from.replace(/\/+$/, "");
  return `${to.replace(/\/+$/, "")}${path.slice(base.length)}`;
}

export class LanguageServerManager {
  private entries = new Map<string, Entry>();
  private listeners = new Set<() => void>();
  private resolved = new Map<string, { command: string; args: string[] } | null>();
  private placements = new Map<string, { at: number; value: Placement }>();
  private generation = 0;

  constructor(private deps: ManagerDeps) {}

  private now() { return this.deps.now?.() ?? Date.now(); }

  subscribe(listener: () => void): () => void { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; }
  private emit() { for (const listener of this.listeners) { try { listener(); } catch { /* listener bug */ } } }

  /** Bumped when the workspace, branch or worktree changes: edits computed
      before it are stale and must not be applied. */
  get editGeneration() { return this.generation; }
  invalidateEdits() { this.generation += 1; }

  /** Forget cached placements and command lookups (trust or Settings changed). */
  refresh() {
    this.placements.clear();
    this.resolved.clear();
    for (const entry of this.entries.values()) {
      if (!entry.client && entry.lastError) { entry.lastError = null; }
    }
    this.emit();
  }

  /** Where a local file sits relative to trust (cached briefly per folder). */
  async place(path: string): Promise<Placement> {
    const editorDir = dirname(path);
    const cached = this.placements.get(editorDir);
    if (cached && this.now() - cached.at < PLACEMENT_TTL_MS) return cached.value;
    const [status] = await this.deps.trust.status([editorDir]).catch(() => [{ canonical: null, trustedRoot: null }]);
    const value: Placement = { trustedRoot: status?.trustedRoot ?? null, editorDir, canonicalDir: status?.canonical ?? null };
    this.placements.set(editorDir, { at: this.now(), value });
    return value;
  }

  private async resolveLaunch(adapter: ServerAdapter, root: string): Promise<{ command: string; args: string[] } | null> {
    const key = `${root}\0${adapter.id}\0${JSON.stringify(adapter.launch)}`;
    if (this.resolved.has(key)) return this.resolved.get(key)!;
    const found = await this.deps.resolve(adapter.launch.map((candidate) => candidate.command), root).catch(() => []);
    const hit = adapter.launch.find((candidate) => found.find((result) => result.command === candidate.command)?.path);
    const launch = hit ? { command: hit.command, args: hit.args } : null;
    this.resolved.set(key, launch);
    return launch;
  }

  /** The command that would start `adapter` in `root`, or null when none
      of its executables is installed (cached until refresh()). */
  detect(adapter: ServerAdapter, root: string): Promise<{ command: string; args: string[] } | null> {
    return this.resolveLaunch(adapter, root);
  }

  adapterFor(path: string): ServerAdapter | null {
    const settings = validateLanguageServerSettings(this.deps.settings());
    const adapter = adapterForPath(path, allAdapters(settings));
    return adapter && serverEnabled(adapter, settings) ? adapter : null;
  }

  /** Why a file would or would not get a language server, without starting one. */
  async eligibility(path: string, remote: boolean): Promise<{ adapter: ServerAdapter | null; placement: Placement | null; reason: string | null }> {
    const settings = validateLanguageServerSettings(this.deps.settings());
    const adapter = adapterForPath(path, allAdapters(settings));
    if (!adapter) return { adapter: null, placement: null, reason: "No language server is registered for this file type." };
    if (!serverEnabled(adapter, settings)) return { adapter, placement: null, reason: `${adapter.name} is switched off in Settings.` };
    if (remote) return { adapter, placement: null, reason: "Files on a remote host never use a local language server." };
    const placement = await this.place(path);
    if (!placement.trustedRoot) return { adapter, placement, reason: "This folder is not trusted for language servers." };
    return { adapter, placement, reason: null };
  }

  keyOf(root: string, adapterId: string) { return `${root}\0${adapterId}`; }
  keyFor(client: LanguageClient) { return this.keyOf(client.root, client.adapter.id); }

  /** The running client for a local document, starting one if eligible. */
  async clientFor(path: string, remote: boolean): Promise<LanguageClient | null> {
    const { adapter, placement, reason } = await this.eligibility(path, remote);
    if (!adapter || !placement?.trustedRoot || reason) return null;
    const editorRoot = placement.canonicalDir
      ? editorRootFor(placement.editorDir, placement.canonicalDir, placement.trustedRoot) ?? placement.trustedRoot
      : placement.trustedRoot;
    return this.ensure(placement.trustedRoot, adapter, editorRoot);
  }

  /** Start or reuse the client for (root, adapter). Concurrent callers share
      one start: the entry is claimed before anything is awaited. */
  ensure(root: string, adapter: ServerAdapter, editorRoot = root): Promise<LanguageClient | null> {
    const key = this.keyOf(root, adapter.id);
    let entry = this.entries.get(key);
    if (entry?.client?.status === "running") { this.retain(entry); return Promise.resolve(entry.client); }
    if (entry?.starting) return entry.starting;
    if (entry?.held) return Promise.resolve(null);
    if (entry && this.recentCrashes(entry) >= MAX_CRASHES) return Promise.resolve(null);
    if (entry && !entry.client && entry.lastError) return Promise.resolve(null);
    if (!entry) {
      entry = {
        key, root, adapter, launch: null, client: null, starting: null, idleTimer: null, restartTimer: null,
        crashes: [], restarts: 0, lastError: null, disposed: false, held: false, editorRoot,
      };
      this.entries.set(key, entry);
    }
    entry.adapter = adapter;
    entry.disposed = false;
    const claimed = entry;
    claimed.starting = this.launch(claimed).finally(() => { claimed.starting = null; this.emit(); });
    this.emit();
    return claimed.starting;
  }

  private recentCrashes(entry: Entry) {
    return entry.crashes.filter((t) => this.now() - t < CRASH_WINDOW_MS).length;
  }

  private async launch(entry: Entry): Promise<LanguageClient | null> {
    const launch = await this.resolveLaunch(entry.adapter, entry.root);
    if (entry.disposed) return null;
    if (!launch) {
      entry.lastError = `${entry.adapter.launch.map((candidate) => candidate.command).join(" or ")} not found on PATH`;
      return null;
    }
    entry.launch = launch;
    const client: LanguageClient = new LanguageClient(entry.adapter, entry.root, launch.command, launch.args, this.deps.native, {
      onStatus: () => this.emit(),
      onDiagnostics: (params) => {
        const path = params && typeof params.uri === "string" ? uriToPath(params.uri) : null;
        if (path && isWithin(path, entry.root) && entry.client === client) this.deps.onDiagnostics?.(client, params);
      },
      onApplyEdit: (params) => this.deps.onApplyEdit
        ? this.deps.onApplyEdit(client, params)
        : Promise.resolve({ applied: false, failureReason: "Glyph applies server edits only after review." }),
      onRefresh: () => this.deps.onRefresh?.(client),
      onExit: ({ expected }) => {
        this.deps.onEnded?.(client);
        if (expected || entry.disposed || entry.client !== client) return;
        entry.crashes = [...entry.crashes.filter((t) => this.now() - t < CRASH_WINDOW_MS), this.now()];
        entry.lastError = client.error;
        if (entry.crashes.length < MAX_CRASHES) {
          const delay = 1_000 * 2 ** (entry.crashes.length - 1);
          entry.restartTimer = setTimeout(() => {
            entry.restartTimer = null;
            if (entry.disposed || entry.client !== client) return;
            entry.restarts += 1;
            entry.client = null;
            entry.lastError = null;
            void this.ensure(entry.root, entry.adapter, entry.editorRoot);
          }, delay);
        }
        this.emit();
      },
    });
    entry.client = client;
    try {
      await client.start();
      if (entry.disposed) { await client.stop(); return null; }
      entry.lastError = null;
      this.retain(entry);
      this.deps.onReady?.(client);
      return client;
    } catch (error) {
      if (!(error instanceof CancelledError)) entry.lastError = client.error ?? (error instanceof Error ? error.message : String(error));
      return null;
    }
  }

  /** A document opened: cancel any idle stop. */
  retain(entry: Entry | string) {
    const e = typeof entry === "string" ? this.entries.get(entry) : entry;
    if (e?.idleTimer) { clearTimeout(e.idleTimer); e.idleTimer = null; }
  }

  /** A document closed: stop the server once idle, if Settings say so. */
  release(key: string) {
    const entry = this.entries.get(key);
    if (!entry?.client || entry.client.openDocuments.size > 0) return;
    if (entry.idleTimer) clearTimeout(entry.idleTimer);
    const minutes = validateLanguageServerSettings(this.deps.settings()).idleMinutes;
    if (minutes > 0) entry.idleTimer = setTimeout(() => { void this.stop(entry.key, "idle"); }, minutes * 60_000);
  }

  clientByKey(key: string): LanguageClient | null {
    const client = this.entries.get(key)?.client;
    return client?.status === "running" ? client : null;
  }

  /** Editor path → the server's canonical path, and back. */
  toServerPath(key: string, editorPath: string): string {
    const entry = this.entries.get(key);
    return entry ? translate(editorPath, entry.editorRoot, entry.root) ?? editorPath : editorPath;
  }
  toEditorPath(key: string, serverPath: string): string {
    const entry = this.entries.get(key);
    return entry ? translate(serverPath, entry.root, entry.editorRoot) ?? serverPath : serverPath;
  }
  serverUri(key: string, editorPath: string): string { return pathToUri(this.toServerPath(key, editorPath)); }
  editorRoot(key: string): string | null { return this.entries.get(key)?.editorRoot ?? null; }

  /** Stop a server. `user` keeps it stopped until restart(); `idle`,
      `settings` and `trust` let the next matching file start it again. */
  async stop(key: string, reason: "user" | "idle" | "settings" | "trust" = "user") {
    const entry = this.entries.get(key);
    if (!entry) return;
    entry.disposed = true;
    if (reason === "user") entry.held = true;
    if (entry.idleTimer) { clearTimeout(entry.idleTimer); entry.idleTimer = null; }
    if (entry.restartTimer) { clearTimeout(entry.restartTimer); entry.restartTimer = null; }
    const client = entry.client;
    await client?.stop();
    if (client) this.deps.onEnded?.(client);
    this.emit();
  }

  /** Stop, then start again with a clean crash record. */
  dismissNotice(key: string) {
    this.entries.get(key)?.client?.dismissNotice();
  }

  async restart(key: string) {
    const entry = this.entries.get(key);
    if (!entry) return;
    await this.stop(key, "settings");
    entry.held = false;
    entry.crashes = [];
    entry.lastError = null;
    entry.client = null;
    entry.restarts += 1;
    this.resolved.clear();
    await this.ensure(entry.root, entry.adapter, entry.editorRoot);
  }

  /** Stop everything under a folder (trust withdrawn). */
  async stopWithin(root: string) {
    await Promise.all([...this.entries.values()].filter((e) => isWithin(e.root, root)).map((e) => this.stop(e.key, "trust")));
    this.refresh();
  }

  async stopAll() { await Promise.all([...this.entries.keys()].map((key) => this.stop(key, "settings"))); }

  /** Settings changed: stop servers that are now switched off, removed or
      launched differently. Matching files start the new setup lazily. */
  async applySettings() {
    const settings = validateLanguageServerSettings(this.deps.settings());
    const adapters = allAdapters(settings);
    await Promise.all([...this.entries.values()].map(async (entry) => {
      const now = adapters.find((adapter) => adapter.id === entry.adapter.id);
      const changed = !now || !serverEnabled(now, settings) || JSON.stringify(now.launch) !== JSON.stringify(entry.adapter.launch);
      if (!changed) return;
      await this.stop(entry.key, "settings");
      if (!now) this.entries.delete(entry.key);
      else { entry.adapter = now; entry.lastError = null; entry.crashes = []; }
    }));
    this.refresh();
  }

  statuses(): ServerStatus[] {
    return [...this.entries.values()].map((entry) => {
      const client = entry.client;
      const state: ServerState = !client
        ? entry.lastError ? { kind: "unavailable", message: entry.lastError } : { kind: entry.starting ? "starting" : "stopped" }
        : client.status === "error" ? { kind: "error", message: client.error ?? entry.lastError ?? "Failed" }
        : { kind: client.status };
      return {
        key: entry.key, root: entry.root, adapter: entry.adapter, state, command: entry.launch?.command ?? null,
        program: client?.program ?? null, version: client?.serverInfo?.version ?? null, progress: client?.progress ?? null, notice: client?.notice ?? null,
        documents: client?.openDocuments.size ?? 0, startedAt: client?.status === "running" ? client.startedAt : null, restarts: entry.restarts,
      };
    });
  }

  statusFor(key: string): ServerStatus | null {
    return this.statuses().find((status) => status.key === key) ?? null;
  }

  runningClients(root?: string): LanguageClient[] {
    return [...this.entries.values()].flatMap((e) => (e.client?.status === "running" && (!root || e.root === root) ? [e.client] : []));
  }
}
