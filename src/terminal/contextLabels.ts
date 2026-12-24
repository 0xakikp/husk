import type { StatusTool } from "./statusBarTools";
import type { TerminalContextRequest, TerminalContexts } from "./useTerminalContexts";

/* What the Context Bar shows for a terminal's local configuration at the
   prompt. Every value here was read from the shell's own exports or from
   local files at the prompt: it names what the next command would select, not
   a verified account, a signed-in session or a reachable service. */

/** Tools whose local configuration can be shown, in bar order. */
export const CONFIGURED_TOOLS = [
  "kubernetes", "docker", "aws", "gcloud", "terraform", "azure", "oci", "python", "conda",
] as const satisfies readonly StatusTool[];
export type ConfiguredTool = (typeof CONFIGURED_TOOLS)[number];

export type ConfiguredContext = { value: string; detail: string };

const NOT_CONNECTED = "Configured does not mean signed in or connected; command flags can override it.";
const FROM = (shell: boolean) => shell ? "this terminal's shell selection" : "this terminal's local configuration";

/** Ask the native side only for what is pinned or observed in this terminal. */
export function contextRequest(relevant: readonly string[]): TerminalContextRequest {
  const has = (tool: string) => relevant.includes(tool);
  return {
    kubernetes: has("kubernetes"),
    docker: has("docker") || has("orbstack"),
    aws: has("aws"), gcloud: has("gcloud"), terraform: has("terraform"), azure: has("azure"), oci: has("oci"),
    python: has("python") || has("conda"),
  };
}

/** The bar value and its one-paragraph explanation, or null when there is nothing reliable to show. */
export function configuredContext(contexts: TerminalContexts, tool: string): ConfiguredContext | null {
  switch (tool) {
    case "kubernetes": {
      const kube = contexts.kubernetes;
      return kube ? {
        value: `${kube.context}${kube.namespace ? ` / ${kube.namespace}` : ""}`,
        detail: `Configured context: ${kube.context}${kube.namespace ? ` · namespace: ${kube.namespace}` : ""}. Read from this terminal's local configuration at the prompt. Configured does not mean connected; command flags can override it.`,
      } : null;
    }
    case "docker": {
      const docker = contexts.docker;
      return docker ? {
        value: docker.context,
        detail: `Selected context: ${docker.context}. Read from this terminal's ${docker.source === "shell" ? "shell selection" : "local configuration"} at the prompt. Configured does not mean connected; command flags can override it.`,
      } : null;
    }
    case "aws": {
      const aws = contexts.aws;
      if (!aws) return null;
      const region = aws.region ? ` · region: ${aws.region} (${aws.regionSource === "shell" ? "shell selection" : "profile configuration"})` : "";
      if (aws.environmentCredentials) return {
        value: `Environment keys${aws.region ? ` / ${aws.region}` : ""}`,
        detail: `Access keys are set in this terminal's environment, so the AWS CLI uses them before profile ${aws.profile}. Their account is not known locally${region}. ${NOT_CONNECTED}`,
      };
      // An unselected default profile that no config file names is not a target.
      if (aws.profileSource === "default" && !aws.profileFound) return null;
      return {
        value: `${aws.profile}${aws.region ? ` / ${aws.region}` : ""}`,
        detail: `Profile: ${aws.profile} (${aws.profileSource === "shell" ? "shell selection" : "default profile"})${region}${aws.account ? ` · account: ${aws.account} (named in the profile configuration)` : ""}. ${aws.profileFound ? `Read from ${FROM(false)} at the prompt; the credentials file is never read.` : "This profile is not in the AWS config file; it may be defined only in the credentials file, which Glyph never reads."} ${NOT_CONNECTED}`,
      };
    }
    case "gcloud": {
      const gcloud = contexts.gcloud;
      if (!gcloud) return null;
      const configuration = `configuration: ${gcloud.configuration} (${gcloud.configurationSource === "shell" ? "shell selection" : gcloud.configurationSource === "config" ? "active configuration" : "default"})`;
      return {
        value: gcloud.project ?? gcloud.configuration,
        detail: `${gcloud.project ? `Project: ${gcloud.project} (${gcloud.projectSource === "shell" ? "shell selection" : "configuration property"}) · ` : "No project is set · "}${configuration}${gcloud.region ? ` · region: ${gcloud.region}` : ""}. Read from ${FROM(gcloud.configurationSource === "shell" || gcloud.projectSource === "shell")} at the prompt; credentials are never read. ${NOT_CONNECTED}`,
      };
    }
    case "terraform": {
      const terraform = contexts.terraform;
      return terraform ? {
        value: terraform.workspace,
        detail: `Workspace: ${terraform.workspace}. ${terraform.source === "shell" ? "Selected by this terminal's TF_WORKSPACE" : terraform.source === "config" ? "Read from this folder's Terraform data" : "This folder is initialized and no other workspace is selected"} at the prompt. State and backends are never read; the workspace does not say which infrastructure the state belongs to.`,
      } : null;
    }
    case "azure": {
      const azure = contexts.azure;
      return azure ? {
        value: azure.subscription,
        detail: `Default subscription: ${azure.subscription}${azure.subscriptionId ? ` (${azure.subscriptionId})` : ""}. Read from this terminal's Azure CLI profile at the prompt; tokens and the signed-in user are never read. ${NOT_CONNECTED}`,
      } : null;
    }
    case "oci": {
      const oci = contexts.oci;
      return oci ? {
        value: `${oci.profile}${oci.region ? ` / ${oci.region}` : ""}`,
        detail: `Profile: ${oci.profile} (${oci.profileSource === "shell" ? "shell selection" : "default profile"})${oci.region ? ` · region: ${oci.region}` : ""}. Read from ${FROM(false)} at the prompt; key files are never read. ${NOT_CONNECTED}`,
      } : null;
    }
    case "python": {
      const name = contexts.python?.virtualEnvironment;
      return name ? {
        value: name,
        detail: `Active virtual environment: ${name}. From this terminal's VIRTUAL_ENV at the prompt. A command can still choose another interpreter.`,
      } : null;
    }
    case "conda": {
      const name = contexts.python?.conda;
      return name ? {
        value: name,
        detail: `Active Conda environment: ${name}. From this terminal's CONDA_DEFAULT_ENV at the prompt. conda run --name or --prefix can choose another.`,
      } : null;
    }
    default:
      return null;
  }
}

/** Why a tool shows no local configuration, when the native side said why. */
export function contextReason(contexts: TerminalContexts, tool: string): string | null {
  switch (tool) {
    case "kubernetes": return contexts.kubernetesReason;
    case "docker": return contexts.dockerReason;
    case "aws": return contexts.awsReason ?? null;
    case "gcloud": return contexts.gcloudReason ?? null;
    case "terraform": return contexts.terraformReason ?? null;
    case "azure": return contexts.azureReason ?? null;
    case "oci": return contexts.ociReason ?? null;
    default: return null;
  }
}
