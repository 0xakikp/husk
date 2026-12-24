import { describe, expect, it } from "vitest";
import { canAutoApplySubscriptionEdits, protectedPathReason } from "./subscriptionAutoApplySafety";

const edit = (path: string) => canAutoApplySubscriptionEdits([{ kind: "edit", path, search: "old", replace: "new" }]);

describe("subscription auto-apply safety", () => {
  it("allows a small source edit", () => {
    expect(canAutoApplySubscriptionEdits([
      { kind: "edit", path: "/work/husk/src/App.tsx", search: "old", replace: "new" },
    ])).toEqual({ ok: true });
  });

  it("leaves secrets and generated/dependency folders for manual review", () => {
    expect(canAutoApplySubscriptionEdits([
      { kind: "create", path: "/work/husk/.env.local", content: "TOKEN=value" },
    ])).toMatchObject({ ok: false });
    expect(canAutoApplySubscriptionEdits([
      { kind: "edit", path: "/work/husk/node_modules/pkg/index.js", search: "a", replace: "b" },
    ])).toMatchObject({ ok: false });
  });

  /* PRODUCTION_GUARD.md §5: files that run code later, or configure
     infrastructure, always go to review. */
  it.each([
    ["a hook that runs code by itself", [
      "/w/.husky/pre-commit", "/w/.githooks/pre-push", "/w/.pre-commit-config.yaml", "/w/lefthook.yml", "/w/.lintstagedrc.json",
      "/w/lint-staged.config.mjs", "/w/.envrc", "/w/mise.toml", "/w/.devcontainer/devcontainer.json", "/w/.simple-git-hooks.json",
    ]],
    ["build configuration, which can run code", [
      "/w/Makefile", "/w/GNUmakefile", "/w/rules.mk", "/w/justfile", "/w/Taskfile.yml", "/w/build.rs", "/w/setup.py",
      "/w/pyproject.toml", "/w/build.gradle.kts", "/w/pom.xml", "/w/CMakeLists.txt", "/w/BUILD.bazel", "/w/vite.config.ts",
      "/w/.eslintrc.cjs", "/w/.npmrc", "/w/.cargo/config.toml", "/w/gradle/wrapper/gradle-wrapper.properties", "/w/tsconfig.json",
    ]],
    ["CI configuration", [
      "/w/.github/workflows/ci.yml", "/w/.gitlab-ci.yml", "/w/.circleci/config.yml", "/w/Jenkinsfile", "/w/azure-pipelines.yml",
      "/w/bitbucket-pipelines.yml", "/w/.buildkite/pipeline.yml", "/w/.travis.yml", "/w/cloudbuild.yaml",
    ]],
    ["infrastructure or deployment configuration", [
      "/w/main.tf", "/w/prod.tfvars", "/w/terraform.tfstate", "/w/.terraform.lock.hcl", "/w/terragrunt.hcl", "/w/Pulumi.yaml",
      "/w/Pulumi.prod.yaml", "/w/cdk.json", "/w/serverless.yml", "/w/docker-compose.override.yml", "/w/compose.yaml",
      "/w/Dockerfile", "/w/Dockerfile.dev", "/w/k8s/api.yaml", "/w/charts/api/Chart.yaml", "/w/charts/api/values-prod.yaml",
      "/w/kustomization.yaml", "/w/infra/network.ts", "/w/deploy/run.sh", "/w/fly.toml", "/w/wrangler.toml",
    ]],
    ["a credential or secret", [
      "/w/.env.production", "/w/.netrc", "/w/.pgpass", "/w/.git-credentials", "/w/keys/id_ed25519", "/w/certs/server.p12",
      "/w/config/secrets.yaml", "/w/kubeconfig", "/w/ops/prod.kubeconfig", "/w/gcp/service-account.json", "/w/.kube/config",
      "/w/.docker/config.json", "/w/.config/gcloud/credentials.db", "/w/.config/gh/hosts.yml", "/w/.terraformrc", "/w/server.pem",
    ]],
    ["a dependency manifest or lock file", ["/w/package.json", "/w/Cargo.lock", "/w/go.mod", "/w/requirements-dev.txt", "/w/Gemfile.lock"]],
  ])("always sends %s to review", (why, paths) => {
    for (const path of paths) {
      expect(protectedPathReason(path), path).toBe(why);
      expect(edit(path), path).toMatchObject({ ok: false });
    }
  });

  it("says which file went to review, and why", () => {
    expect(edit("/w/.gitlab-ci.yml")).toEqual({ ok: false, reason: ".gitlab-ci.yml always goes to review: it is CI configuration" });
    expect(edit("C:\\w\\.github\\workflows\\ci.yml")).toMatchObject({ ok: false, reason: "ci.yml always goes to review: it is CI configuration" });
  });

  it("still auto-applies ordinary source and docs whose names only resemble a protected one", () => {
    for (const path of [
      "/w/src/App.tsx", "/w/src/components/charts/Line.tsx", "/w/src/config.ts", "/w/src/values.ts", "/w/docs/deploy.md",
      "/w/src/terraform.ts", "/w/README.md", "/w/src/makefile.test.ts", "/w/src/secretsView.tsx", "/w/src/environment.ts",
      "/w/src/keyboard.ts", "/w/src/build-info.ts", "/w/notes/infrastructure.md",
    ]) {
      expect(protectedPathReason(path), path).toBeNull();
      expect(edit(path), path).toEqual({ ok: true });
    }
  });
});
