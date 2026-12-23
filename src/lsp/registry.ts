// Language-server registry (Phase 10A §17). Data, not code: each adapter says
// which files it serves, how to launch it and how to install it by hand. The
// built-in list is `servers.json`, which the native side also reads as its
// executable allow-list, so the two cannot drift apart.
//
// Glyph never downloads or installs a server. It finds what is on PATH (or a
// path the person configured) and starts it lazily in a trusted local folder.
// Custom servers from Settings use the same shape.
//
// `verification` is earned, not declared: an adapter is "verified" only after
// a real integration run against an isolated fixture, recorded in VERIFIED
// below and in PHASE10A §17. Detection or configuration never upgrades one.

import manifest from "./servers.json";

export type Verification = "verified" | "experimental" | "unverified";

export interface LaunchCandidate { command: string; args: string[] }

export interface ServerAdapter {
  id: string;
  name: string;
  /** Monaco language ids this server serves. */
  languages: string[];
  /** Lower-case extensions (no dot) and exact file names that map to it. */
  extensions: string[];
  fileNames?: string[];
  /** Executables tried in order with their own arguments; the first found wins. */
  launch: LaunchCandidate[];
  /** Files that mark a project root for this server (informational). */
  rootMarkers?: string[];
  install: string;
  homepage: string;
  license: string;
  /** Shown beside the name, e.g. runtime requirements or what it executes. */
  note?: string;
  /** Off until switched on (the editor's own support is used meanwhile). */
  defaultEnabled?: boolean;
  custom?: boolean;
}

type ManifestServer = Omit<ServerAdapter, "custom" | "launch"> & { launch: Array<{ command: string; args?: string[] }> };

export const BUILTIN_ADAPTERS: ServerAdapter[] = (manifest.servers as ManifestServer[]).map((server) => ({
  ...server,
  launch: server.launch.map((candidate) => ({ command: candidate.command, args: candidate.args ?? [] })),
}));

export interface VerificationRecord {
  level: Exclude<Verification, "unverified">;
  /** The server and version the run used, as people would install it. */
  server: string;
  date: string;
  /** For "experimental": what did not work, in a person's words. */
  gaps?: string;
}

/** Real integration results (PHASE10A §17): the only way an adapter becomes
    "verified" (every listed feature passed against the real server) or
    "experimental" (it ran, with gaps that §17 records). */
export const VERIFIED: Partial<Record<string, VerificationRecord>> = {
  typescript: {
    level: "verified", date: "2026-12-23",
    server: "typescript-language-server 6.1.0 with TypeScript 6.0.3, and TypeScript 7.1.2 (tsc --lsp)",
  },
  python: { level: "verified", date: "2026-12-23", server: "Pyright 1.1.414 (pyright-langserver)" },
  gopls: { level: "verified", date: "2026-12-23", server: "gopls v0.23.0 with Go 1.26" },
  "rust-analyzer": { level: "verified", date: "2026-12-23", server: "rust-analyzer 0.3.3162" },
  clangd: { level: "verified", date: "2026-12-23", server: "Apple clangd 21.0.0, C project with compile_commands.json" },
  kotlin: {
    level: "experimental", date: "2026-12-23", server: "JetBrains Kotlin LSP 271.4960.0 (Alpha)",
    gaps: "Everything worked in a Maven project with mvn on PATH. Without a Gradle or Maven import it offers only symbols, formatting and code actions. Gradle projects were not tested",
  },
};

export function adapterVerification(adapter: ServerAdapter): Verification {
  return adapter.custom ? "unverified" : VERIFIED[adapter.id]?.level ?? "unverified";
}

export function verificationRecord(adapter: ServerAdapter): VerificationRecord | null {
  return adapter.custom ? null : VERIFIED[adapter.id] ?? null;
}

export interface ServerOverride {
  /** Use or skip this server everywhere (still lazy and trust-gated). */
  enabled?: boolean;
  /** An absolute path or a different executable name; needs native approval. */
  command?: string;
  args?: string[];
}

export interface CustomServer {
  id: string;
  name: string;
  extensions: string[];
  command: string;
  args: string[];
}

export interface LanguageServerSettings {
  overrides: Record<string, ServerOverride>;
  custom: CustomServer[];
  /** Stop a server this many minutes after its last open file closes. 0 = never. */
  idleMinutes: number;
}

export const DEFAULT_LANGUAGE_SERVER_SETTINGS: LanguageServerSettings = { overrides: {}, custom: [], idleMinutes: 10 };

function strings(value: unknown, max: number, limit = 256): string[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  return value.every((item) => typeof item === "string" && item.length <= limit && !item.includes("\0")) ? value as string[] : null;
}

const ID = /^[a-z0-9][a-z0-9-]{0,40}$/;

function command(value: unknown): string | null {
  return typeof value === "string" && value.trim() && value.length <= 1024 && !/[\0\r\n]/.test(value) ? value.trim() : null;
}

/** Validate the stored `languageServers` preference field by field. */
export function validateLanguageServerSettings(value: unknown): LanguageServerSettings {
  const result: LanguageServerSettings = { overrides: {}, custom: [], idleMinutes: DEFAULT_LANGUAGE_SERVER_SETTINGS.idleMinutes };
  if (!value || typeof value !== "object" || Array.isArray(value)) return result;
  const record = value as Record<string, unknown>;
  const builtin = new Set(BUILTIN_ADAPTERS.map((a) => a.id));
  const overrides = record.overrides;
  if (overrides && typeof overrides === "object" && !Array.isArray(overrides)) {
    for (const [id, raw] of Object.entries(overrides as Record<string, unknown>).slice(0, 128)) {
      if (!builtin.has(id) || !raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const o = raw as Record<string, unknown>;
      const entry: ServerOverride = {};
      if (typeof o.enabled === "boolean") entry.enabled = o.enabled;
      const cmd = command(o.command);
      if (cmd) entry.command = cmd;
      const args = strings(o.args, 64, 4096);
      if (args) entry.args = args;
      if (Object.keys(entry).length) result.overrides[id] = entry;
    }
  }
  if (Array.isArray(record.custom)) {
    const ids = new Set(builtin);
    for (const raw of record.custom.slice(0, 32)) {
      if (!raw || typeof raw !== "object") continue;
      const c = raw as Record<string, unknown>;
      const extensions = strings(c.extensions, 32, 32)?.map((e) => e.replace(/^\./, "").toLowerCase()).filter((e) => /^[a-z0-9+_-]{1,31}$/.test(e));
      const args = strings(c.args, 64, 4096);
      const cmd = command(c.command);
      if (typeof c.id !== "string" || !ID.test(c.id) || ids.has(c.id)) continue;
      if (typeof c.name !== "string" || !c.name.trim() || c.name.length > 80) continue;
      if (!cmd || !extensions?.length || !args) continue;
      ids.add(c.id);
      result.custom.push({ id: c.id, name: c.name.trim(), extensions, command: cmd, args });
    }
  }
  if (typeof record.idleMinutes === "number" && Number.isFinite(record.idleMinutes)) {
    result.idleMinutes = Math.max(0, Math.min(240, Math.round(record.idleMinutes)));
  }
  return result;
}

/** Every adapter: built-ins with overrides applied, then custom servers. */
export function allAdapters(settings: LanguageServerSettings): ServerAdapter[] {
  const builtins = BUILTIN_ADAPTERS.map((adapter) => {
    const override = settings.overrides[adapter.id];
    if (!override?.command && !override?.args) return adapter;
    const first = adapter.launch[0];
    return { ...adapter, launch: [{ command: override.command ?? first.command, args: override.args ?? first.args }] };
  });
  const custom: ServerAdapter[] = settings.custom.map((server) => ({
    id: server.id, name: server.name, languages: [], extensions: server.extensions, launch: [{ command: server.command, args: server.args }],
    install: "Configured in Settings", homepage: "", license: "", custom: true,
  }));
  return [...builtins, ...custom];
}

/** The adapter for a file path: exact file name first, then extension.
    Custom servers win over built-ins for the extensions they claim. */
export function adapterForPath(path: string, adapters: ServerAdapter[]): ServerAdapter | null {
  const name = path.split(/[\\/]/).pop() ?? path;
  const extension = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  const ordered = [...adapters.filter((a) => a.custom), ...adapters.filter((a) => !a.custom)];
  return ordered.find((a) => a.fileNames?.includes(name))
    ?? (extension ? ordered.find((a) => a.extensions.includes(extension)) : undefined)
    ?? (/^(Dockerfile|Containerfile)\./.test(name) ? ordered.find((a) => a.id === "dockerfile") : undefined)
    ?? null;
}

export function serverEnabled(adapter: ServerAdapter, settings: LanguageServerSettings): boolean {
  const override = settings.overrides[adapter.id]?.enabled;
  return override ?? adapter.defaultEnabled ?? true;
}

/** The LSP languageId for a path; servers key behaviour on it. */
export function languageIdFor(path: string, monacoLanguage: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  const extension = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  if (extension === "tsx") return "typescriptreact";
  if (extension === "jsx") return "javascriptreact";
  if (extension === "jsonc") return "jsonc";
  if (extension === "hcl") return "hcl";
  if (["tf", "tfvars"].includes(extension)) return extension === "tf" ? "terraform" : "terraform-vars";
  if (monacoLanguage === "shell") return "shellscript";
  if (monacoLanguage === "objective-c" && extension === "mm") return "objective-cpp";
  if (monacoLanguage === "gomod") return "go.mod";
  if (monacoLanguage === "gowork") return "go.work";
  return monacoLanguage;
}
