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
import { getTerminalContextSnapshot } from "../terminal/registry";
import { parseTerminalContexts, type AwsTerminalContext, type AzureTerminalContext, type GcloudTerminalContext, type OciTerminalContext, type TerraformTerminalContext } from "../terminal/useTerminalContexts";
import type { TerminalEvidence } from "./terminalEvidence";

export { captureTerminalEvidence, type TerminalEvidence } from "./terminalEvidence";

export type ObservedContexts = {
  kubernetes: { context: string; namespace: string | null } | null;
  kubernetesReason: string | null;
  docker: { context: string } | null;
  dockerReason: string | null;
  /** The terminal's cloud and Terraform selections, as the Context Bar reads
   *  them (PHASE10D §1): names from the shell and local configuration. */
  aws?: AwsTerminalContext | null;
  gcloud?: GcloudTerminalContext | null;
  azure?: AzureTerminalContext | null;
  oci?: OciTerminalContext | null;
  terraform?: TerraformTerminalContext | null;
  /** Why a wanted selection is missing. */
  cloudReason?: string | null;
  /** What the terminal exports that selects an AWS profile, as the shell
   *  reported it: each variable on its own, and whether access keys are
   *  set, which win over both. Absent when the terminal was not read. */
  awsShell?: { profile: string | null; defaultProfile: string | null; keys: boolean } | null;
  /** Whether the terminal exports DOCKER_HOST, from the fingerprinted
   *  snapshot; absent when the read was refused or discarded. */
  dockerHost?: boolean;
};

export type ContextWants = { kubernetes: boolean; docker: boolean; aws?: boolean; gcloud?: boolean; azure?: boolean; oci?: boolean; terraform?: boolean };
const CLOUD_TOOLS = ["aws", "gcloud", "azure", "oci", "terraform"] as const;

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
export async function observeTerminalContexts(evidence: TerminalEvidence, want: ContextWants): Promise<ObservedContexts> {
  const wantsCloud = CLOUD_TOOLS.some((tool) => want[tool] === true);
  const none = (reason: string): ObservedContexts => ({
    kubernetes: null, kubernetesReason: want.kubernetes ? reason : null, docker: null, dockerReason: want.docker ? reason : null,
    ...(wantsCloud ? { aws: null, gcloud: null, azure: null, oci: null, terraform: null, cloudReason: reason } : {}),
  });
  if (!want.kubernetes && !want.docker && !wantsCloud) return none("");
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
      home: capture.home, awsProfile: capture.awsProfile, awsDefaultProfile: capture.awsDefaultProfile, awsConfigFile: capture.awsConfigFile, awsRegion: capture.awsRegion,
      awsEnvironmentCredentials: capture.awsEnvironmentCredentials, gcloudConfig: capture.gcloudConfig,
      gcloudConfiguration: capture.gcloudConfiguration, gcloudProject: capture.gcloudProject,
      terraformWorkspace: capture.terraformWorkspace, terraformDataDir: capture.terraformDataDir,
      azureConfigDir: capture.azureConfigDir, ociProfile: capture.ociProfile, ociConfigFile: capture.ociConfigFile,
      aws: want.aws === true, gcloud: want.gcloud === true, terraform: want.terraform === true, azure: want.azure === true, oci: want.oci === true,
    } });
  } catch {
    return none("Context configuration could not be read.");
  }
  const current = getTerminalContextSnapshot(evidence.leafId);
  if (!current.available || JSON.stringify(current) !== fingerprint) return none("The terminal changed while Glyph was reading it.");
  const parsed = parseTerminalContexts(result, { kubernetes: want.kubernetes, docker: want.docker, aws: want.aws === true, gcloud: want.gcloud === true, terraform: want.terraform === true, azure: want.azure === true, oci: want.oci === true });
  const dockerDefault = want.docker && !parsed.docker && parsed.dockerReason !== null && DOCKER_DEFAULT_REASONS.includes(parsed.dockerReason);
  return {
    kubernetes: parsed.kubernetes ? { context: parsed.kubernetes.context, namespace: parsed.kubernetes.namespace } : null,
    kubernetesReason: parsed.kubernetes ? null : parsed.kubernetesReason ?? (want.kubernetes ? "No Kubernetes context could be read." : null),
    docker: parsed.docker ? { context: parsed.docker.context } : dockerDefault ? { context: "default" } : null,
    dockerReason: parsed.docker || dockerDefault ? null : parsed.dockerReason ?? (want.docker ? "No Docker context could be read." : null),
    ...(want.docker ? { dockerHost: capture.dockerHost } : {}),
    ...(wantsCloud ? {
      aws: parsed.aws ?? null, gcloud: parsed.gcloud ?? null, azure: parsed.azure ?? null, oci: parsed.oci ?? null, terraform: parsed.terraform ?? null,
      awsShell: want.aws ? { profile: capture.awsProfile, defaultProfile: capture.awsDefaultProfile, keys: capture.awsEnvironmentCredentials } : null,
      cloudReason: CLOUD_TOOLS.map((tool) => (want[tool] && !parsed[tool] ? parsed[`${tool}Reason`] ?? null : null)).find((reason) => reason) ?? null,
    } : {}),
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
