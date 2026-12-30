/* Production Guard · where a command would run (Phase 10C).
 *
 * Reads only what Glyph already observes about a terminal: its session and PTY
 * generation, the staging scope that proves local or SSH, the folder its shell
 * reported, the prompt revision, and (for a local shell at a prompt) the
 * Kubernetes and Docker contexts its own configuration selects. Nothing here
 * runs a command, reads credentials or contacts a cluster or cloud. Context
 * names come from configuration files, so they are unverified: the cluster or
 * account behind a name is not checked until Phase 10D adds adapters. */

import { invoke } from "@tauri-apps/api/core";
import { homeDir } from "../fs";
import { getActiveTerminalLeafId, getSessionHandle, getTerminalContextSnapshot } from "../terminal/registry";
import { getTerminalStatus } from "../terminal/statusBarState";
import { parseTerminalContexts } from "../terminal/useTerminalContexts";
import type { ProtectionLocation } from "./policy";

export type TerminalEvidence = {
  leafId: number | null;
  ptyId: number | null;
  /** session:pty:generation. A reconnect or restart issues a new one. */
  scopeToken: string | null;
  /** The status bar's scope: changes when the shell enters or leaves SSH. */
  scopeKey: string | null;
  /** Increases at every new prompt, so a command run in between shows. */
  promptRevision: number | null;
  atPrompt: boolean;
  location: ProtectionLocation;
  /** The folder the shell reported. Over SSH, the remote shell's own report. */
  folder: string | null;
  /** The terminal's integration proved local or SSH, and the local folder. */
  verified: boolean;
  /** Why the location is not verified. */
  reason: string | null;
};

const unknownEvidence = (leafId: number | null, reason: string, extra: Partial<TerminalEvidence> = {}): TerminalEvidence => ({
  leafId, ptyId: null, scopeToken: null, scopeKey: null, promptRevision: null, atPrompt: false,
  location: { kind: "unknown", reason }, folder: null, verified: false, reason, ...extra,
});

/** Synchronous: the terminal as it is now. */
export function captureTerminalEvidence(leafId: number | null = getActiveTerminalLeafId()): TerminalEvidence {
  if (leafId === null) return unknownEvidence(null, "no terminal is selected");
  const handle = getSessionHandle(leafId);
  const ptyId = handle?.getPtyId() ?? null;
  if (!handle || ptyId === null) return unknownEvidence(leafId, "the terminal is not running");
  const status = getTerminalStatus(leafId);
  const scope = handle.getStagingScope();
  const base = {
    leafId, ptyId, scopeKey: status?.scopeKey ?? null, promptRevision: status?.promptRevision ?? null,
    atPrompt: status?.atPrompt === true,
  };
  if (!scope || scope.ptyId !== ptyId) {
    return unknownEvidence(leafId, "the terminal has not reported its folder and connection; shell integration may be missing", {
      ...base, folder: status?.cwd ?? null,
    });
  }
  const statusRemote = status?.scope === "remote" ? true : status?.scope === "local" ? false : null;
  if (statusRemote !== null && statusRemote !== scope.isRemote) {
    return unknownEvidence(leafId, "the terminal’s connection reports disagree", { ...base, scopeToken: scope.token, folder: null });
  }
  if (scope.isRemote) {
    if (!scope.host) return unknownEvidence(leafId, "the SSH host is unknown", { ...base, scopeToken: scope.token });
    return {
      ...base, scopeToken: scope.token, location: { kind: "ssh", host: scope.host },
      folder: status?.scope === "remote" ? status.cwd : null, verified: true, reason: null,
    };
  }
  return { ...base, scopeToken: scope.token, location: { kind: "local", folder: scope.cwd }, folder: scope.cwd, verified: true, reason: null };
}

export type ObservedContexts = {
  kubernetes: { context: string; namespace: string | null } | null;
  kubernetesReason: string | null;
  docker: { context: string } | null;
  dockerReason: string | null;
};

/* Docker uses its built-in "default" context (the local engine, unless
 * DOCKER_HOST is set, which the native reader reports separately) when no
 * context is selected or there is no configuration file. These are the
 * native reader's own messages; if they ever change, the context stays
 * unidentified, which is the cautious direction. */
const DOCKER_DEFAULT_REASONS = [
  "No Docker context is selected in this terminal's configuration.",
  "The terminal's Docker configuration file is not available.",
];

/** One read of the selected local terminal's declared contexts, the same one
 *  the status bar makes. A late answer after Enter, SSH, a fresh PTY or a
 *  folder change is discarded. */
export async function observeTerminalContexts(evidence: TerminalEvidence, want: { kubernetes: boolean; docker: boolean }): Promise<ObservedContexts> {
  const none = (reason: string): ObservedContexts => ({ kubernetes: null, kubernetesReason: want.kubernetes ? reason : null, docker: null, dockerReason: want.docker ? reason : null });
  if (!want.kubernetes && !want.docker) return none("");
  if (evidence.location.kind !== "local" || !evidence.verified) return none("Contexts are read only for a verified local terminal.");
  const capture = getTerminalContextSnapshot(evidence.leafId);
  if (!capture.available) return none(capture.reason);
  if (capture.leafId !== evidence.leafId || capture.cwd !== evidence.folder || capture.ptyId !== evidence.ptyId) return none("The terminal changed while Glyph was reading it.");
  const fingerprint = JSON.stringify(capture);
  let result: unknown;
  try {
    result = await invoke<unknown>("terminal_resolve_contexts", { request: {
      cwd: capture.cwd, kubeconfig: capture.kubeconfig, defaultKubeconfigPath: capture.defaultKubeconfigPath,
      dockerConfig: capture.dockerConfig, dockerContext: capture.dockerContext, dockerHost: capture.dockerHost,
      kubernetes: want.kubernetes, docker: want.docker,
    } });
  } catch {
    return none("Context configuration could not be read.");
  }
  const current = getTerminalContextSnapshot(evidence.leafId);
  if (!current.available || JSON.stringify(current) !== fingerprint) return none("The terminal changed while Glyph was reading it.");
  const parsed = parseTerminalContexts(result, want);
  const dockerDefault = want.docker && !parsed.docker && parsed.dockerReason !== null && DOCKER_DEFAULT_REASONS.includes(parsed.dockerReason);
  return {
    kubernetes: parsed.kubernetes ? { context: parsed.kubernetes.context, namespace: parsed.kubernetes.namespace } : null,
    kubernetesReason: parsed.kubernetes ? null : parsed.kubernetesReason ?? (want.kubernetes ? "No Kubernetes context could be read." : null),
    docker: parsed.docker ? { context: parsed.docker.context } : dockerDefault ? { context: "default" } : null,
    dockerReason: parsed.docker || dockerDefault ? null : parsed.dockerReason ?? (want.docker ? "No Docker context could be read." : null),
  };
}

let home: Promise<string | null> | null = null;

/** This computer's home folder, read once. */
export function localHome(): Promise<string | null> {
  home ??= homeDir().then((value) => typeof value === "string" && value.startsWith("/") ? value.replace(/\/+$/, "") || "/" : null).catch(() => null);
  return home;
}

/** For tests. */
export function resetLocalHomeForTests(): void {
  home = null;
}

/** At most this many paths go to guard_canonical_paths at once, and this
 *  many in one review; the rest count as paths Glyph cannot resolve. */
const CANONICAL_BATCH = 64;
export const CANONICAL_LIMIT = 256;

/** The canonical form of each absolute path from the native, read-only
 *  guard_canonical_paths (symbolic links, a `..` after one, macOS
 *  firmlinks): null where the system cannot resolve one, or the request
 *  fails. Only names are resolved; no file is opened. */
export async function canonicalLocalPaths(paths: readonly string[]): Promise<(string | null)[]> {
  const result: (string | null)[] = paths.map(() => null);
  const requests: Promise<void>[] = [];
  for (let start = 0; start < Math.min(paths.length, CANONICAL_LIMIT); start += CANONICAL_BATCH) {
    const batch = paths.slice(start, Math.min(start + CANONICAL_BATCH, CANONICAL_LIMIT));
    requests.push(invoke<unknown>("guard_canonical_paths", { paths: batch }).then((value) => {
      if (!Array.isArray(value) || value.length !== batch.length) return;
      value.forEach((item, index) => { if (typeof item === "string" && item.startsWith("/")) result[start + index] = item; });
    }, () => undefined));
  }
  await Promise.all(requests);
  return result;
}

/** The absolute path the system resolves, before any `..` is collapsed: a
 *  `..` after a link leaves the folder the link names, so the canonical form
 *  starts from this spelling. Null as for resolveLocalPath. */
export function rawLocalPath(base: string | null, path: string, homeFolder: string | null): string | null {
  let absolute: string;
  if (path === "~" || path.startsWith("~/")) {
    if (!homeFolder) return null;
    absolute = homeFolder + path.slice(1);
  } else if (path.startsWith("~")) {
    return null;
  } else if (path.startsWith("/")) {
    absolute = path;
  } else {
    if (!base || !base.startsWith("/")) return null;
    absolute = `${base}/${path}`;
  }
  return absolute.replace(/\/{2,}/g, "/");
}

/** An absolute, normalized local path, or null when it cannot be known:
 *  `~user`, a relative path without a base, or a home path without a home. */
export function resolveLocalPath(base: string | null, path: string, homeFolder: string | null): string | null {
  let absolute: string;
  if (path === "~" || path.startsWith("~/")) {
    if (!homeFolder) return null;
    absolute = homeFolder + path.slice(1);
  } else if (path.startsWith("~")) {
    return null;
  } else if (path.startsWith("/")) {
    absolute = path;
  } else {
    if (!base || !base.startsWith("/")) return null;
    absolute = `${base}/${path}`;
  }
  const parts: string[] = [];
  for (const part of absolute.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `/${parts.join("/")}`;
}
