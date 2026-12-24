import { describe, expect, it } from "vitest";
import { CONFIGURED_TOOLS, configuredContext, contextReason, contextRequest } from "./contextLabels";
import type { TerminalContexts } from "./useTerminalContexts";

const none: TerminalContexts = {
  kubernetes: null, docker: null, kubernetesReason: null, dockerReason: null,
  aws: null, awsReason: null, gcloud: null, gcloudReason: null, terraform: null, terraformReason: null,
  azure: null, azureReason: null, oci: null, ociReason: null, python: null,
};
const aws = { profile: "fixture-dev", profileSource: "shell", profileFound: true, region: "eu-west-1", regionSource: "config", account: "123456789012", environmentCredentials: false } as const;

describe("contextRequest", () => {
  it("asks only for pinned or observed tools, with OrbStack through Docker and Conda through Python", () => {
    expect(contextRequest([])).toEqual({ kubernetes: false, docker: false, aws: false, gcloud: false, terraform: false, azure: false, oci: false, python: false });
    expect(contextRequest(["orbstack", "conda", "aws"])).toEqual({ kubernetes: false, docker: true, aws: true, gcloud: false, terraform: false, azure: false, oci: false, python: true });
    expect(contextRequest(["kubernetes", "gcloud", "terraform", "azure", "oci", "python", "ssh", "cli:jq"])).toEqual({ kubernetes: true, docker: false, aws: false, gcloud: true, terraform: true, azure: true, oci: true, python: true });
  });
});

describe("configuredContext", () => {
  it("keeps the Kubernetes and Docker wording the bar already used", () => {
    expect(configuredContext({ ...none, kubernetes: { context: "staging", namespace: "payments", source: "config" } }, "kubernetes")).toEqual({
      value: "staging / payments",
      detail: "Configured context: staging · namespace: payments. Read from this terminal's local configuration at the prompt. Configured does not mean connected; command flags can override it.",
    });
    expect(configuredContext({ ...none, docker: { context: "orbstack", source: "shell" } }, "docker")).toEqual({
      value: "orbstack",
      detail: "Selected context: orbstack. Read from this terminal's shell selection at the prompt. Configured does not mean connected; command flags can override it.",
    });
  });

  it("names the AWS profile, region and account with where each came from", () => {
    const label = configuredContext({ ...none, aws }, "aws")!;
    expect(label.value).toBe("fixture-dev / eu-west-1");
    expect(label.detail).toContain("Profile: fixture-dev (shell selection) · region: eu-west-1 (profile configuration) · account: 123456789012");
    expect(label.detail).toContain("the credentials file is never read");
    expect(label.detail).toContain("Configured does not mean signed in or connected");
  });

  it("says environment keys win over the profile and claims no account for them", () => {
    const label = configuredContext({ ...none, aws: { ...aws, account: null, environmentCredentials: true, regionSource: "shell" } }, "aws")!;
    expect(label.value).toBe("Environment keys / eu-west-1");
    expect(label.detail).toContain("uses them before profile fixture-dev");
    expect(label.detail).toContain("account is not known locally");
    expect(label.detail).not.toContain("123456789012");
  });

  it("shows nothing for an unselected default AWS profile that no config names, and flags a profile missing from config", () => {
    expect(configuredContext({ ...none, aws: { ...aws, profile: "default", profileSource: "default", profileFound: false, region: null, regionSource: null, account: null } }, "aws")).toBeNull();
    const missing = configuredContext({ ...none, aws: { ...aws, profileFound: false, region: null, regionSource: null, account: null } }, "aws")!;
    expect(missing.value).toBe("fixture-dev");
    expect(missing.detail).toContain("not in the AWS config file");
    expect(missing.detail).not.toContain("account");
  });

  it("labels gcloud by project, falling back to the configuration", () => {
    const gcloud = { configuration: "fixture", configurationSource: "config", project: "fixture-project", projectSource: "config", region: "europe-west1" } as const;
    const label = configuredContext({ ...none, gcloud }, "gcloud")!;
    expect(label.value).toBe("fixture-project");
    expect(label.detail).toContain("Project: fixture-project (configuration property) · configuration: fixture (active configuration) · region: europe-west1");
    const noProject = configuredContext({ ...none, gcloud: { ...gcloud, project: null, projectSource: null, configurationSource: "shell" } }, "gcloud")!;
    expect(noProject.value).toBe("fixture");
    expect(noProject.detail).toContain("No project is set");
    expect(noProject.detail).toContain("shell selection");
  });

  it("labels Terraform, Azure and OCI with their sources and what is never read", () => {
    for (const [source, phrase] of [["shell", "TF_WORKSPACE"], ["config", "Terraform data"], ["default", "no other workspace is selected"]] as const) {
      const label = configuredContext({ ...none, terraform: { workspace: "staging", source } }, "terraform")!;
      expect(label.value).toBe("staging");
      expect(label.detail).toContain(phrase);
      expect(label.detail).toContain("does not say which infrastructure");
    }
    expect(configuredContext({ ...none, azure: { subscription: "Fixture Prod", subscriptionId: "00000000-0000-0000-0000-000000000002", source: "config" } }, "azure")).toEqual({
      value: "Fixture Prod",
      detail: expect.stringContaining("Default subscription: Fixture Prod (00000000-0000-0000-0000-000000000002)"),
    });
    const oci = configuredContext({ ...none, oci: { profile: "DEFAULT", profileSource: "default", region: "eu-frankfurt-1" } }, "oci")!;
    expect(oci).toEqual({ value: "DEFAULT / eu-frankfurt-1", detail: expect.stringContaining("key files are never read") });
  });

  it("shows the shell's virtualenv for Python and its Conda environment for Conda", () => {
    const contexts = { ...none, python: { conda: "analysis", virtualEnvironment: "api/.venv" } };
    expect(configuredContext(contexts, "python")?.value).toBe("api/.venv");
    expect(configuredContext(contexts, "conda")?.value).toBe("analysis");
    expect(configuredContext({ ...none, python: { conda: null, virtualEnvironment: "api/.venv" } }, "conda")).toBeNull();
  });

  it("has nothing to show for tools without local configuration or when nothing resolved", () => {
    for (const tool of CONFIGURED_TOOLS) expect(configuredContext(none, tool)).toBeNull();
    for (const tool of ["ssh", "podman", "colima", "orbstack", "cli:jq"]) expect(configuredContext({ ...none, aws }, tool)).toBeNull();
  });
});

describe("contextReason", () => {
  it("returns the native reason for the tool that was asked about", () => {
    const contexts = { ...none, kubernetesReason: "k", dockerReason: "d", awsReason: "a", gcloudReason: "g", terraformReason: "t", azureReason: "z", ociReason: "o" };
    expect(["kubernetes", "docker", "aws", "gcloud", "terraform", "azure", "oci", "python", "ssh"].map((tool) => contextReason(contexts, tool)))
      .toEqual(["k", "d", "a", "g", "t", "z", "o", null, null]);
    expect(contextReason({ kubernetes: null, docker: null, kubernetesReason: null, dockerReason: null }, "aws")).toBeNull();
  });
});
