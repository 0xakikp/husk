import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getTerminalContextSnapshot } from "./registry";
import type { TerminalStatusSnapshot } from "./statusBarState";

/* Version 2 labels: what a local terminal's configuration selects, read from
   local files at the prompt. Configured never means signed in or connected. */
export type AwsTerminalContext = {
  profile: string; profileSource: "shell" | "default"; profileFound: boolean;
  region: string | null; regionSource: "shell" | "config" | null;
  account: string | null; environmentCredentials: boolean;
};
export type GcloudTerminalContext = {
  configuration: string; configurationSource: "shell" | "config" | "default";
  project: string | null; projectSource: "shell" | "config" | null; region: string | null;
};
export type TerraformTerminalContext = { workspace: string; source: "shell" | "config" | "default" };
export type AzureTerminalContext = { subscription: string; subscriptionId: string | null; source: "config" };
export type OciTerminalContext = { profile: string; profileSource: "shell" | "default"; region: string | null };
export type PythonTerminalContext = { conda: string | null; virtualEnvironment: string | null };

export type TerminalContexts = Readonly<{
  kubernetes: { context: string; namespace: string | null; source: "config" } | null;
  docker: { context: string; source: "config" | "shell" } | null;
  kubernetesReason: string | null;
  dockerReason: string | null;
  // Optional, so results built before version 2 still type-check.
  aws?: AwsTerminalContext | null;
  awsReason?: string | null;
  gcloud?: GcloudTerminalContext | null;
  gcloudReason?: string | null;
  terraform?: TerraformTerminalContext | null;
  terraformReason?: string | null;
  azure?: AzureTerminalContext | null;
  azureReason?: string | null;
  oci?: OciTerminalContext | null;
  ociReason?: string | null;
  python?: PythonTerminalContext | null;
}>;

export type TerminalContextRequest = {
  kubernetes: boolean; docker: boolean;
  aws?: boolean; gcloud?: boolean; terraform?: boolean; azure?: boolean; oci?: boolean; python?: boolean;
};
const NATIVE_TOOLS = ["aws", "gcloud", "terraform", "azure", "oci"] as const;

const unavailable = (reason: string): TerminalContexts => ({
  kubernetes: null, docker: null, kubernetesReason: reason, dockerReason: reason,
  aws: null, awsReason: reason, gcloud: null, gcloudReason: reason, terraform: null, terraformReason: reason,
  azure: null, azureReason: reason, oci: null, ociReason: reason, python: null,
});
const windowHidden = () => document.visibilityState === "hidden";
const safeText = (value: unknown): value is string => typeof value === "string"
  && value.trim().length > 0 && new TextEncoder().encode(value).byteLength <= 512
  && !/[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(value);
const optionalText = (value: unknown): value is string | null => value === null || safeText(value);
const oneOf = <T extends string>(value: unknown, allowed: readonly T[]): value is T => allowed.includes(value as T);

function parseAws(value: unknown): AwsTerminalContext | null {
  const v = value as Partial<AwsTerminalContext> | null;
  if (!v || !safeText(v.profile) || !oneOf(v.profileSource, ["shell", "default"] as const) || typeof v.profileFound !== "boolean"
    || !optionalText(v.region) || (v.region === null ? v.regionSource !== null : !oneOf(v.regionSource, ["shell", "config"] as const))
    || !(v.account === null || (typeof v.account === "string" && /^\d{12}$/.test(v.account)))
    || typeof v.environmentCredentials !== "boolean" || (v.environmentCredentials && v.account !== null)) return null;
  return { profile: v.profile, profileSource: v.profileSource, profileFound: v.profileFound, region: v.region, regionSource: v.regionSource ?? null, account: v.account, environmentCredentials: v.environmentCredentials };
}
function parseGcloud(value: unknown): GcloudTerminalContext | null {
  const v = value as Partial<GcloudTerminalContext> | null;
  if (!v || !safeText(v.configuration) || !/^[a-z][-a-z0-9]{0,63}$/.test(v.configuration)
    || !oneOf(v.configurationSource, ["shell", "config", "default"] as const) || !optionalText(v.project)
    || (v.project === null ? v.projectSource !== null : !oneOf(v.projectSource, ["shell", "config"] as const)) || !optionalText(v.region)) return null;
  return { configuration: v.configuration, configurationSource: v.configurationSource, project: v.project, projectSource: v.projectSource ?? null, region: v.region };
}
function parseTerraform(value: unknown): TerraformTerminalContext | null {
  const v = value as Partial<TerraformTerminalContext> | null;
  return v && safeText(v.workspace) && oneOf(v.source, ["shell", "config", "default"] as const) ? { workspace: v.workspace, source: v.source } : null;
}
function parseAzure(value: unknown): AzureTerminalContext | null {
  const v = value as Partial<AzureTerminalContext> | null;
  return v && safeText(v.subscription) && optionalText(v.subscriptionId) && v.source === "config"
    ? { subscription: v.subscription, subscriptionId: v.subscriptionId, source: "config" } : null;
}
function parseOci(value: unknown): OciTerminalContext | null {
  const v = value as Partial<OciTerminalContext> | null;
  return v && safeText(v.profile) && oneOf(v.profileSource, ["shell", "default"] as const) && optionalText(v.region)
    ? { profile: v.profile, profileSource: v.profileSource, region: v.region } : null;
}

/** The shell's own Python selection: Conda's environment name, and a
 * virtualenv's folder name, with its parent when the name alone is generic. */
export function pythonContext(conda: string | null, virtualEnvironment: string | null): PythonTerminalContext | null {
  const parts = (virtualEnvironment ?? "").split(/[\\/]+/).filter(Boolean);
  const name = parts[parts.length - 1] ?? "";
  const label = /^\.?(?:venv|env|virtualenv)$/i.test(name) && parts.length > 1 ? `${parts[parts.length - 2]}/${name}` : name;
  const result = { conda: safeText(conda) ? conda : null, virtualEnvironment: safeText(label) ? label : null };
  return result.conda || result.virtualEnvironment ? result : null;
}

/** Validate the native boundary and discard all unrequested/unrecognized data. */
export function parseTerminalContexts(value: unknown, enabled: TerminalContextRequest): TerminalContexts {
  if (!value || typeof value !== "object") return unavailable("Context configuration could not be read.");
  const record = value as Record<string, unknown> & Partial<TerminalContexts>;
  const kube = record.kubernetes;
  const docker = record.docker;
  const reason = (key: string) => safeText(record[key]) ? record[key] as string : null;
  const tool = <T,>(name: (typeof NATIVE_TOOLS)[number], parse: (value: unknown) => T | null) =>
    enabled[name] && record[name] ? parse(record[name]) : null;
  return {
    kubernetes: enabled.kubernetes && kube?.source === "config" && safeText(kube.context)
      && (kube.namespace === null || safeText(kube.namespace))
      ? { context: kube.context, namespace: kube.namespace, source: "config" } : null,
    docker: enabled.docker && docker && (docker.source === "config" || docker.source === "shell") && safeText(docker.context)
      ? { context: docker.context, source: docker.source } : null,
    kubernetesReason: safeText(record.kubernetesReason) ? record.kubernetesReason : null,
    dockerReason: safeText(record.dockerReason) ? record.dockerReason : null,
    aws: tool("aws", parseAws), awsReason: enabled.aws ? reason("awsReason") : null,
    gcloud: tool("gcloud", parseGcloud), gcloudReason: enabled.gcloud ? reason("gcloudReason") : null,
    terraform: tool("terraform", parseTerraform), terraformReason: enabled.terraform ? reason("terraformReason") : null,
    azure: tool("azure", parseAzure), azureReason: enabled.azure ? reason("azureReason") : null,
    oci: tool("oci", parseOci), ociReason: enabled.oci ? reason("ociReason") : null,
    python: null,
  };
}

/** Read only the focused local shell's declared configuration. No executable,
 * inherited app environment, credential helper, account or daemon is queried.
 * Polling is bounded to one request at a time while the window is visible and
 * the terminal is at a prompt. A new prompt re-reads the reported paths. */
export function useTerminalContexts(
  snapshot: TerminalStatusSnapshot | null,
  connected: boolean,
  enabled: TerminalContextRequest,
): TerminalContexts {
  const flags = [enabled.kubernetes, enabled.docker, ...NATIVE_TOOLS.map((tool) => Boolean(enabled[tool])), Boolean(enabled.python)];
  const eligible = connected && snapshot?.scope === "local" && snapshot.atPrompt
    && !snapshot.command && snapshot.startedAt === null && Boolean(snapshot.cwd)
    && flags.some(Boolean);
  const key = eligible ? JSON.stringify([
    snapshot!.leafId, snapshot!.scopeKey, snapshot!.cwd, snapshot!.promptRevision, ...flags,
  ]) : "";
  const [resolved, setResolved] = useState<{ key: string; result: TerminalContexts } | null>(null);
  const pending = useRef(false);
  const visibilityRevision = useRef(0);

  useEffect(() => {
    if (!key || !snapshot) { setResolved(null); return; }
    const leafId = snapshot.leafId;
    const cwd = snapshot.cwd;
    let cancelled = false;
    const refresh = async () => {
      if (cancelled || pending.current || windowHidden()) return;
      const capture = getTerminalContextSnapshot(leafId);
      if (!capture.available || capture.leafId !== leafId || capture.cwd !== cwd) {
        setResolved({ key, result: unavailable(capture.available ? "The terminal folder changed." : capture.reason) });
        return;
      }
      const fingerprint = JSON.stringify(capture);
      const visibility = visibilityRevision.current;
      pending.current = true;
      try {
        // Python labels come from the shell itself, so they alone need no native read.
        const native = enabled.kubernetes || enabled.docker || NATIVE_TOOLS.some((tool) => enabled[tool]);
        const result = !native ? {} : await invoke<unknown>("terminal_resolve_contexts", { request: {
          cwd: capture.cwd, kubeconfig: capture.kubeconfig, defaultKubeconfigPath: capture.defaultKubeconfigPath,
          dockerConfig: capture.dockerConfig, dockerContext: capture.dockerContext, dockerHost: capture.dockerHost,
          kubernetes: enabled.kubernetes, docker: enabled.docker,
          home: capture.home, awsProfile: capture.awsProfile, awsDefaultProfile: capture.awsDefaultProfile, awsConfigFile: capture.awsConfigFile, awsRegion: capture.awsRegion,
          awsEnvironmentCredentials: capture.awsEnvironmentCredentials, gcloudConfig: capture.gcloudConfig,
          gcloudConfiguration: capture.gcloudConfiguration, gcloudProject: capture.gcloudProject,
          terraformWorkspace: capture.terraformWorkspace, terraformDataDir: capture.terraformDataDir,
          azureConfigDir: capture.azureConfigDir, ociProfile: capture.ociProfile, ociConfigFile: capture.ociConfigFile,
          aws: Boolean(enabled.aws), gcloud: Boolean(enabled.gcloud), terraform: Boolean(enabled.terraform),
          azure: Boolean(enabled.azure), oci: Boolean(enabled.oci),
        } });
        if (cancelled) return;
        // A late read cannot republish a target after Enter, SSH, a fresh PTY,
        // a directory/env change or switching the active pane.
        const current = getTerminalContextSnapshot(leafId);
        if (visibility !== visibilityRevision.current || windowHidden() || !current.available || JSON.stringify(current) !== fingerprint) {
          setResolved({ key, result: unavailable("Waiting for fresh terminal configuration.") });
          return;
        }
        const python = enabled.python ? pythonContext(capture.condaEnvironment, capture.virtualEnvironment) : null;
        setResolved({ key, result: { ...parseTerminalContexts(result, enabled), python } });
      } catch {
        if (!cancelled) setResolved({ key, result: unavailable("Context configuration could not be read.") });
      } finally { pending.current = false; }
    };
    void refresh();
    // Re-read bounded local metadata to notice external context changes too.
    const timer = window.setInterval(() => void refresh(), 5_000);
    const onVisible = () => {
      visibilityRevision.current++;
      setResolved(null);
      if (!windowHidden()) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [key]);

  if (key && resolved?.key === key) return resolved.result;
  return unavailable(!connected ? "Terminal context is unavailable."
    : snapshot?.scope === "remote" ? "Remote configuration is not available; local defaults are never reused."
      : snapshot?.scope !== "local" ? "Terminal scope has not been verified."
        : !snapshot.atPrompt || snapshot.command || snapshot.startedAt !== null ? "Waiting for a local shell prompt."
          : "Waiting for terminal context metadata; existing shells may need to be reopened.");
}
