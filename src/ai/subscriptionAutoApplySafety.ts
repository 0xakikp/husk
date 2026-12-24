import type { SubscriptionEditProposal } from "./subscriptionEdits";

const MAX_AUTO_PROPOSALS = 4;
const MAX_AUTO_CHARS = 100_000;

/** Paths auto-apply never writes: they always go to review. A folder name
 *  matches any folder on the path, `within` a run of folders, and `files` the
 *  file's own name, all without case. The groups say why; files that run code
 *  later, or configure infrastructure, are never written unreviewed
 *  (PRODUCTION_GUARD.md §5). */
type Rule = { why: string; folders?: string[]; within?: string[][]; files?: (string | RegExp)[] };

const RULES: Rule[] = [
  {
    why: "a hook that runs code by itself",
    folders: [".husky", ".githooks", ".git-hooks", ".devcontainer"],
    files: [
      ".pre-commit-config.yaml", ".pre-commit-hooks.yaml", /^\.?lefthook(-local)?\.ya?ml$/, /^\.lintstagedrc(\..+)?$/,
      /^lint-staged\.config\.[cm]?[jt]s$/, ".overcommit.yml", /^\.?simple-git-hooks\.(json|[cm]?js)$/, /^\.huskyrc(\..+)?$/,
      ".envrc", /^\.?mise(\.local)?\.toml$/, "devcontainer.json", ".devcontainer.json",
    ],
  },
  {
    why: "a credential or secret",
    folders: [".ssh", ".aws", ".gnupg", ".kube", ".docker", ".azure", ".oci", ".terraform.d", ".password-store", "secrets", ".secrets"],
    within: [[".config", "gcloud"], [".config", "gh"]],
    files: [
      "credentials", /^credentials\./, "secret", "secrets", /^secrets?\./, /\.secrets?$/, /^\.env/,
      /\.(pem|key|p12|pfx|jks|keystore|ppk|gpg)$/, /^id_(rsa|dsa|ecdsa|ed25519)(_sk)?$/, "authorized_keys", "known_hosts",
      ".netrc", "_netrc", ".pgpass", ".pypirc", ".git-credentials", ".dockercfg", ".vault-token", ".htpasswd",
      "kubeconfig", /\.kubeconfig$/, /^service[-_]?account.*\.json$/, /-credentials\.json$/, /^client_secret.*\.json$/,
      ".terraformrc", "terraform.rc",
    ],
  },
  {
    why: "CI configuration",
    folders: [".github", ".gitlab", ".circleci", ".buildkite", ".azure-pipelines", ".tekton", ".woodpecker", ".gitea", ".forgejo", ".semaphore", ".teamcity"],
    files: [
      /^\.gitlab-ci\.ya?ml$/, "jenkinsfile", /^\.travis\.ya?ml$/, /^azure-pipelines\.ya?ml$/, "bitbucket-pipelines.yml",
      /^\.drone\.ya?ml$/, /^\.woodpecker\.ya?ml$/, /^\.?appveyor\.ya?ml$/, /^cloudbuild\.ya?ml$/, /^buildspec\.ya?ml$/,
      ".cirrus.yml", "codemagic.yaml", "wercker.yml", "circle.yml", /^\.?gitpod\.ya?ml$/,
    ],
  },
  {
    why: "infrastructure or deployment configuration",
    folders: [
      ".terraform", "terraform", "infra", "infrastructure", "k8s", "kubernetes", "helm", "kustomize", "ansible", "pulumi",
      "deploy", "deployment", "deployments", ".ebextensions", ".elasticbeanstalk", ".aws-sam", "cdk.out",
    ],
    files: [
      /\.tf(\.json)?$/, /\.tfvars(\.json)?$/, /\.tfstate(\.backup)?$/, /\.tfbackend$/, /\.hcl$/,
      /^pulumi(\..+)?\.ya?ml$/, /^cdk(\.context)?\.json$/, "samconfig.toml", /^serverless\.(ya?ml|ts|js)$/,
      /^(docker-)?compose(\..+)?\.ya?ml$/, /^(docker|container)file(\..+)?$/, /\.(docker|container)file$/,
      "vagrantfile", /^skaffold\.ya?ml$/, "tiltfile", /^chart\.(yaml|lock)$/, /^values([.-].+)?\.ya?ml$/,
      /^helmfile\.ya?ml$/, /^kustomization\.ya?ml$/, "ansible.cfg", "procfile", "app.yaml", "fly.toml", "vercel.json",
      "netlify.toml", "render.yaml", /^railway\.(json|toml)$/, /^wrangler\.(toml|jsonc?)$/, "firebase.json", ".firebaserc",
      "amplify.yml", "apprunner.yaml",
    ],
  },
  {
    why: "build configuration, which can run code",
    folders: [".cargo", ".mvn"],
    within: [["gradle", "wrapper"]],
    files: [
      /^(gnu)?makefile$/, /\.mk$/, /^\.?justfile$/, /^taskfile\.ya?ml$/, "rakefile", "build.rs", "setup.py", "setup.cfg",
      "pyproject.toml", "noxfile.py", "tox.ini", /^(build|settings)\.gradle(\.kts)?$/, "gradle.properties", /^gradlew(\.bat)?$/,
      "pom.xml", "cmakelists.txt", /\.cmake$/, "meson.build", /^build(\.bazel)?$/, /^workspace(\.bazel)?$/, "module.bazel",
      /\.bzl$/, ".bazelrc", "build.zig", "build.sbt", /^deno\.jsonc?$/, "bunfig.toml", ".npmrc", ".yarnrc", ".yarnrc.yml",
      ".pnpmfile.cjs", /\.config\.[cm]?[jt]s$/, /^\.[\w-]+rc\.[cm]?[jt]s$/, "flake.nix", "shell.nix", "default.nix", "tsconfig.json",
    ],
  },
  {
    why: "a dependency manifest or lock file",
    files: [
      "package.json", "package-lock.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock", "bun.lockb", "cargo.toml", "cargo.lock",
      "go.mod", "go.sum", "gemfile", "gemfile.lock", "pipfile", "pipfile.lock", "poetry.lock", "uv.lock", /^requirements.*\.txt$/,
      "composer.json", "composer.lock", "package.swift", "podfile", "podfile.lock", "flake.lock",
    ],
  },
  {
    why: "generated output or installed dependencies",
    folders: ["node_modules", "vendor", "dist", "build", "target", ".next", "coverage"],
  },
  {
    why: "Git, editor or Glyph configuration",
    folders: [".git", ".vscode", ".husk"],
    files: [".gitmodules"],
  },
];

/** Why auto-apply must leave this path for review, or null when it may write it. */
export function protectedPathReason(path: string): string | null {
  const parts = path.split(/[\\/]/).filter(Boolean).map((part) => part.toLowerCase());
  const name = parts[parts.length - 1] ?? "";
  const folders = parts.slice(0, -1);
  const runAt = (run: string[]) => folders.some((_, start) => run.every((part, offset) => folders[start + offset] === part));
  for (const rule of RULES) {
    if (rule.folders?.some((folder) => folders.includes(folder))) return rule.why;
    if (rule.within?.some(runAt)) return rule.why;
    if (rule.files?.some((file) => typeof file === "string" ? file === name : file.test(name))) return rule.why;
  }
  return null;
}

/** Auto-apply is deliberately narrower than reviewed edits. The parser has
 * already enforced the workspace boundary; this layer limits surprise and
 * leaves configuration, secrets, generated output, and dependency trees for
 * the normal review flow. */
export function canAutoApplySubscriptionEdits(proposals: SubscriptionEditProposal[]): {
  ok: boolean;
  reason?: string;
} {
  if (proposals.length === 0) return { ok: false, reason: "no edit proposals" };
  if (proposals.length > MAX_AUTO_PROPOSALS) {
    return { ok: false, reason: `more than ${MAX_AUTO_PROPOSALS} files` };
  }
  let chars = 0;
  for (const proposal of proposals) {
    const why = protectedPathReason(proposal.path);
    if (why) {
      return { ok: false, reason: `${proposal.path.split(/[\\/]/).pop()} always goes to review: it is ${why}` };
    }
    chars += proposal.kind === "create"
      ? proposal.content.length
      : proposal.search.length + proposal.replace.length;
  }
  if (chars > MAX_AUTO_CHARS) return { ok: false, reason: "the change is too large" };
  return { ok: true };
}
