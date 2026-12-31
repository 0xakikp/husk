import type { PromptReadiness } from "./promptDraft";

export const CONTEXT_OSC = 781;
export const MAX_TERMINAL_CONTEXT_BYTES = 24_576;
const MAX_PATH_BYTES = 8_192;
const MAX_CONTEXT_BYTES = 1_024;
const PREFIX_V1 = "husk;context;1;";
const PREFIX_V2 = "husk;context;2;";
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const ABSOLUTE = /^(?:\/|[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+)/;

/** Only selected exported paths/names. Never credentials or Docker host URLs. */
export type TerminalContextMetadata = {
  kubeconfig: string | null;
  defaultKubeconfigPath: string | null;
  dockerConfig: string | null;
  dockerContext: string | null;
  dockerHost: boolean;
  /* Version 2 adds the shell's exported HOME and the names and paths that
     select a cloud, Terraform or Python context. A version 1 shell reports
     none of them. Values are what the shell exported, never a credential:
     for AWS only whether access keys are set in the environment. */
  home: string | null;
  /** AWS_PROFILE and AWS_DEFAULT_PROFILE as exported, each on its own: AWS
   *  tools disagree on which one wins when both are set. */
  awsProfile: string | null;
  awsDefaultProfile: string | null;
  awsConfigFile: string | null;
  awsRegion: string | null;
  awsEnvironmentCredentials: boolean;
  gcloudConfig: string | null;
  gcloudConfiguration: string | null;
  gcloudProject: string | null;
  terraformWorkspace: string | null;
  terraformDataDir: string | null;
  condaEnvironment: string | null;
  virtualEnvironment: string | null;
  azureConfigDir: string | null;
  ociProfile: string | null;
  ociConfigFile: string | null;
};

export type TerminalContextSnapshot =
  | ({ available: true; leafId: number; ptyId: number; cwd: string; capturedAt: number } & TerminalContextMetadata)
  | { available: false; reason: string };

/* Field kinds in wire order. "path" fields may be up to 8 KiB, "name" fields
   up to 1 KiB, and "flag" fields are 0 or 1. A "names" field is a name and,
   after a comma, which encoding never produces, a second one. */
type FieldKind = "path" | "name" | "names" | "flag";
const V1_FIELDS: FieldKind[] = ["path", "path", "path", "name", "flag"];
const V2_FIELDS: FieldKind[] = [
  ...V1_FIELDS,
  "path", // home
  "names", "path", "name", "flag", // AWS_PROFILE[,AWS_DEFAULT_PROFILE], config file, region, environment credentials
  "path", "name", "name", // gcloud config folder, configuration, project
  "name", "path", // Terraform workspace, data folder
  "name", "path", // Conda environment, virtualenv folder
  "path", // Azure config folder
  "name", "path", // OCI profile, config file
];

const NO_V2: Omit<TerminalContextMetadata, "kubeconfig" | "defaultKubeconfigPath" | "dockerConfig" | "dockerContext" | "dockerHost"> = {
  home: null, awsProfile: null, awsDefaultProfile: null, awsConfigFile: null, awsRegion: null, awsEnvironmentCredentials: false,
  gcloudConfig: null, gcloudConfiguration: null, gcloudProject: null,
  terraformWorkspace: null, terraformDataDir: null, condaEnvironment: null, virtualEnvironment: null,
  azureConfigDir: null, ociProfile: null, ociConfigFile: null,
};

export function parseContextOsc(data: string): TerminalContextMetadata | null {
  const version = data.startsWith(PREFIX_V2) ? 2 : data.startsWith(PREFIX_V1) ? 1 : 0;
  if (!version || data.length > PREFIX_V1.length + MAX_TERMINAL_CONTEXT_BYTES * 3 + 5) return null;
  const kinds = version === 2 ? V2_FIELDS : V1_FIELDS;
  const fields = data.slice(PREFIX_V1.length).split(";");
  if (fields.length !== kinds.length) return null;
  try {
    const encoder = new TextEncoder();
    const values: (string | null)[] = [];
    let second: string | null = null;
    let total = 0;
    for (const [index, kind] of kinds.entries()) {
      if (kind === "flag") {
        if (!/^[01]$/.test(fields[index])) return null;
        values.push(fields[index]);
        total += 1;
        continue;
      }
      const parts = kind === "names" ? fields[index].split(",") : [fields[index]];
      if (parts.length > 2) return null;
      const decoded = parts.map((part) => decodeURIComponent(part));
      for (const value of decoded) {
        const size = encoder.encode(value).byteLength;
        if (CONTROL.test(value) || size > (kind === "path" ? MAX_PATH_BYTES : MAX_CONTEXT_BYTES)) return null;
        total += size;
      }
      values.push(decoded[0] || null);
      if (kind === "names") second = decoded[1] || null;
    }
    if (total + kinds.length > MAX_TERMINAL_CONTEXT_BYTES) return null;
    const [kubeconfig, defaultKubeconfigPath, dockerConfig, dockerContext, dockerHost] = values;
    if (kubeconfig && defaultKubeconfigPath) return null;
    // Defaults must be absolute and sourced from the terminal's exported HOME.
    // Explicit path selections may be relative to the captured terminal cwd.
    if (defaultKubeconfigPath && !ABSOLUTE.test(defaultKubeconfigPath)) return null;
    const base = { kubeconfig, defaultKubeconfigPath, dockerConfig, dockerContext, dockerHost: dockerHost === "1" };
    if (version === 1) return { ...base, ...NO_V2 };
    const [home, awsProfile, awsConfigFile, awsRegion, awsCredentials, gcloudConfig, gcloudConfiguration, gcloudProject,
      terraformWorkspace, terraformDataDir, condaEnvironment, virtualEnvironment, azureConfigDir, ociProfile, ociConfigFile] = values.slice(5);
    // Glyph derives cloud defaults from HOME, so it must be the exported, absolute one.
    if (home && !ABSOLUTE.test(home)) return null;
    return {
      ...base, home, awsProfile, awsDefaultProfile: second, awsConfigFile, awsRegion, awsEnvironmentCredentials: awsCredentials === "1",
      gcloudConfig, gcloudConfiguration, gcloudProject, terraformWorkspace, terraformDataDir,
      condaEnvironment, virtualEnvironment, azureConfigDir, ociProfile, ociConfigFile,
    };
  } catch { return null; }
}

export type ContextCaptureScope = {
  leafId: number;
  ptyId: number | null;
  cwd: string;
  generation: number;
  /** Undefined means unknown provenance, not a local shell. */
  remoteHost: string | null | undefined;
  active: boolean;
  ready: PromptReadiness;
};

type Capture = TerminalContextMetadata & { generation: number; cwd: string; capturedAt: number };

/** Ephemeral prompt metadata, invalidated on execution/scope transitions. */
export class TerminalContextCapture {
  private capture: Capture | null = null;
  private promptComplete = false;
  private rejectedMetadata = false;

  invalidate(): void { this.capture = null; this.promptComplete = false; this.rejectedMetadata = false; }
  observe(data: string, generation: number, cwd: string, now = Date.now()): void {
    const value = parseContextOsc(data);
    this.capture = value ? { ...value, generation, cwd, capturedAt: now } : null;
    this.rejectedMetadata = !value;
    this.promptComplete = false;
  }
  completePrompt(): void { this.promptComplete = this.capture !== null; }

  snapshot(scope: ContextCaptureScope): TerminalContextSnapshot {
    if (!scope.active || scope.ptyId === null) return { available: false, reason: "Select an open local terminal first." };
    if (scope.remoteHost !== null) return { available: false, reason: "Context detection requires a verified local terminal. Remote and unknown shells are not inspected." };
    if (!scope.ready.ready) return { available: false, reason: scope.ready.reason };
    if (this.rejectedMetadata) return { available: false, reason: "This shell could not provide supported local context metadata." };
    const value = this.capture;
    if (!value || !this.promptComplete || value.generation !== scope.generation || value.cwd !== scope.cwd || !scope.cwd) {
      return { available: false, reason: "Context metadata is unavailable. Return to a fresh local prompt with Glyph shell integration." };
    }
    const { generation: _generation, ...metadata } = value;
    return { available: true, leafId: scope.leafId, ptyId: scope.ptyId, ...metadata };
  }
}
