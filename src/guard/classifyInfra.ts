/* Production Guard · infrastructure tool tables (Phase 10C).
 *
 * Kubernetes, Helm, containers, AWS, Azure, Google Cloud, Oracle Cloud,
 * OpenStack, Terraform and friends, Pulumi. Each handler names the
 * operation, its risk, the resources and selectors the command names, and the
 * infrastructure targets in play. An operation Glyph does not know is unknown.
 * A dry run or check mode lowers the risk only when every argument is literal. */

import type { ShellWord } from "./shellParse";
import type { CommandRisk, Selector, SensitiveKind, TargetDraft, ToolHandler, ToolInput, ToolVerdict } from "./classify";
import {
  dynamicBefore, flags, hasOption, lit, option, optionValues, optionWords, parseArgs, sensitiveReadPath, shown, unknownBefore,
  type Flags, type ParsedArgs,
} from "./classifyArgs";

const RANK: Readonly<Record<CommandRisk, number>> = { "read-only": 0, mutating: 1, unknown: 2, destructive: 3 };

function unknownVerdict(family: ToolVerdict["family"], operation: string, reason: string, extra: Partial<ToolVerdict> = {}): ToolVerdict {
  return { family, risk: "unknown", operation, reasons: [reason], infrastructure: true, ...extra };
}

/** No downgrade (dry run, check mode) when any word expands at run time:
 *  `--dry-run=client $FLAGS` could still apply. */
function literalOnly(parsed: ParsedArgs): boolean {
  return parsed.dynamic.length === 0 && parsed.rest.every((word) => !word.dynamic);
}

const SECRET_NOUN = /secret|credential|token|passw|(?:^|-)keys?$|connection-?string|(?:^|-)sas$|kubeconfig|certificate-?key/i;

/* ── Kubernetes ─────────────────────────────────────────────────────────── */

const KUBE_FLAGS: Flags = flags({
  values: [
    "--context", "--cluster", "--user", "-n", "--namespace", "--kubeconfig", "-s", "--server", "--token",
    "--as", "--as-group", "--as-uid", "--request-timeout", "--certificate-authority", "--client-certificate",
    "--client-key", "--tls-server-name", "--cache-dir", "-v", "--v", "--vmodule", "--password", "--username",
    "--profile", "--profile-output", "--log-dir", "--log-file", "--log-file-max-size", "--log-flush-frequency",
    "--stderrthreshold", "--log-backtrace-at",
    "-o", "--output", "-l", "--selector", "-f", "--filename", "-c", "--container", "--field-selector", "--sort-by",
    "--template", "--tail", "--since", "--since-time", "--grace-period", "--timeout", "--replicas", "--image",
    "--type", "--port", "--target-port", "-k", "--kustomize", "--patch", "--patch-file", "--for", "--to-revision",
    "--cascade", "--field-manager", "--overrides", "--env", "--labels", "--limits", "--requests",
    "--pod-running-timeout", "--chunk-size", "--revision", "--subresource", "--from-literal", "--from-file",
    "--from-env-file", "--docker-server", "--docker-username", "--docker-password", "--docker-email", "--cert",
    "--key", "--resource-version", "--max-log-requests", "--prune-allowlist", "-L", "--label-columns", "--min",
    "--max", "--cpu-percent", "--name", "--protocol", "--external-ip", "--load-balancer-ip", "--target",
    "--copy-to", "--duration", "--audience", "--limit-bytes", "--address", "--current-replicas",
  ],
  booleans: [
    "--insecure-skip-tls-verify", "--match-server-version", "--disable-compression", "--warnings-as-errors",
    "--alsologtostderr", "--logtostderr", "--one-output", "--skip-headers", "--skip-log-headers", "--add-dir-header",
    "-h", "--help", "-A", "--all-namespaces", "-w", "--watch", "--watch-only", "--all", "--force", "--now",
    "--wait", "-i", "--stdin", "-t", "--tty", "-q", "--quiet", "--rm", "--overwrite", "--record", "--recursive",
    "-R", "--local", "--server-side", "--force-conflicts", "--ignore-not-found", "--ignore-daemonsets",
    "--delete-emptydir-data", "--delete-local-data", "--disable-eviction", "--prune", "--show-labels",
    "--no-headers", "--show-kind", "--previous", "--timestamps", "--prefix", "--ignore-errors", "--current",
    "--minify", "--flatten", "--raw", "--dry-run", "--show-managed-fields", "--allow-missing-template-keys",
    "--output-watch-events", "--all-containers", "--follow", "--short", "--client", "--keep-annotations",
  ],
});

type KubeTargetOptions = { contextFlags: string[]; contextEnv?: string; serverFlags: string[] };

function kubeTargets(input: ToolInput, parsed: ParsedArgs, options: KubeTargetOptions): { targets: TargetDraft[]; selectors: Selector[] } {
  const selectors: Selector[] = [];
  const context = option(parsed, ...options.contextFlags);
  const envContext = options.contextEnv ? input.env.get(options.contextEnv) : undefined;
  const kubeconfig = option(parsed, "--kubeconfig");
  const kubeconfigEnv = input.env.get("KUBECONFIG");
  const server = option(parsed, ...options.serverFlags);
  const cluster = option(parsed, "--cluster");
  const ambiguous = kubeconfig !== undefined || kubeconfigEnv !== undefined || server !== undefined || cluster !== undefined;
  let target: TargetDraft;
  if (context !== undefined) target = { kind: "kubernetes-context", value: context || null, source: "command" };
  else if (envContext) target = { kind: "kubernetes-context", value: lit(envContext) || null, source: "command" };
  else if (!literalOnly(parsed)) target = { kind: "kubernetes-context", value: null, source: "command" };
  else target = { kind: "kubernetes-context", value: null, source: "default" };
  if (ambiguous) target.ambiguous = true;
  if (target.source === "command") selectors.push({ kind: "kubernetes-context", value: target.value });
  const namespace = option(parsed, "-n", "--namespace");
  if (namespace !== undefined) selectors.push({ kind: "kubernetes-namespace", value: namespace || null });
  else if (hasOption(parsed, "-A", "--all-namespaces")) selectors.push({ kind: "kubernetes-namespace", value: "all namespaces" });
  if (kubeconfig !== undefined) selectors.push({ kind: "kubeconfig", value: kubeconfig || null });
  else if (kubeconfigEnv) selectors.push({ kind: "kubeconfig", value: lit(kubeconfigEnv) });
  if (server !== undefined) selectors.push({ kind: "kubernetes-server", value: server || null });
  if (cluster !== undefined) selectors.push({ kind: "other", label: "Kubernetes cluster", value: cluster || null });
  return { targets: [target], selectors };
}

function kubeResources(parsed: ParsedArgs, from: number): string[] {
  const resources = shown(parsed.positionals.slice(from));
  for (const file of optionValues(parsed, "-f", "--filename", "-k", "--kustomize")) resources.push(file === null ? "files chosen at run time" : `from ${file}`);
  for (const selector of optionValues(parsed, "-l", "--selector")) resources.push(selector === null ? "a selector chosen at run time" : `matching ${selector}`);
  if (hasOption(parsed, "--all")) resources.push("all of them");
  return resources;
}

function dryRun(parsed: ParsedArgs, name = "--dry-run"): boolean {
  const value = option(parsed, name);
  return value !== undefined && value !== null && value !== "none" && value !== "false" && literalOnly(parsed);
}

const KUBE_READ = new Set(["get", "describe", "top", "explain", "api-resources", "api-versions", "version", "diff", "wait", "events", "kustomize", "completion", "options", "help"]);
const KUBE_MUTATING = new Set(["apply", "create", "edit", "patch", "replace", "label", "annotate", "scale", "autoscale", "set", "expose", "run", "cp", "attach", "port-forward", "proxy", "debug", "cordon", "uncordon", "taint", "exec"]);

function kubectlLike(input: ToolInput, name: string, extra?: (verb: string, parsed: ParsedArgs, base: Partial<ToolVerdict>) => ToolVerdict | null): ToolVerdict {
  const parsed = parseArgs(input.args, KUBE_FLAGS);
  const { targets, selectors } = kubeTargets(input, parsed, { contextFlags: ["--context"], serverFlags: ["--server", "-s"] });
  const base = { family: "kubernetes" as const, infrastructure: true, targets, selectors };
  const positionals = parsed.positionals;
  const verbWord = positionals[0];
  if (!verbWord) return { ...base, risk: "read-only", operation: name, infrastructure: false, targets: [] };
  if (verbWord.dynamic || dynamicBefore(parsed, 0)) return unknownVerdict("kubernetes", name, `The ${name} subcommand is chosen when the command runs.`, base);
  const unknownFlag = unknownBefore(parsed, 0);
  if (unknownFlag) return unknownVerdict("kubernetes", name, `${name} option ${unknownFlag} is not one Glyph knows, and it comes before the subcommand.`, base);
  const verb = verbWord.value;
  const operation = `${name} ${verb}`;
  const sub = positionals[1];
  const subValue = sub && !sub.dynamic ? sub.value : null;
  const resources = kubeResources(parsed, 1);
  const secretResource = positionals.slice(1).some((word) => /secret/i.test(word.value));
  const special = extra?.(verb, parsed, base);
  if (special) return special;
  if (KUBE_READ.has(verb)) {
    const sensitive: SensitiveKind | null = (verb === "get" || verb === "describe") && secretResource ? "secrets" : null;
    return { ...base, risk: "read-only", operation, resources, sensitive, infrastructure: verb !== "explain" && verb !== "completion" && verb !== "options" && verb !== "help" && verb !== "kustomize",
      reasons: sensitive ? ["It reads Kubernetes secrets."] : [] };
  }
  if (verb === "logs") return { ...base, risk: "read-only", operation, resources, sensitive: "data", reasons: ["Container logs can contain customer data."] };
  if (verb === "cluster-info") {
    return subValue === "dump"
      ? { ...base, risk: "read-only", operation: `${operation} dump`, sensitive: "data", reasons: ["A cluster dump includes logs that can contain customer data."] }
      : { ...base, risk: "read-only", operation };
  }
  if (verb === "delete") {
    if (dryRun(parsed)) return { ...base, risk: "read-only", operation: `${operation} (dry run)`, resources };
    return { ...base, risk: "destructive", operation, resources, impact: "Deletes Kubernetes resources. Running workloads stop and their data may be lost.", reasons: ["kubectl delete removes resources from the cluster."] };
  }
  if (verb === "drain") return { ...base, risk: "destructive", operation, resources, impact: "Evicts every workload from a node.", reasons: ["kubectl drain evicts all pods from a node."] };
  if (verb === "rollout") {
    if (!subValue) return unknownVerdict("kubernetes", operation, "The rollout action is not one Glyph can read.", base);
    if (unknownBefore(parsed, 1)) return unknownVerdict("kubernetes", operation, "An option Glyph does not know comes before the rollout action.", base);
    if (subValue === "status" || subValue === "history") return { ...base, risk: "read-only", operation: `${operation} ${subValue}`, resources: kubeResources(parsed, 2) };
    if (["restart", "undo", "pause", "resume"].includes(subValue)) return { ...base, risk: "mutating", operation: `${operation} ${subValue}`, resources: kubeResources(parsed, 2) };
    return unknownVerdict("kubernetes", `${operation} ${subValue}`, `kubectl rollout ${subValue} is not an action Glyph knows.`, base);
  }
  if (verb === "config") return kubeConfig(name, parsed, base);
  if (verb === "auth") {
    if (subValue === "can-i" || subValue === "whoami") return { ...base, risk: "read-only", operation: `${operation} ${subValue}` };
    if (subValue === "reconcile") return { ...base, risk: "mutating", operation: `${operation} reconcile` };
    return unknownVerdict("kubernetes", operation, "The auth action is not one Glyph knows.", base);
  }
  if (verb === "certificate") {
    if (subValue === "approve" || subValue === "deny") return { ...base, risk: "mutating", operation: `${operation} ${subValue}`, resources: kubeResources(parsed, 2) };
    return unknownVerdict("kubernetes", operation, "The certificate action is not one Glyph knows.", base);
  }
  if (verb === "plugin") {
    if (subValue === "list") return { ...base, risk: "read-only", operation: `${operation} list`, infrastructure: false };
    return unknownVerdict("kubernetes", operation, "kubectl plugins are programs Glyph cannot read.", base);
  }
  if (KUBE_MUTATING.has(verb)) {
    if (verb === "exec" || verb === "debug" || verb === "attach" || verb === "run") {
      const container = subValue ?? "a container";
      const nested = parsed.rest.length ? parsed.rest : verb === "exec" ? positionals.slice(2) : [];
      if (nested.length) input.nestedWords(nested, { container: `${container} (${name})` });
      else if (verb === "exec" || verb === "attach") {
        return unknownVerdict("kubernetes", operation, `It opens a session in ${container}; Glyph cannot see what runs there.`, { ...base, resources });
      }
      return { ...base, risk: "mutating", operation, resources: shown(positionals.slice(1, 2)),
        impact: verb === "run" ? "Starts a new pod in the cluster." : `Runs a command inside ${container} in the cluster.` };
    }
    if ((verb === "apply" || verb === "create" || verb === "replace" || verb === "patch" || verb === "scale" || verb === "label" || verb === "annotate" || verb === "set" || verb === "expose" || verb === "autoscale") && dryRun(parsed)) {
      return { ...base, risk: "read-only", operation: `${operation} (dry run)`, resources };
    }
    if ((verb === "replace" || verb === "apply") && hasOption(parsed, "--force")) {
      return { ...base, risk: "destructive", operation: `${operation} --force`, resources, reasons: [`${name} ${verb} --force deletes and recreates resources.`] };
    }
    if (verb === "apply" && hasOption(parsed, "--prune")) {
      return { ...base, risk: "destructive", operation: `${operation} --prune`, resources, reasons: [`${name} apply --prune deletes resources missing from the files.`] };
    }
    if (verb === "create" && subValue === "token") {
      return { ...base, risk: "mutating", operation: `${operation} token`, resources, sensitive: "secrets", reasons: ["It prints a new service account token."] };
    }
    if (verb === "edit" && secretResource) return { ...base, risk: "mutating", operation, resources, sensitive: "secrets", reasons: ["It opens Kubernetes secrets in an editor."] };
    if (verb === "port-forward" || verb === "proxy") {
      return { ...base, risk: "mutating", operation, resources, impact: "Opens a network path into the cluster from this machine." };
    }
    return { ...base, risk: "mutating", operation, resources };
  }
  return unknownVerdict("kubernetes", operation, `${name} ${verb} is a plugin or a subcommand Glyph does not know.`, base);
}

function kubeConfig(name: string, parsed: ParsedArgs, base: Partial<ToolVerdict>): ToolVerdict {
  const action = parsed.positionals[1];
  const value = action && !action.dynamic ? action.value : null;
  const operation = `${name} config${value ? ` ${value}` : ""}`;
  const local = { ...base, family: "kubernetes" as const };
  if (!value) return unknownVerdict("kubernetes", operation, "The kubeconfig action is not one Glyph can read.", local);
  if (unknownBefore(parsed, 1)) return unknownVerdict("kubernetes", operation, "An option Glyph does not know comes before the kubeconfig action.", local);
  if (value === "view") {
    const raw = hasOption(parsed, "--raw") || hasOption(parsed, "--flatten");
    return { ...local, risk: "read-only", operation, infrastructure: false, sensitive: raw ? "secrets" : null,
      reasons: raw ? ["--raw and --flatten print kubeconfig credentials."] : [] };
  }
  if (["get-contexts", "get-clusters", "get-users", "current-context"].includes(value)) return { ...local, risk: "read-only", operation, infrastructure: false };
  if (value === "use-context" || value === "use") {
    const next = parsed.positionals[2];
    const targets: TargetDraft[] = [...(base.targets ?? []), { kind: "kubernetes-context", value: lit(next) || null, source: "command" }];
    return { ...local, risk: "mutating", operation, targets, resources: shown(parsed.positionals.slice(2)),
      impact: "Switches the Kubernetes context for every later command that uses this kubeconfig." };
  }
  if (["set-context", "set-cluster", "set-credentials", "set", "unset", "rename-context"].includes(value)) {
    return { ...local, risk: "mutating", operation, resources: shown(parsed.positionals.slice(2)), impact: "Changes the kubeconfig that later commands use." };
  }
  if (["delete-context", "delete-cluster", "delete-user"].includes(value)) {
    return { ...local, risk: "destructive", operation, resources: shown(parsed.positionals.slice(2)), reasons: ["It deletes entries from the kubeconfig."] };
  }
  return unknownVerdict("kubernetes", operation, `kubectl config ${value} is not an action Glyph knows.`, local);
}

const kubectl: ToolHandler = (input) => kubectlLike(input, input.program === "kubectl" ? "kubectl" : input.program);

const oc: ToolHandler = (input) => kubectlLike(input, "oc", (verb, parsed, base) => {
  const sub = lit(parsed.positionals[1]);
  switch (verb) {
    case "login": return { ...base, family: "kubernetes", risk: "mutating", operation: "oc login", impact: "Signs in to a cluster and stores its credentials." };
    case "logout": return { ...base, family: "kubernetes", risk: "mutating", operation: "oc logout" };
    case "whoami": return hasOption(parsed, "-t", "--show-token")
      ? { ...base, family: "kubernetes", risk: "read-only", operation: "oc whoami --show-token", sensitive: "secrets", reasons: ["It prints the session token."] }
      : { ...base, family: "kubernetes", risk: "read-only", operation: "oc whoami" };
    case "project": return sub
      ? { ...base, family: "kubernetes", risk: "mutating", operation: "oc project", resources: [sub], impact: "Switches the project for later commands." }
      : { ...base, family: "kubernetes", risk: "read-only", operation: "oc project" };
    case "projects": case "status": case "process": return { ...base, family: "kubernetes", risk: "read-only", operation: `oc ${verb}` };
    case "new-project": case "new-app": case "new-build": case "start-build": case "import-image": case "tag": case "rsync":
      return { ...base, family: "kubernetes", risk: "mutating", operation: `oc ${verb}`, resources: shown(parsed.positionals.slice(1)) };
    case "rsh": case "adm": case "observe":
      return unknownVerdict("kubernetes", `oc ${verb}`, `oc ${verb} can run arbitrary actions Glyph cannot read.`, base);
    default: return null;
  }
});

const HELM_FLAGS: Flags = flags({
  values: [
    "--kube-context", "--kubeconfig", "-n", "--namespace", "--kube-apiserver", "--kube-as-user", "--kube-as-group",
    "--kube-ca-file", "--kube-token", "--kube-tls-server-name", "--registry-config", "--repository-cache",
    "--repository-config", "--burst-limit", "--qps", "-f", "--values", "--set", "--set-string", "--set-file",
    "--set-json", "--version", "--timeout", "-o", "--output", "--revision", "--description", "--post-renderer",
    "--repo", "--username", "--password", "--ca-file", "--cert-file", "--key-file", "-l", "--selector",
    "--max", "--filter", "--history-max",
  ],
  booleans: [
    "--debug", "--kube-insecure-skip-tls-verify", "-h", "--help", "--dry-run", "--atomic", "--wait",
    "--wait-for-jobs", "--install", "-i", "--force", "--reset-values", "--reuse-values", "--create-namespace",
    "--devel", "--skip-crds", "--all", "-a", "-A", "--all-namespaces", "--keep-history", "--no-hooks",
    "--cleanup-on-fail", "--recreate-pods", "--generate-name", "-g", "--dependency-update", "--insecure-skip-tls-verify",
    "--short", "-q", "--uninstalled", "--deployed", "--failed", "--pending", "--superseded", "--plain-http",
  ],
});

const HELM_READ = new Set(["list", "ls", "status", "history", "hist", "show", "inspect", "search", "template", "lint", "version", "env", "verify", "diff", "help", "completion"]);

const helm: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, HELM_FLAGS);
  const { targets, selectors } = kubeTargets(input, parsed, { contextFlags: ["--kube-context"], contextEnv: "HELM_KUBECONTEXT", serverFlags: ["--kube-apiserver"] });
  const base = { family: "helm" as const, infrastructure: true, targets, selectors };
  const verbWord = parsed.positionals[0];
  if (!verbWord) return { ...base, risk: "read-only", operation: "helm", infrastructure: false, targets: [] };
  if (verbWord.dynamic || dynamicBefore(parsed, 0)) return unknownVerdict("helm", "helm", "The helm subcommand is chosen when the command runs.", base);
  const unknownFlag = unknownBefore(parsed, 0);
  if (unknownFlag) return unknownVerdict("helm", "helm", `helm option ${unknownFlag} is not one Glyph knows, and it comes before the subcommand.`, base);
  const verb = verbWord.value;
  const operation = `helm ${verb}`;
  const resources = shown(parsed.positionals.slice(1));
  const sub = lit(parsed.positionals[1]);
  if (verb === "get") {
    const sensitive: SensitiveKind = "secrets";
    return { ...base, risk: "read-only", operation: `${operation}${sub ? ` ${sub}` : ""}`, resources: shown(parsed.positionals.slice(2)), sensitive,
      reasons: ["Release values and manifests can contain credentials."] };
  }
  if (HELM_READ.has(verb)) {
    const local = verb === "template" || verb === "lint" || verb === "version" || verb === "env" || verb === "help" || verb === "completion" || verb === "show" || verb === "inspect" || verb === "search" || verb === "verify";
    return { ...base, risk: "read-only", operation, resources, infrastructure: !local, targets: local ? [] : targets };
  }
  if (verb === "install" || verb === "upgrade") {
    if (dryRun(parsed)) return { ...base, risk: "read-only", operation: `${operation} (dry run)`, resources };
    if (hasOption(parsed, "--force")) return { ...base, risk: "destructive", operation: `${operation} --force`, resources, reasons: ["helm --force replaces resources by deleting and recreating them."] };
    return { ...base, risk: "mutating", operation, resources, impact: "Installs or changes a release in the cluster." };
  }
  if (verb === "rollback" || verb === "test") return { ...base, risk: "mutating", operation, resources };
  if (verb === "uninstall" || verb === "delete" || verb === "del" || verb === "un") {
    if (dryRun(parsed)) return { ...base, risk: "read-only", operation: `${operation} (dry run)`, resources };
    return { ...base, risk: "destructive", operation, resources, impact: "Removes a release and the resources it created.", reasons: ["helm uninstall deletes a release."] };
  }
  const local = { ...base, infrastructure: false, targets: [] };
  if (verb === "repo") {
    if (sub === "list" || sub === "ls") return { ...local, risk: "read-only", operation: "helm repo list" };
    if (sub === "add" || sub === "update" || sub === "up" || sub === "remove" || sub === "rm" || sub === "index") return { ...local, risk: "mutating", operation: `helm repo ${sub}` };
  }
  if (verb === "dependency" || verb === "dep") {
    if (sub === "list" || sub === "ls") return { ...local, risk: "read-only", operation: "helm dependency list" };
    if (sub === "update" || sub === "up" || sub === "build") return { ...local, risk: "mutating", operation: `helm dependency ${sub}` };
  }
  if (verb === "plugin") {
    if (sub === "list" || sub === "ls") return { ...local, risk: "read-only", operation: "helm plugin list" };
    return unknownVerdict("helm", `helm plugin${sub ? ` ${sub}` : ""}`, "Helm plugins are programs Glyph cannot read.", local);
  }
  if (verb === "package" || verb === "pull" || verb === "fetch" || verb === "create") return { ...local, risk: "mutating", operation };
  if (verb === "push") return { ...local, risk: "mutating", operation, infrastructure: true, impact: "Publishes a chart to a registry." };
  if (verb === "registry") return { ...local, risk: "mutating", operation: `helm registry${sub ? ` ${sub}` : ""}` };
  return unknownVerdict("helm", operation, `helm ${verb} is a plugin or a subcommand Glyph does not know.`, base);
};


/** kubectx, kubens: switch the current context or namespace. */
const kubectx: ToolHandler = (input) => {
  const args = input.args;
  const target = args[0];
  const name = input.program;
  if (!target || (!target.dynamic && (target.value === "-c" || target.value === "--current" || target.value === "-h" || target.value === "--help"))) {
    return { family: "kubernetes", risk: "read-only", operation: name };
  }
  if (target.dynamic) return unknownVerdict("kubernetes", name, `${name} switches to a target chosen when the command runs.`, { targets: [{ kind: "kubernetes-context", value: null, source: "command" }] });
  if (target.value === "-d") return { family: "kubernetes", risk: "destructive", operation: `${name} -d`, infrastructure: true, resources: shown(args.slice(1)), reasons: ["It deletes kubeconfig entries."] };
  const targets: TargetDraft[] = name === "kubectx"
    ? [{ kind: "kubernetes-context", value: target.value === "-" ? null : target.value, source: "command" }]
    : [{ kind: "kubernetes-context", value: null, source: "default" }];
  return { family: "kubernetes", risk: "mutating", operation: name, infrastructure: true, targets, resources: [target.value],
    impact: name === "kubectx" ? "Switches the Kubernetes context for later commands." : "Switches the namespace for later commands." };
};

/** Tools that act on the current Kubernetes context with ordinary verbs. */
const kubeGeneric: ToolHandler = (input) => {
  const verdict = genericVerbs(input, "kubernetes");
  const parsed = parseArgs(input.args, KUBE_FLAGS);
  const { targets, selectors } = kubeTargets(input, parsed, { contextFlags: ["--context", "--kube-context"], serverFlags: ["--server", "-s"] });
  return { ...verdict, targets, selectors: [...selectors, ...(verdict.selectors ?? [])] };
};

const kustomize: ToolHandler = (input) => {
  const verb = lit(input.args.find((word) => !word.value.startsWith("-")));
  if (verb === "build" || verb === "version" || verb === "help" || verb === "cfg" && lit(input.args[1]) === "cat" || verb === null && input.args.length <= 1) {
    return { family: "kubernetes", risk: "read-only", operation: `kustomize${verb ? ` ${verb}` : ""}` };
  }
  if (verb === "edit" || verb === "create" || verb === "fix" || verb === "init") return { family: "kubernetes", risk: "mutating", operation: `kustomize ${verb}`, writes: true };
  return { family: "kubernetes", risk: "unknown", operation: `kustomize${verb ? ` ${verb}` : ""}`, reasons: ["It is not a kustomize command Glyph knows."] };
};

const stern: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, KUBE_FLAGS);
  const { targets, selectors } = kubeTargets(input, parsed, { contextFlags: ["--context"], serverFlags: [] });
  return { family: "kubernetes", risk: "read-only", operation: "stern", sensitive: "data", infrastructure: true, targets, selectors,
    resources: shown(parsed.positionals), reasons: ["Container logs can contain customer data."] };
};

const k9s: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags({ values: ["--context", "-n", "--namespace", "--kubeconfig", "-c", "--command", "-l", "--logLevel"], booleans: ["--readonly", "-A", "--all-namespaces", "--headless", "--crumbsless"] }));
  const { targets, selectors } = kubeTargets(input, parsed, { contextFlags: ["--context"], serverFlags: [] });
  if (hasOption(parsed, "--readonly") && literalOnly(parsed)) return { family: "kubernetes", risk: "read-only", operation: "k9s --readonly", infrastructure: true, targets, selectors };
  return unknownVerdict("kubernetes", "k9s", "k9s is interactive; Glyph cannot see what you do in it.", { targets, selectors });
};

/* ── Containers ─────────────────────────────────────────────────────────── */

const DOCKER_GLOBAL = flags({
  values: ["--context", "-c", "--host", "-H", "--config", "-l", "--log-level", "--tlscacert", "--tlscert", "--tlskey"],
  booleans: ["-D", "--debug", "--tls", "--tlsverify", "-v", "--version", "-h", "--help"],
});

const DOCKER_RUN = flags({
  values: [
    "-e", "--env", "--env-file", "-v", "--volume", "--mount", "-p", "--publish", "--name", "--network", "--net", "-u",
    "--user", "-w", "--workdir", "--entrypoint", "-l", "--label", "--cpus", "-m", "--memory", "--platform", "--pull",
    "--restart", "--hostname", "-h", "--add-host", "--dns", "--cap-add", "--cap-drop", "--device", "--gpus", "--ipc",
    "--pid", "--log-driver", "--log-opt", "--security-opt", "--shm-size", "--tmpfs", "--ulimit", "--userns",
    "--volumes-from", "--health-cmd", "--expose", "--link", "--runtime", "--stop-signal", "--stop-timeout", "--cidfile",
    "-a", "--attach", "--detach-keys", "--uts", "--cgroupns", "--ip", "--ip6", "--label-file", "--network-alias",
    "--sysctl", "--group-add", "--memory-swap", "--cpu-shares", "--cpuset-cpus", "--device-cgroup-rule",
  ],
  booleans: ["-i", "-t", "-d", "--rm", "--privileged", "--init", "-P", "--publish-all", "--read-only", "--interactive", "--tty", "--detach", "--no-healthcheck", "-q", "--quiet", "--disable-content-trust", "--oom-kill-disable"],
});

/* What a new container gets of the host beyond its own folders: the host's
   process, network, IPC, UTS, user or cgroup namespace, added capabilities,
   devices, a disabled security profile, or a bind mount of the host root, a
   system folder, the users' homes, credentials or the Docker socket. Any of
   them reaches past the container, so Glyph asks. */
const DOCKER_HOST_NAMESPACES = ["--pid", "--network", "--net", "--ipc", "--uts", "--userns", "--cgroupns"] as const;
const DOCKER_SYSTEM_ROOT = /^\/(?:$|(?:etc|var|run|proc|sys|dev|boot|usr|bin|sbin|lib|lib32|lib64|libx32|root|private|System|Library|snap|cores)(?:\/|$))/;
const DOCKER_HOME_ROOT = /^\/(?:home|Users)(?:\/[^/]+)?\/?$/;

/** The host path a local volume's `device=` option binds, from its options
 *  (`device=/srv/data`, with `type=none,o=bind`, or a host disk such as
 *  /dev/sda1): undefined when there is none or it is not a path here. */
function volumeDevice(options: readonly string[]): string | undefined {
  for (const option of options) {
    const device = /^\s*device\s*=\s*(.*)$/i.exec(option)?.[1].trim();
    if (device !== undefined && /^[/.~]/.test(device)) return device;
  }
  return undefined;
}

/** The host folder a -v or --mount value binds: undefined for a named
 *  volume or tmpfs, null when it cannot be read. */
function dockerBindSource(name: string, value: string | null): string | null | undefined {
  if (value === null) return null;
  if (name === "--mount") {
    const fields = new Map<string, string>();
    const volumeOptions: string[] = [];
    // The value is CSV: a field may be quoted, to hold a comma.
    for (const part of value.replace(/"/g, "").split(",")) {
      const eq = part.indexOf("=");
      const key = (eq < 0 ? part : part.slice(0, eq)).trim().toLowerCase();
      const field = eq < 0 ? "" : part.slice(eq + 1).trim();
      if (key === "volume-opt") volumeOptions.push(field);
      else fields.set(key, field);
    }
    const type = fields.get("type") ?? "volume";
    if (type === "tmpfs" || type === "npipe") return undefined;
    const source = fields.get("source") ?? fields.get("src");
    if (type === "volume") return volumeDevice(volumeOptions) ?? (source === undefined || !/^[/.~]/.test(source) ? undefined : source);
    return source === undefined || source === "" ? null : source;
  }
  const source = value.split(":")[0];
  return /^[/.~]/.test(source) ? source : undefined;
}

function dockerHostPath(source: string): boolean {
  // /./etc and /. are /etc and /.
  const path = source.replace(/\/+/g, "/").replace(/\/\.(?=\/|$)/g, "");
  return path === "" || DOCKER_SYSTEM_ROOT.test(path) || DOCKER_HOME_ROOT.test(path) || /docker\.sock/.test(path)
    || /(?:^|\/)\.\.(?:\/|$)/.test(path) || sensitiveReadPath(path) || sensitiveReadPath(`${path.replace(/\/$/, "")}/`);
}

function dockerHostAccess(parsed: ParsedArgs): { reasons: string[]; paths: (string | null)[] } {
  const reasons: string[] = [];
  const paths: (string | null)[] = [];
  if (hasOption(parsed, "--privileged")) reasons.push("--privileged gives the container the host’s devices and capabilities.");
  for (const name of DOCKER_HOST_NAMESPACES) {
    if (optionValues(parsed, name).some((value) => value === null || /^host$/i.test(value) || /^container:/i.test(value))) {
      reasons.push(`${name} shares a namespace with the host or another container.`);
    }
  }
  if (optionValues(parsed, "--cap-add").length) reasons.push("--cap-add gives the container extra privileges.");
  if (optionValues(parsed, "--device").length) reasons.push("--device gives the container a host device.");
  if (optionValues(parsed, "--device-cgroup-rule").length) reasons.push("--device-cgroup-rule lets the container use host devices.");
  if (optionValues(parsed, "--volumes-from").length) reasons.push("--volumes-from gives the container the volumes of another container, which can be host folders.");
  if (optionValues(parsed, "--security-opt").some((value) => value === null || /unconfined|label[=:]disable|no-new-privileges[=:]false/i.test(value))) {
    reasons.push("--security-opt turns off a security profile.");
  }
  for (const name of ["-v", "--volume", "--mount"]) {
    for (const value of optionValues(parsed, name)) {
      const source = dockerBindSource(name, value);
      if (source === undefined) continue;
      paths.push(source);
      if (source === null) reasons.push(`A ${name} host folder is chosen when the command runs.`);
      else if (dockerHostPath(source)) reasons.push(`It mounts ${source} from the host, a system folder, a home folder, credentials or the Docker socket.`);
    }
  }
  return { reasons: [...new Set(reasons)], paths };
}

const DOCKER_EXEC = flags({
  values: ["-e", "--env", "--env-file", "-u", "--user", "-w", "--workdir", "--detach-keys"],
  booleans: ["-i", "-t", "-d", "--interactive", "--tty", "--detach", "--privileged"],
});

const DOCKER_READ = new Set(["ps", "images", "inspect", "version", "info", "stats", "top", "events", "diff", "port", "search", "history", "wait", "ls", "list", "show", "df", "help"]);
const DOCKER_MUTATING = new Set([
  "create", "start", "stop", "restart", "pause", "unpause", "kill", "build", "pull", "tag", "commit", "update", "rename",
  "attach", "cp", "login", "logout", "load", "import", "save", "export", "init", "use", "connect", "disconnect",
  "scale", "deploy", "rollback", "join", "promote", "demote", "install", "enable", "disable", "upgrade", "set",
  "sign", "revoke", "annotate", "bake", "inspect-image",
]);
const DOCKER_DESTRUCTIVE = new Set(["rm", "rmi", "remove", "prune", "leave"]);
const DOCKER_ENV_INSPECT = new Set(["container", "image", "service", "secret", "config", "volume", "plugin"]);
const DOCKER_GROUPS = new Set(["container", "image", "volume", "network", "system", "builder", "buildx", "context", "swarm", "service", "stack", "secret", "config", "node", "plugin", "trust", "manifest", "checkpoint"]);
const DOCKER_CLUSTER_GROUPS = new Set(["swarm", "service", "stack", "secret", "config", "node"]);

function dockerTargets(input: ToolInput, parsed: ParsedArgs, kind: "docker" | "podman"): { targets: TargetDraft[]; selectors: Selector[] } {
  const scope = kind === "docker" ? "docker-context" : "podman-connection";
  const host = kind === "docker" ? option(parsed, "--host", "-H") : option(parsed, "--url");
  const envHost = input.env.get(kind === "docker" ? "DOCKER_HOST" : "CONTAINER_HOST");
  const context = kind === "docker" ? option(parsed, "--context", "-c") : option(parsed, "--connection", "-c");
  const envContext = input.env.get(kind === "docker" ? "DOCKER_CONTEXT" : "CONTAINER_CONNECTION");
  const selectors: Selector[] = [];
  if (host !== undefined || envHost) {
    const value = host !== undefined ? host : lit(envHost);
    selectors.push({ kind: "docker-host", value: value || null });
    return { targets: [{ kind: "other", scope, value: null, source: "command" }], selectors };
  }
  if (context !== undefined || envContext) {
    const value = context !== undefined ? context : lit(envContext);
    selectors.push({ kind: "docker-context", value: value || null });
    // Docker's default context is this computer's engine only while the
    // terminal exports no DOCKER_HOST; the review checks that (componentFor).
    if (kind === "docker" && value === "default") return { targets: [{ kind: "other", scope, value: "default", source: "default" }], selectors };
    return { targets: [{ kind: "other", scope, value: value || null, source: "command" }], selectors };
  }
  if (kind === "podman") {
    if (hasOption(parsed, "--remote", "-r")) return { targets: [{ kind: "other", scope, value: null, source: "command" }], selectors };
    return { targets: [], selectors };
  }
  if (!literalOnly(parsed)) return { targets: [{ kind: "other", scope, value: null, source: "command" }], selectors };
  return { targets: [{ kind: "other", scope, value: null, source: "default" }], selectors };
}

function containerTool(input: ToolInput, kind: "docker" | "podman"): ToolVerdict {
  const name = input.program;
  const global = kind === "docker" ? DOCKER_GLOBAL : flags(DOCKER_GLOBAL, { values: ["--connection", "--url", "--identity", "--root", "--runroot", "--storage-driver"], booleans: ["--remote", "-r"] });
  // Global options come before the subcommand; read only those first.
  const head = parseArgs(input.args, global, { commandAfter: 0 });
  const { targets, selectors } = dockerTargets(input, head, kind);
  const remoteTarget = targets.length > 0 && targets[0].source === "command";
  const base = { family: "docker" as const, targets, selectors, infrastructure: remoteTarget };
  if (head.unknown.length) return unknownVerdict("docker", name, `${name} option ${head.unknown[0].name} is not one Glyph knows, and it comes before the subcommand.`, base);
  const rest = head.rest;
  const first = rest[0];
  if (!first) return { ...base, risk: "read-only", operation: name, targets: [] };
  if (first.dynamic) return unknownVerdict("docker", name, `The ${name} subcommand is chosen when the command runs.`, base);
  let verb = first.value;
  let group: string | null = null;
  let args = rest.slice(1);
  if (verb === "compose") return compose(input, args, base, `${name} compose`);
  if (DOCKER_GROUPS.has(verb)) {
    group = verb;
    const next = args[0];
    if (!next) return { ...base, risk: "read-only", operation: `${name} ${group}` };
    if (next.dynamic) return unknownVerdict("docker", `${name} ${group}`, `The ${name} ${group} action is chosen when the command runs.`, base);
    verb = next.value;
    args = args.slice(1);
  }
  const operation = `${name} ${group ? `${group} ` : ""}${verb}`;
  const cluster = group !== null && DOCKER_CLUSTER_GROUPS.has(group);
  const common = { ...base, infrastructure: base.infrastructure || cluster };
  if (verb === "run" || (verb === "create" && group !== "context" && group !== "network" && group !== "volume" && group !== "secret" && group !== "config" && group !== "service" && group !== "builder" && group !== "buildx")) {
    const parsed = parseArgs(args, DOCKER_RUN, { commandAfter: 1 });
    const image = parsed.positionals[0];
    if (verb === "run" && option(parsed, "--entrypoint") !== undefined) {
      return unknownVerdict("docker", operation, "--entrypoint replaces the program the image runs.", { ...common, resources: shown(parsed.positionals) });
    }
    if (parsed.rest.length) input.nestedWords(parsed.rest, { container: `a new ${lit(image) ?? "image"} container` });
    const access = dockerHostAccess(parsed);
    // Bind-mounted folders are this computer's only for the local engine;
    // a remote engine's are on its host, which the target already reviews.
    return { ...common, risk: access.reasons.length ? "unknown" : "mutating", operation, resources: shown(parsed.positionals),
      impact: "Starts a new container.", reasons: access.reasons,
      ...(common.infrastructure || input.remote ? {} : { paths: access.paths }) };
  }
  if (verb === "exec") {
    const parsed = parseArgs(args, DOCKER_EXEC, { commandAfter: 1 });
    const container = lit(parsed.positionals[0]) ?? "a container";
    if (!parsed.rest.length) return unknownVerdict("docker", operation, "It has no command to run in the container.", common);
    input.nestedWords(parsed.rest, { container });
    return { ...common, risk: "mutating", operation, resources: [container], impact: `Runs a command inside ${container}.` };
  }
  const positionals = args.filter((word) => !word.value.startsWith("-"));
  const resources = shown(positionals);
  if (verb === "logs") return { ...common, risk: "read-only", operation, resources, sensitive: "data", reasons: ["Container logs can contain customer data."] };
  if (group === "context") {
    if (verb === "use") {
      const value = lit(positionals[0]);
      const switched: TargetDraft[] = value === "default" ? [] : [{ kind: "other", scope: kind === "docker" ? "docker-context" : "podman-connection", value: value || null, source: "command" }];
      return { ...common, risk: "mutating", operation, resources, infrastructure: true, targets: [...targets, ...switched], impact: "Switches the Docker context for later commands." };
    }
    if (DOCKER_READ.has(verb)) return { ...common, risk: "read-only", operation, resources, targets: [], infrastructure: false };
  }
  if (DOCKER_DESTRUCTIVE.has(verb)) {
    return { ...common, risk: "destructive", operation, resources, impact: group === "system" || verb === "prune" ? "Deletes unused containers, images, networks or volumes." : "Deletes containers, images, volumes or other objects.",
      reasons: [`${operation} deletes ${group ?? (verb === "rmi" ? "image" : "container")} data.`] };
  }
  if (verb === "push" || args.some((word) => word.value === "--push")) return { ...common, risk: "mutating", operation, resources, infrastructure: true, impact: "Publishes an image to a registry." };
  if (DOCKER_READ.has(verb)) {
    // Inspect output carries environment variables and driver options, where
    // credentials often live; a plain inspect can be a container or an image.
    const secretRead = verb === "inspect" && (group === null || DOCKER_ENV_INSPECT.has(group));
    return { ...common, risk: "read-only", operation, resources, sensitive: secretRead ? "secrets" : null,
      ...(secretRead ? { reasons: ["Its output includes environment variables or options, which often hold credentials."] } : {}) };
  }
  if (group === "volume" && verb === "create") {
    // The local driver binds a host folder or disk given as device=.
    const options = optionWords(args, ["-o"], ["--opt"]);
    const reasons: string[] = [];
    const paths: (string | null)[] = [];
    for (const word of options) {
      if (word.dynamic) { reasons.push("A volume option is chosen when the command runs; it could bind a host folder."); paths.push(null); continue; }
      const device = volumeDevice([word.value]);
      if (device === undefined) continue;
      paths.push(device);
      if (dockerHostPath(device)) reasons.push(`It makes a volume of ${device} from the host, a system folder, a home folder, credentials or the Docker socket.`);
    }
    return { ...common, risk: reasons.length ? "unknown" : "mutating", operation, resources, reasons: [...new Set(reasons)],
      ...(common.infrastructure || input.remote ? {} : { paths }) };
  }
  if (DOCKER_MUTATING.has(verb)) {
    if (verb === "login") return { ...common, risk: "mutating", operation, resources, impact: "Signs in to a registry and stores its credentials." };
    return { ...common, risk: "mutating", operation, resources };
  }
  return unknownVerdict("docker", operation, `${operation} is a plugin or a subcommand Glyph does not know.`, common);
}

const COMPOSE_FLAGS = flags({
  values: ["-f", "--file", "-p", "--project-name", "--profile", "--env-file", "--project-directory", "--ansi", "--progress", "--parallel"],
  booleans: ["--compatibility", "--dry-run", "--all-resources", "-h", "--help", "--verbose"],
});
const COMPOSE_READ = new Set(["ps", "ls", "config", "images", "top", "version", "port", "events", "stats", "wait", "help", "convert"]);
const COMPOSE_MUTATING = new Set(["up", "start", "restart", "stop", "pause", "unpause", "kill", "build", "pull", "create", "cp", "watch", "scale", "attach", "publish", "alpha"]);

function compose(input: ToolInput, args: readonly ShellWord[], base: Partial<ToolVerdict>, name: string): ToolVerdict {
  const head = parseArgs(args, COMPOSE_FLAGS, { commandAfter: 0 });
  if (head.unknown.length) return unknownVerdict("docker", name, `${name} option ${head.unknown[0].name} is not one Glyph knows.`, base);
  const verbWord = head.rest[0];
  if (!verbWord) return { ...base, family: "docker", risk: "read-only", operation: name };
  if (verbWord.dynamic) return unknownVerdict("docker", name, "The compose subcommand is chosen when the command runs.", base);
  const verb = verbWord.value;
  const operation = `${name} ${verb}`;
  const resources = shown(head.rest.slice(1).filter((word) => !word.value.startsWith("-")));
  const dry = hasOption(head, "--dry-run") && literalOnly(head) && head.rest.every((word) => !word.dynamic);
  const family = "docker" as const;
  if (verb === "logs") return { ...base, family, risk: "read-only", operation, resources, sensitive: "data", reasons: ["Container logs can contain customer data."] };
  if (verb === "config" || verb === "convert") return { ...base, family, risk: "read-only", operation, resources, sensitive: "secrets", reasons: ["The resolved compose file includes its environment values and secrets."] };
  if (COMPOSE_READ.has(verb)) return { ...base, family, risk: "read-only", operation, resources };
  if (dry && (COMPOSE_MUTATING.has(verb) || verb === "down" || verb === "rm")) return { ...base, family, risk: "read-only", operation: `${operation} (dry run)`, resources };
  if (verb === "down" || verb === "rm") {
    return { ...base, family, risk: "destructive", operation, resources, impact: "Removes the project’s containers and networks, and its volumes with -v.", reasons: [`${operation} removes containers.`] };
  }
  if (verb === "push") return { ...base, family, risk: "mutating", operation, resources, infrastructure: true, impact: "Publishes images to a registry." };
  if (verb === "run" || verb === "exec") {
    const parsed = parseArgs(head.rest.slice(1), DOCKER_RUN, { commandAfter: 1 });
    const service = lit(parsed.positionals[0]) ?? "a service";
    if (parsed.rest.length) input.nestedWords(parsed.rest, { container: `the ${service} service` });
    else if (verb === "exec") return unknownVerdict("docker", operation, "It has no command to run in the container.", base);
    return { ...base, family, risk: "mutating", operation, resources: [service] };
  }
  if (COMPOSE_MUTATING.has(verb)) return { ...base, family, risk: "mutating", operation, resources };
  return unknownVerdict("docker", operation, `${operation} is not a compose subcommand Glyph knows.`, base);
}

const docker: ToolHandler = (input) => containerTool(input, "docker");
const podman: ToolHandler = (input) => containerTool(input, "podman");
const dockerCompose: ToolHandler = (input) => {
  const parsed = parseArgs([], DOCKER_GLOBAL);
  const { targets, selectors } = dockerTargets(input, parsed, "docker");
  return compose(input, input.args, { family: "docker", targets, selectors, infrastructure: targets.length > 0 && targets[0].source === "command" }, "docker-compose");
};

/* ── Cloud CLIs ─────────────────────────────────────────────────────────── */

type CloudProviderName = "aws" | "azure" | "gcloud" | "oci" | "openstack";

function cloudTarget(provider: CloudProviderName, value: string | null | undefined, parsed: ParsedArgs, ambiguous = false): TargetDraft {
  if (value !== undefined) return { kind: "cloud-profile", scope: provider, value: value || null, source: "command", ...(ambiguous ? { ambiguous } : {}) };
  if (!literalOnly(parsed)) return { kind: "cloud-profile", scope: provider, value: null, source: "command" };
  return { kind: "cloud-profile", scope: provider, value: null, source: "default", ...(ambiguous ? { ambiguous } : {}) };
}

function envValue(input: ToolInput, ...names: string[]): string | null | undefined {
  for (const name of names) {
    const word = input.env.get(name);
    if (word) return lit(word);
  }
  return undefined;
}

const AWS_GLOBAL = flags({
  values: ["--profile", "--region", "--output", "--endpoint-url", "--query", "--color", "--ca-bundle", "--cli-read-timeout", "--cli-connect-timeout", "--cli-binary-format", "--cli-input-json", "--cli-input-yaml"],
  booleans: [
    "--debug", "--no-verify-ssl", "--no-paginate", "--no-sign-request", "--no-cli-pager", "--cli-auto-prompt",
    "--no-cli-auto-prompt", "--version", "--help", "--dry-run", "--no-dry-run", "--dryrun", "--recursive", "--quiet",
    "--with-decryption", "--no-with-decryption", "--force", "--delete", "--exact-timestamps", "--follow",
    "--human-readable", "--summarize", "--only-show-errors", "--no-progress", "--generate-cli-skeleton",
  ],
});

const AWS_READ_PREFIX = ["describe-", "list-", "get-", "head-", "lookup-", "search-", "batch-get-", "check-", "estimate-", "simulate-", "validate-", "verify-", "preview-", "filter-"];
const AWS_DESTRUCTIVE_PREFIX = ["delete-", "terminate-", "purge-", "destroy-", "drop-", "batch-delete-", "remove-all-"];
const AWS_MUTATING_PREFIX = [
  "create-", "put-", "update-", "modify-", "start-", "stop-", "reboot-", "attach-", "detach-", "associate-",
  "disassociate-", "enable-", "disable-", "register-", "deregister-", "run-", "tag-", "untag-", "set-", "add-",
  "remove-", "replace-", "reset-", "restore-", "copy-", "import-", "export-", "authorize-", "revoke-", "accept-",
  "reject-", "cancel-", "apply-", "change-", "upload-", "publish-", "allocate-", "release-", "rotate-", "schedule-",
  "rollback-", "resume-", "suspend-", "promote-", "failover-", "increase-", "decrease-", "renew-", "request-",
  "issue-", "sign-", "confirm-", "respond-", "admin-", "initiate-", "complete-", "abort-", "batch-write-",
  "batch-put-", "batch-update-", "transact-", "enter-", "exit-", "open-", "close-", "unassign-", "assign-",
  "move-", "merge-", "recover-", "refresh-", "resend-", "retry-", "rebuild-", "reload-", "redeploy-",
  "purchase-", "subscribe", "unsubscribe", "opt-in-", "send-", "deploy", "package", "encrypt", "re-encrypt",
];
const AWS_SECRET_OPERATION = /secret-value|get-parameters?(?:-by-path|-history)?$|^decrypt$|generate-data-key|assume-role|get-session-token|get-federation-token|get-login-password|get-authorization-token|^get-token$|generate-db-auth-token|create-access-key|create-login-profile|get-role-credentials|initiate-auth|get-random-password|export-credentials|get-credentials-for-identity|get-open-id-token/;
const AWS_DATA_OPERATION = /^(?:get-log-events|filter-log-events|tail|get-query-results|scan|query|get-item|batch-get-item|get-object|get-records|lookup-events|receive-message|select-object-content)$/;

/** --profile decides the AWS CLI's profile. Without it AWS_PROFILE and
 *  AWS_DEFAULT_PROFILE do, and AWS tools disagree on which wins: the AWS CLI
 *  prefers AWS_DEFAULT_PROFILE, most SDKs AWS_PROFILE. So each one the
 *  command sets counts, and the terminal's own value of one it leaves alone
 *  counts too. With neither, the terminal's selection applies. */
function awsProfileTargets(input: ToolInput, parsed: ParsedArgs, ambiguous: boolean): TargetDraft[] {
  const flag = option(parsed, "--profile");
  if (flag !== undefined) return [cloudTarget("aws", flag, parsed, ambiguous)];
  const names = (["AWS_PROFILE", "AWS_DEFAULT_PROFILE"] as const).filter((name) => input.env.has(name));
  if (!names.length) return [cloudTarget("aws", undefined, parsed, ambiguous)];
  const targets = [...new Set(names.map((name) => lit(input.env.get(name))))].map((value) => cloudTarget("aws", value, parsed, ambiguous));
  if (names.length === 1) {
    targets.push({ kind: "cloud-profile", scope: "aws", value: null, source: "default", fromShell: names[0] === "AWS_PROFILE" ? "AWS_DEFAULT_PROFILE" : "AWS_PROFILE", ...(ambiguous ? { ambiguous } : {}) });
  }
  return targets;
}

const aws: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, AWS_GLOBAL);
  const endpoint = option(parsed, "--endpoint-url");
  const targets = awsProfileTargets(input, parsed, endpoint !== undefined);
  const selectors: Selector[] = targets.filter((target) => target.source === "command").map((target) => ({ kind: "cloud-profile", scope: "aws", value: target.value }));
  const region = option(parsed, "--region") ?? envValue(input, "AWS_REGION", "AWS_DEFAULT_REGION");
  if (region !== undefined) selectors.push({ kind: "cloud-region", scope: "aws", value: region || null });
  if (endpoint !== undefined) selectors.push({ kind: "other", label: "Endpoint", value: endpoint || null });
  const base = { family: "aws" as const, infrastructure: true, targets, selectors };
  const [serviceWord, operationWord] = parsed.positionals;
  if (!serviceWord) return { ...base, risk: "read-only", operation: "aws", infrastructure: false, targets: [] };
  if (serviceWord.dynamic || dynamicBefore(parsed, 1) || (operationWord?.dynamic ?? false)) return unknownVerdict("aws", "aws", "The AWS service or operation is chosen when the command runs.", base);
  const unknownFlag = unknownBefore(parsed, 1);
  if (unknownFlag) return unknownVerdict("aws", "aws", `aws option ${unknownFlag} is not one Glyph knows, and it comes before the operation.`, base);
  const service = serviceWord.value;
  const op = operationWord?.value ?? null;
  const operation = `aws ${service}${op ? ` ${op}` : ""}`;
  const resources = awsResources(service, input.args, parsed);
  const dry = (hasOption(parsed, "--dry-run") || hasOption(parsed, "--dryrun")) && literalOnly(parsed);
  if (!op) return service === "help" ? { ...base, risk: "read-only", operation, infrastructure: false } : unknownVerdict("aws", operation, "There is no AWS operation Glyph can read.", base);
  if (op === "help" || op === "wait") return { ...base, risk: "read-only", operation, resources };
  if (service === "s3") {
    const paths = parsed.positionals.slice(2);
    if (op === "ls") return { ...base, risk: "read-only", operation, resources };
    if (op === "presign") return { ...base, risk: "read-only", operation, resources, sensitive: "secrets", reasons: ["A presigned URL grants access to the object."] };
    if (dry) return { ...base, risk: "read-only", operation: `${operation} (dry run)`, resources };
    if (op === "rm" || op === "rb") return { ...base, risk: "destructive", operation, resources, reasons: [`aws s3 ${op} deletes ${op === "rb" ? "a bucket" : "objects"}.`] };
    if (op === "sync" && hasOption(parsed, "--delete")) return { ...base, risk: "destructive", operation: `${operation} --delete`, resources, reasons: ["--delete removes files missing from the source."] };
    if (op === "cp" || op === "mv" || op === "sync" || op === "mb" || op === "website") {
      const toStdout = paths.some((word) => word.value === "-");
      const destination = paths[paths.length - 1];
      return { ...base, risk: "mutating", operation, resources, sensitive: toStdout ? "data" : null,
        writes: destination !== undefined && destination.value !== "-" && !/^s3:\/\//.test(destination.value) };
    }
    return unknownVerdict("aws", operation, `aws s3 ${op} is not an operation Glyph knows.`, base);
  }
  if (service === "configure") {
    if (op === "list" || op === "list-profiles") return { ...base, risk: "read-only", operation, infrastructure: false, targets: [] };
    if (op === "get" || op === "export-credentials") return { ...base, risk: "read-only", operation, infrastructure: false, sensitive: "secrets", reasons: ["It prints AWS credentials or settings."] };
    return { ...base, risk: "mutating", operation, infrastructure: false, impact: "Changes local AWS configuration or credentials." };
  }
  if (service === "ssm" && (op === "start-session" || op === "send-command" || op === "send-automation-signal" || op === "start-automation-execution")) {
    return unknownVerdict("aws", operation, op === "start-session" ? "It opens a shell on an instance; Glyph cannot see what runs there." : "It runs commands on instances; Glyph cannot see which.", { ...base, resources });
  }
  if ((service === "ecs" && op === "execute-command") || (service === "ec2-instance-connect") || (service === "lambda" && (op === "invoke" || op === "invoke-async"))) {
    return unknownVerdict("aws", operation, "It runs code remotely whose effects Glyph cannot see.", { ...base, resources });
  }
  if (service === "eks" && op === "update-kubeconfig") {
    return { ...base, risk: "mutating", operation, resources, sensitive: "secrets", impact: "Adds cluster credentials to your kubeconfig and switches its current context." };
  }
  if (service === "cloudformation" && op === "deploy") return { ...base, risk: "mutating", operation, resources, impact: "Creates, changes or deletes the stack’s resources." };
  const secret = AWS_SECRET_OPERATION.test(op) && (!op.startsWith("get-parameter") || hasOption(parsed, "--with-decryption"));
  const sensitive: SensitiveKind | null = secret ? "secrets" : AWS_DATA_OPERATION.test(op) ? "data" : null;
  const reasons = secret ? [`aws ${service} ${op} returns credentials or secret values.`] : sensitive === "data" ? ["The result can contain customer data."] : [];
  if (op === "scan" || op === "query" || AWS_READ_PREFIX.some((prefix) => op.startsWith(prefix)) || op === "tail") {
    if (op.startsWith("get-") && (op.includes("credentials") || op.includes("token") || op.includes("password"))) {
      return { ...base, risk: "read-only", operation, resources, sensitive: "secrets", reasons: [`aws ${service} ${op} returns credentials.`] };
    }
    return { ...base, risk: "read-only", operation, resources, sensitive, reasons };
  }
  if (dry && (AWS_MUTATING_PREFIX.some((prefix) => op.startsWith(prefix)) || AWS_DESTRUCTIVE_PREFIX.some((prefix) => op.startsWith(prefix)))) {
    return { ...base, risk: "read-only", operation: `${operation} (dry run)`, resources };
  }
  if (AWS_DESTRUCTIVE_PREFIX.some((prefix) => op.startsWith(prefix))) {
    return { ...base, risk: "destructive", operation, resources, reasons: [`aws ${service} ${op} deletes or terminates resources.`] };
  }
  if (AWS_MUTATING_PREFIX.some((prefix) => op.startsWith(prefix))) return { ...base, risk: "mutating", operation, resources, sensitive, reasons };
  return unknownVerdict("aws", operation, `aws ${service} ${op} is not an operation Glyph can classify.`, { ...base, resources });
};

const AWS_RESOURCE_FLAG = /(?:-ids?|-names?|-arns?|bucket|cluster|identifier|-url|-key|table|function|stack|repository|secret-id|instance)$/;

function awsResources(service: string, args: readonly ShellWord[], parsed: ParsedArgs): string[] {
  const resources = service === "s3" ? shown(parsed.positionals.slice(2), 4) : [];
  for (let index = 0; index < args.length; index++) {
    const word = args[index].value;
    if (!word.startsWith("--")) continue;
    const eq = word.indexOf("=");
    const name = eq > 0 ? word.slice(0, eq) : word;
    if (!AWS_RESOURCE_FLAG.test(name) || name === "--endpoint-url") continue;
    const value = eq > 0 ? word.slice(eq + 1) : args[index + 1]?.dynamic ? "(chosen at run time)" : args[index + 1]?.value;
    if (value && !value.startsWith("--")) resources.push(`${name.slice(2)} ${value}`);
    if (resources.length >= 8) break;
  }
  return resources;
}

/** Verbs shared by the command-group CLIs (az, gcloud, oci, openstack and
 *  generic infrastructure CLIs). The worst verb among the words wins, so a
 *  resource that happens to be named "list" cannot lower the risk. */
const GENERIC_READ = new Set([
  "list", "ls", "get", "show", "describe", "status", "info", "inspect", "version", "view", "whoami", "diff",
  "plan", "preview", "history", "top", "search", "explain", "validate", "lint", "check", "help", "ps", "exists",
  "wait", "query", "browse", "lookup", "print-settings", "get-value", "read", "tail", "logs", "log", "access",
  "issue", "describe-locations", "structured-search", "free-text-search", "outputs", "events", "head", "cat",
  "download", "bulk-download", "dump", "export-template", "list-locations", "list-keys", "show-connection-string",
]);
const GENERIC_MUTATING = new Set([
  "create", "apply", "deploy", "up", "install", "upgrade", "update", "set", "unset", "add", "start", "stop",
  "restart", "reboot", "scale", "sync", "push", "publish", "release", "login", "logout", "rollback", "promote",
  "import", "export", "edit", "patch", "enable", "disable", "attach", "detach", "tag", "untag", "label",
  "annotate", "approve", "reject", "cancel", "suspend", "resume", "pause", "unpause", "open", "init", "register",
  "unregister", "rename", "move", "copy", "cp", "mv", "upload", "bulk-upload", "refresh", "build", "submit",
  "trigger", "reload", "redeploy", "renew", "rotate", "regenerate", "regenerate-key", "grant", "revoke",
  "assign", "unassign", "link", "unlink", "mount", "unmount", "resize", "migrate", "rebuild"/* openstack: wipes disk */,
  "shelve", "unshelve", "lock", "unlock", "evacuate", "rescue", "unrescue", "save", "store", "launch", "action",
  "change-compartment", "activate", "activate-service-account", "configure-docker", "call", "pull", "restore",
  "undelete", "swap", "deallocate", "failover", "set-iam-policy", "add-iam-policy-binding",
  "remove-iam-policy-binding", "get-credentials", "authenticate", "setup", "generate-sas", "reset", "reset-password",
  "set-password", "rerun", "retry", "invite", "remove", "authorize",
]);
const GENERIC_DESTRUCTIVE = new Set([
  "delete", "destroy", "rm", "uninstall", "purge", "prune", "terminate", "kill", "down", "drop", "wipe", "nuke",
  "teardown", "decommission", "evict", "drain", "erase", "rb", "rmi", "flush", "bulk-delete", "reimage",
  "abandon", "delete-batch", "force-delete", "obliterate",
]);
const GENERIC_UNKNOWN = new Set(["run", "exec", "ssh", "shell", "console", "connect", "proxy", "tunnel", "port-forward", "invoke", "execute", "eval", "run-command", "rsh", "sql", "psql", "attach-shell", "serial-port", "scp-agent", "repl"]);
/* rebuild (OpenStack) wipes the server disk. */
GENERIC_MUTATING.delete("rebuild");
GENERIC_DESTRUCTIVE.add("rebuild");

type VerbScan = { risk: CommandRisk; verb: string | null; reason: string | null; index: number };

function scanVerbs(words: readonly ShellWord[]): VerbScan {
  let best: VerbScan = { risk: "read-only", verb: null, reason: null, index: -1 };
  let found = false;
  for (const [index, word] of words.entries()) {
    if (word.dynamic) continue;
    const value = word.value.toLowerCase();
    let risk: CommandRisk | null = null;
    if (GENERIC_DESTRUCTIVE.has(value) || value.startsWith("delete-")) risk = "destructive";
    else if (GENERIC_UNKNOWN.has(value)) risk = "unknown";
    else if (GENERIC_MUTATING.has(value) || /^(?:create|update|set|add|remove|enable|disable|attach|detach|start|stop|reset|rotate|regenerate|grant|revoke)-/.test(value)) risk = "mutating";
    else if (GENERIC_READ.has(value) || /^(?:list|show|get|describe|check)-/.test(value)) risk = "read-only";
    if (risk === null) continue;
    if (!found || RANK[risk] > RANK[best.risk]) best = { risk, verb: value, reason: null, index };
    found = true;
  }
  return found ? best : { risk: "unknown", verb: null, reason: "No action Glyph knows appears in it.", index: -1 };
}

/** The command path up to its first known verb, as the operation's name;
 *  the words after it are its resources. */
function verbPath(words: readonly ShellWord[], limit: number): { path: string; rest: ShellWord[] } {
  let end = Math.min(words.length, limit);
  for (const [index, word] of words.slice(0, limit).entries()) {
    if (word.dynamic) { end = index + 1; break; }
    const value = word.value.toLowerCase();
    if (GENERIC_DESTRUCTIVE.has(value) || GENERIC_UNKNOWN.has(value) || GENERIC_MUTATING.has(value) || GENERIC_READ.has(value)
      || /^(?:delete|create|update|set|add|remove|enable|disable|attach|detach|start|stop|reset|rotate|regenerate|grant|revoke|list|show|get|describe|check)-/.test(value)) {
      end = index + 1;
      break;
    }
  }
  return { path: words.slice(0, end).map((word) => word.dynamic ? "…" : word.value).join(" "), rest: words.slice(end) };
}

function secretPath(words: readonly ShellWord[]): boolean {
  return words.some((word) => !word.dynamic && SECRET_NOUN.test(word.value));
}

/** Path words before the first option: az, oci and gcloud command groups. */
function groupPath(args: readonly ShellWord[], global: Flags): { path: ShellWord[]; unknown: string | null; dynamic: boolean } {
  const path: ShellWord[] = [];
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (word.dynamic) return { path, unknown: null, dynamic: true };
    const value = word.value;
    if (value.startsWith("-")) {
      const name = value.includes("=") ? value.slice(0, value.indexOf("=")) : value;
      if (global.values.has(name)) { if (!value.includes("=")) index++; continue; }
      if (global.booleans.has(name)) continue;
      if (path.length) break;
      return { path, unknown: value, dynamic: false };
    }
    path.push(word);
  }
  return { path, unknown: null, dynamic: false };
}

function groupCli(input: ToolInput, family: "azure" | "gcloud" | "oci", name: string, global: Flags, base: Partial<ToolVerdict>, skipFirst: (first: string) => boolean): ToolVerdict {
  const { path, unknown, dynamic } = groupPath(input.args, global);
  if (unknown) return unknownVerdict(family, name, `${name} option ${unknown} is not one Glyph knows, and it comes before the command.`, base);
  if (!path.length) return dynamic
    ? unknownVerdict(family, name, `The ${name} command is chosen when the command runs.`, base)
    : { ...base, family, risk: "read-only", operation: name, infrastructure: false, targets: [] };
  const first = path[0].value.toLowerCase();
  const skipped = skipFirst(first) ? 1 : 0;
  const named = verbPath(path.slice(skipped), 4 - skipped);
  const operation = `${name} ${[...path.slice(0, skipped).map((word) => word.value), named.path].join(" ")}`;
  if (dynamic && path.length < 2) return unknownVerdict(family, operation, `Part of the ${name} command is chosen when the command runs.`, base);
  const scanned = scanVerbs(path.slice(skipped));
  const secret = secretPath(path) || /token|password|credential/.test(scanned.verb ?? "");
  const resources = [...shown(named.rest, 2), ...groupResources(input.args)];
  if (scanned.risk === "unknown") {
    return unknownVerdict(family, operation, scanned.verb ? `${operation} runs or connects to something Glyph cannot see.` : `${operation} is not a command Glyph can classify.`, { ...base, resources });
  }
  const data = scanned.verb === "read" || scanned.verb === "tail" || scanned.verb === "logs" || scanned.verb === "log" || scanned.verb === "cat" || scanned.verb === "download" || scanned.verb === "bulk-download" || scanned.verb === "dump";
  const sensitive: SensitiveKind | null = secret ? "secrets" : data ? "data" : null;
  return {
    ...base, family, risk: scanned.risk, operation, resources, sensitive,
    reasons: [
      ...(scanned.risk === "destructive" ? [`${operation} deletes or stops resources.`] : []),
      ...(secret ? ["It handles credentials, keys or secret values."] : data ? ["The result can contain customer data."] : []),
    ],
  };
}

function groupResources(args: readonly ShellWord[]): string[] {
  const resources: string[] = [];
  for (let index = 0; index < args.length; index++) {
    const word = args[index].value;
    const match = /^--?(name|n|resource-group|g|ids?|instance-id|bucket-name|compartment-id|zone|project|cluster|server|vm|image|database|db|stack|secret|key|vault-name)$/.exec(word);
    if (!match) continue;
    const value = args[index + 1];
    if (value) resources.push(`${match[1]} ${value.dynamic ? "(chosen at run time)" : value.value}`);
    if (resources.length >= 6) break;
  }
  return resources;
}

const AZ_GLOBAL = flags({ values: ["--subscription", "-o", "--output", "--query"], booleans: ["--debug", "--verbose", "--only-show-errors", "-h", "--help"] });
const AZ_PARSE = flags(AZ_GLOBAL, { values: ["-m", "-g", "-n", "-u"], booleans: ["--yes", "-y", "--no-wait", "--all"], valuePrefixes: ["--"] });

const az: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, AZ_PARSE);
  const subscription = option(parsed, "--subscription");
  const target = cloudTarget("azure", subscription, parsed);
  const selectors: Selector[] = target.source === "command" ? [{ kind: "cloud-profile", scope: "azure", value: target.value }] : [];
  const base = { family: "azure" as const, infrastructure: true, targets: [target], selectors };
  const { path } = groupPath(input.args, AZ_GLOBAL);
  const head = path.map((word) => word.value.toLowerCase());
  if (head[0] === "login") return { ...base, risk: "mutating", operation: "az login", infrastructure: false, impact: "Signs in and stores Azure credentials." };
  if (head[0] === "logout") return { ...base, risk: "mutating", operation: "az logout", infrastructure: false };
  if (head[0] === "account" && head[1] === "set") return { ...base, risk: "mutating", operation: "az account set", impact: "Switches the subscription for later commands." };
  if (head[0] === "account" && head[1] === "get-access-token") return { ...base, risk: "read-only", operation: "az account get-access-token", sensitive: "secrets", reasons: ["It prints an access token."] };
  if (head[0] === "aks" && head[1] === "get-credentials") return { ...base, risk: "mutating", operation: "az aks get-credentials", sensitive: "secrets", impact: "Adds cluster credentials to your kubeconfig and switches its current context." };
  if (head[0] === "rest") {
    const method = (option(parsed, "--method", "-m") ?? "get")?.toLowerCase() ?? null;
    if (method === "get" || method === "head") return { ...base, risk: "read-only", operation: "az rest" };
    return method === "delete"
      ? { ...base, risk: "destructive", operation: "az rest", reasons: ["It sends a DELETE request to the Azure API."] }
      : unknownVerdict("azure", "az rest", "It sends a request to the Azure API whose effect Glyph cannot read.", base);
  }
  if (head[0] === "config" || head[0] === "extension" || head[0] === "configure" || head[0] === "version" || head[0] === "find" || head[0] === "upgrade") {
    const scanned = scanVerbs(path.slice(1));
    const risk = head[0] === "version" || head[0] === "find" ? "read-only" : head[0] === "configure" || head[0] === "upgrade" ? "mutating" : scanned.risk;
    return { ...base, risk, operation: `az ${head.join(" ")}`, infrastructure: false, targets: [] };
  }
  return groupCli(input, "azure", "az", AZ_GLOBAL, base, () => false);
};

const GCLOUD_GLOBAL = flags({
  values: ["--project", "--configuration", "--account", "--impersonate-service-account", "--verbosity", "--format", "--filter", "--flatten", "--billing-project", "--trace-token", "--region", "--zone"],
  booleans: ["--quiet", "-q", "--log-http", "--user-output-enabled", "--no-user-output-enabled", "-h", "--help"],
});
const GCLOUD_TRACKS = new Set(["alpha", "beta", "preview"]);

const gcloud: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags(GCLOUD_GLOBAL, { valuePrefixes: ["--"] }));
  const project = option(parsed, "--project", "--configuration") ?? envValue(input, "CLOUDSDK_CORE_PROJECT", "CLOUDSDK_ACTIVE_CONFIG_NAME");
  const account = option(parsed, "--impersonate-service-account");
  const target = cloudTarget("gcloud", project, parsed, account !== undefined);
  const selectors: Selector[] = target.source === "command" ? [{ kind: "cloud-profile", scope: "gcloud", value: target.value }] : [];
  const region = option(parsed, "--region", "--zone");
  if (region !== undefined) selectors.push({ kind: "cloud-region", scope: "gcloud", value: region || null });
  const base = { family: "gcloud" as const, infrastructure: true, targets: [target], selectors };
  const words = input.args.filter((word) => !GCLOUD_TRACKS.has(word.value));
  const { path } = groupPath(words, GCLOUD_GLOBAL);
  const head = path.map((word) => word.value.toLowerCase());
  if (head[0] === "auth") {
    if (head[1]?.startsWith("print-") || head[2]?.startsWith("print-")) return { ...base, risk: "read-only", operation: `gcloud ${head.slice(0, 3).join(" ")}`, sensitive: "secrets", reasons: ["It prints an access or identity token."] };
    if (head[1] === "list") return { ...base, risk: "read-only", operation: "gcloud auth list", infrastructure: false };
    return { ...base, risk: "mutating", operation: `gcloud ${head.slice(0, 3).join(" ")}`, infrastructure: false, impact: "Changes stored Google Cloud credentials." };
  }
  if (head[0] === "config") {
    if (head[1] === "set" || head[1] === "unset" || (head[1] === "configurations" && (head[2] === "activate" || head[2] === "create"))) {
      const value = head[1] === "set" && head[2] === "project" ? lit(path[3]) : head[2] === "activate" ? lit(path[3]) : undefined;
      const targets = value !== undefined ? [target, { kind: "cloud-profile" as const, scope: "gcloud", value: value || null, source: "command" as const }] : [target];
      return { ...base, targets, risk: "mutating", operation: `gcloud ${head.slice(0, 3).join(" ")}`, impact: "Switches the Google Cloud project or configuration for later commands." };
    }
    if (head[1] === "configurations" && head[2] === "delete") return { ...base, risk: "destructive", operation: "gcloud config configurations delete", infrastructure: false };
    return { ...base, risk: "read-only", operation: `gcloud ${head.slice(0, 3).join(" ")}`, infrastructure: false, targets: [] };
  }
  if (head[0] === "info" || head[0] === "version" || head[0] === "help" || head[0] === "cheat-sheet" || head[0] === "topic") return { ...base, risk: "read-only", operation: `gcloud ${head[0]}`, infrastructure: false, targets: [] };
  if (head[0] === "init" || head[0] === "components") return { ...base, risk: "mutating", operation: `gcloud ${head.slice(0, 2).join(" ")}`, infrastructure: false };
  // The first word is always a command group (compute, run, deploy, sql…),
  // even when it reads like a verb.
  return groupCli({ ...input, args: words }, "gcloud", "gcloud", GCLOUD_GLOBAL, base, () => true);
};

const gsutil: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags({ values: ["-o", "-h", "-p", "-u"], booleans: ["-m", "-d", "-D", "-q", "-i"] }));
  const target = cloudTarget("gcloud", option(parsed, "-p") ?? envValue(input, "CLOUDSDK_CORE_PROJECT"), parsed);
  const base = { family: "gcloud" as const, infrastructure: true, targets: [target] };
  const verbWord = parsed.positionals[0];
  if (!verbWord || verbWord.dynamic) return unknownVerdict("gcloud", "gsutil", "The gsutil command is chosen when the command runs.", base);
  const verb = verbWord.value;
  const operation = `gsutil ${verb}`;
  const resources = shown(parsed.positionals.slice(1));
  if (["ls", "du", "stat", "hash", "version", "help", "ver"].includes(verb)) return { ...base, risk: "read-only", operation, resources };
  if (verb === "cat") return { ...base, risk: "read-only", operation, resources, sensitive: "data", reasons: ["Object contents can contain customer data."] };
  if (verb === "signurl") return { ...base, risk: "read-only", operation, resources, sensitive: "secrets", reasons: ["A signed URL grants access to objects."] };
  if (verb === "rm" || verb === "rb") return { ...base, risk: "destructive", operation, resources, reasons: [`gsutil ${verb} deletes ${verb === "rb" ? "a bucket" : "objects"}.`] };
  if (verb === "rsync") {
    const rest = parseArgs(input.args.slice(input.args.indexOf(verbWord) + 1), flags({ values: ["-x", "-y", "-j"], booleans: ["-d", "-r", "-R", "-c", "-n", "-e", "-u", "-C", "-P", "-i"] }));
    if (hasOption(rest, "-n") && literalOnly(rest)) return { ...base, risk: "read-only", operation: `${operation} (dry run)`, resources };
    if (hasOption(rest, "-d")) return { ...base, risk: "destructive", operation: `${operation} -d`, resources, reasons: ["-d deletes files missing from the source."] };
    return { ...base, risk: "mutating", operation, resources };
  }
  if (["cp", "mv", "mb", "acl", "defacl", "iam", "setmeta", "lifecycle", "versioning", "web", "cors", "label", "notification", "retention", "kms", "compose", "rewrite"].includes(verb)) return { ...base, risk: "mutating", operation, resources };
  return unknownVerdict("gcloud", operation, `gsutil ${verb} is not a command Glyph knows.`, base);
};

const bq: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags({ values: ["--project_id", "--location", "--format", "--dataset_id", "--max_rows", "-n", "--parameter"], booleans: ["--use_legacy_sql", "--nouse_legacy_sql", "--dry_run", "-f", "--force", "-r", "--recursive", "--quiet", "-q", "--headless"] }));
  const target = cloudTarget("gcloud", option(parsed, "--project_id") ?? envValue(input, "CLOUDSDK_CORE_PROJECT"), parsed);
  const base = { family: "gcloud" as const, infrastructure: true, targets: [target] };
  const verbWord = parsed.positionals[0];
  if (!verbWord || verbWord.dynamic) return unknownVerdict("gcloud", "bq", "The bq command is chosen when the command runs.", base);
  const verb = verbWord.value;
  const operation = `bq ${verb}`;
  const resources = shown(parsed.positionals.slice(1));
  if (verb === "query") {
    if (hasOption(parsed, "--dry_run") && literalOnly(parsed)) return { ...base, risk: "read-only", operation: `${operation} (dry run)` };
    const sql = parsed.positionals.slice(1).map((word) => word.dynamic ? null : word.value);
    if (sql.some((value) => value === null) || !sql.length) return unknownVerdict("gcloud", operation, "The query is chosen when the command runs.", base);
    const verdict = classifySql(sql.join(" "));
    return { ...base, risk: verdict.risk, operation, sensitive: "data", reasons: [verdict.reason, "Query results can contain customer data."] };
  }
  if (["ls", "show", "version", "help", "wait"].includes(verb)) return { ...base, risk: "read-only", operation, resources };
  if (verb === "head") return { ...base, risk: "read-only", operation, resources, sensitive: "data", reasons: ["Table rows can contain customer data."] };
  if (verb === "rm") return { ...base, risk: "destructive", operation, resources, reasons: ["bq rm deletes a dataset, table or model."] };
  if (["mk", "load", "cp", "extract", "insert", "update", "partition", "cancel", "truncate", "undelete", "add-iam-policy-binding", "set-iam-policy", "remove-iam-policy-binding"].includes(verb)) {
    return { ...base, risk: verb === "truncate" ? "destructive" : "mutating", operation, resources };
  }
  return unknownVerdict("gcloud", operation, `bq ${verb} is not a command Glyph knows.`, base);
};

const OCI_GLOBAL = flags({ values: ["--profile", "--config-file", "--region", "--auth", "--output", "--query", "--endpoint", "--cert-bundle", "--connection-timeout", "--read-timeout"], booleans: ["--debug", "-d", "--no-retry", "-?", "-h", "--help", "--raw-output"] });

const ociCli: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, flags(OCI_GLOBAL, { valuePrefixes: ["--"] }));
  const profile = option(parsed, "--profile") ?? envValue(input, "OCI_CLI_PROFILE");
  const target = cloudTarget("oci", profile, parsed, option(parsed, "--config-file") !== undefined || envValue(input, "OCI_CLI_CONFIG_FILE") !== undefined);
  const selectors: Selector[] = target.source === "command" ? [{ kind: "cloud-profile", scope: "oci", value: target.value }] : [];
  const region = option(parsed, "--region") ?? envValue(input, "OCI_CLI_REGION");
  if (region !== undefined) selectors.push({ kind: "cloud-region", scope: "oci", value: region || null });
  const base = { family: "oci" as const, infrastructure: true, targets: [target], selectors };
  const { path } = groupPath(input.args, OCI_GLOBAL);
  const head = path.map((word) => word.value.toLowerCase());
  if (head[0] === "setup" || head[0] === "session") {
    return { ...base, risk: head[1] === "validate" ? "read-only" : "mutating", operation: `oci ${head.slice(0, 2).join(" ")}`, infrastructure: false, impact: "Changes local Oracle Cloud configuration or credentials." };
  }
  if (head[0] === "secrets" || (head[0] === "vault" && head.includes("secret"))) {
    return { ...groupCli(input, "oci", "oci", OCI_GLOBAL, base, () => false), sensitive: "secrets", reasons: ["It reads or changes vault secrets."] };
  }
  if (head[0] === "os" && head[1] === "object" && head[2] === "get") {
    return { ...base, risk: "mutating", operation: "oci os object get", sensitive: "data", writes: true, reasons: ["Object contents can contain customer data."] };
  }
  return groupCli(input, "oci", "oci", OCI_GLOBAL, base, () => false);
};

const OPENSTACK_GLOBAL = flags({
  values: ["-f", "--format", "-c", "--column", "--max-width", "--sort-column", "--sort-ascending", "--log-file"],
  booleans: ["--debug", "-v", "--verbose", "-q", "--quiet", "--insecure", "--os-beta-command", "--fit-width", "--noindent", "--print-empty", "-h", "--help", "--version", "--no-cache"],
  valuePrefixes: ["--os-"],
});

const openstack: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, OPENSTACK_GLOBAL);
  const cloud = option(parsed, "--os-cloud") ?? envValue(input, "OS_CLOUD");
  const explicitAuth = hasOption(parsed, "--os-auth-url", "--os-token", "--os-project-name", "--os-project-id") || envValue(input, "OS_AUTH_URL", "OS_PROJECT_NAME", "OS_PROJECT_ID") !== undefined;
  const target = cloudTarget("openstack", cloud, parsed, explicitAuth);
  if (cloud === undefined && explicitAuth) target.value = null;
  const selectors: Selector[] = target.source === "command" ? [{ kind: "cloud-profile", scope: "openstack", value: target.value }] : [];
  const region = option(parsed, "--os-region-name") ?? envValue(input, "OS_REGION_NAME");
  if (region !== undefined) selectors.push({ kind: "cloud-region", scope: "openstack", value: region || null });
  const base = { family: "openstack" as const, infrastructure: true, targets: [target], selectors };
  const positionals = parsed.positionals;
  if (!positionals.length) return parsed.dynamic.length
    ? unknownVerdict("openstack", "openstack", "The OpenStack command is chosen when the command runs.", base)
    : unknownVerdict("openstack", "openstack", "openstack without a command opens an interactive shell.", base);
  // Options Glyph does not know may swallow or expose words; the worst verb
  // among all words wins, so a misread value can only raise the risk.
  const named = verbPath(positionals, 3);
  const operation = `openstack ${named.path}`;
  const scanned = scanVerbs(positionals);
  const secret = secretPath(positionals.slice(0, 3)) || (lit(positionals[0]) === "token" && lit(positionals[1]) === "issue");
  const data = lit(positionals[0]) === "console" && lit(positionals[1]) === "log";
  const resources = shown(named.rest, 4);
  if (scanned.risk === "unknown") return unknownVerdict("openstack", operation, scanned.verb ? `${operation} connects to or runs something Glyph cannot see.` : `${operation} is not a command Glyph can classify.`, { ...base, resources });
  return { ...base, risk: scanned.risk, operation, resources, sensitive: secret ? "secrets" : data ? "data" : null,
    reasons: [
      ...(scanned.risk === "destructive" ? [`${operation} deletes or wipes resources.`] : []),
      ...(secret ? ["It handles tokens, credentials or secrets."] : data ? ["Console logs can contain customer data."] : []),
    ] };
};

/* ── Terraform, OpenTofu, Terragrunt, Pulumi ───────────────────────────── */

const TF_FLAGS = flags({
  values: ["-chdir", "-var", "-var-file", "-target", "-replace", "-out", "-state", "-state-out", "-backup", "-parallelism", "-lock-timeout", "-backend-config", "-from-module", "-plugin-dir", "-filter", "-test-directory"],
  booleans: [
    "-auto-approve", "-destroy", "-json", "-raw", "-no-color", "-check", "-diff", "-recursive", "-upgrade",
    "-reconfigure", "-migrate-state", "-force-copy", "-force", "-compact-warnings", "-detailed-exitcode",
    "-refresh-only", "-input", "-lock", "-refresh", "-get", "-list", "-write", "-help", "-version", "-v",
    "--version", "--help", "-h", "-no-tests", "-light",
  ],
});

function terraformCore(input: ToolInput, name: string, args: readonly ShellWord[], extraTargets: TargetDraft[] = [], workingDir?: string | null): ToolVerdict {
  const parsed = parseArgs(args, TF_FLAGS);
  const envWorkspace = input.env.get("TF_WORKSPACE");
  const positionals = parsed.positionals;
  const verbWord = positionals[0];
  const sub = lit(positionals[1]);
  let workspace: TargetDraft = envWorkspace
    ? { kind: "terraform-workspace", value: lit(envWorkspace) || null, source: "command" }
    : literalOnly(parsed) ? { kind: "terraform-workspace", value: null, source: "default" } : { kind: "terraform-workspace", value: null, source: "command" };
  const selectors: Selector[] = [];
  const chdir = option(parsed, "-chdir") ?? workingDir;
  if (chdir !== undefined) selectors.push({ kind: "terraform-folder", value: chdir || null });
  if (workspace.source === "command") selectors.push({ kind: "terraform-workspace", value: workspace.value });
  const folder = chdir !== undefined ? { path: chdir || null, moves: false } : undefined;
  const base = () => ({ family: "terraform" as const, infrastructure: true, targets: [workspace, ...extraTargets], selectors, folder });
  if (!verbWord) return { ...base(), risk: "read-only", operation: name, infrastructure: false, targets: [] };
  if (verbWord.dynamic || dynamicBefore(parsed, 0)) return unknownVerdict("terraform", name, `The ${name} command is chosen when the command runs.`, base());
  const unknownFlag = unknownBefore(parsed, 0);
  if (unknownFlag) return unknownVerdict("terraform", name, `${name} option ${unknownFlag} is not one Glyph knows, and it comes before the command.`, base());
  const verb = verbWord.value;
  const operation = `${name} ${verb}`;
  const resources = [
    ...optionValues(parsed, "-target").map((value) => value === null ? "a target chosen at run time" : `target ${value}`),
    ...optionValues(parsed, "-replace").map((value) => value === null ? "a replacement chosen at run time" : `replace ${value}`),
  ];
  const local = { ...base(), infrastructure: false };
  switch (verb) {
    case "version": case "-version": case "-v": case "--version": case "help": case "-help": case "providers": case "graph": case "validate": case "metadata": case "modules":
      return { ...local, risk: "read-only", operation, targets: [] };
    case "fmt":
      return hasOption(parsed, "-check") && literalOnly(parsed)
        ? { ...local, risk: "read-only", operation: `${operation} -check`, targets: [] }
        : { ...local, risk: "mutating", operation, targets: [], writes: true, impact: "Rewrites Terraform files in place." };
    case "plan":
      return { ...base(), risk: "read-only", operation: hasOption(parsed, "-destroy") ? `${operation} -destroy` : operation, resources,
        impact: "Reads state and providers to compare them with the configuration. Nothing is changed.", writes: option(parsed, "-out") !== undefined };
    case "show":
      return { ...base(), risk: "read-only", operation, sensitive: "secrets", reasons: ["State and plans can contain credentials and secret values."] };
    case "output":
      return { ...base(), risk: "read-only", operation, sensitive: "secrets", reasons: ["Outputs can contain credentials and secret values."] };
    case "console":
      return unknownVerdict("terraform", operation, "terraform console is interactive.", base());
    case "init": {
      const migrate = hasOption(parsed, "-migrate-state", "-reconfigure", "-force-copy");
      return { ...base(), risk: "mutating", operation, infrastructure: migrate, impact: migrate ? "Initialises and changes where state is stored." : "Downloads providers and modules into this folder." };
    }
    case "get":
      return { ...local, risk: "mutating", operation, targets: [] };
    case "login": case "logout":
      return { ...local, risk: "mutating", operation, targets: [], impact: "Changes stored Terraform credentials." };
    case "apply": {
      if (hasOption(parsed, "-destroy")) return { ...base(), risk: "destructive", operation: `${operation} -destroy`, resources, reasons: [`${name} apply -destroy destroys every resource in the workspace.`] };
      const reasons = hasOption(parsed, "-auto-approve") ? [`-auto-approve skips ${name}’s own confirmation.`] : [];
      return { ...base(), risk: "mutating", operation, resources, reasons, impact: "Creates, changes or destroys whatever the plan contains." };
    }
    case "destroy":
      return { ...base(), risk: "destructive", operation, resources, reasons: [`${name} destroy destroys the resources it manages.`] };
    case "import": case "refresh": case "taint": case "untaint": case "force-unlock":
      return { ...base(), risk: "mutating", operation, resources: shown(positionals.slice(1)) };
    case "test":
      return { ...base(), risk: "mutating", operation, impact: "Tests can create and destroy real infrastructure." };
    case "state": {
      if (!sub) return unknownVerdict("terraform", operation, "The state action is not one Glyph can read.", base());
      const stateOperation = `${operation} ${sub}`;
      if (sub === "list") return { ...base(), risk: "read-only", operation: stateOperation };
      if (sub === "show" || sub === "pull") return { ...base(), risk: "read-only", operation: stateOperation, sensitive: "secrets", reasons: ["State can contain credentials and secret values."] };
      if (sub === "rm" || sub === "push") return { ...base(), risk: "destructive", operation: stateOperation, resources: shown(positionals.slice(2)), reasons: [sub === "rm" ? "It removes resources from state." : "It overwrites the stored state."] };
      if (sub === "mv" || sub === "replace-provider" || sub === "identities") return { ...base(), risk: sub === "identities" ? "read-only" : "mutating", operation: stateOperation, resources: shown(positionals.slice(2)) };
      return unknownVerdict("terraform", stateOperation, `${name} state ${sub} is not an action Glyph knows.`, base());
    }
    case "workspace": {
      if (!sub) return unknownVerdict("terraform", operation, "The workspace action is not one Glyph can read.", base());
      const workspaceOperation = `${operation} ${sub}`;
      if (sub === "list" || sub === "show") return { ...base(), risk: "read-only", operation: workspaceOperation, infrastructure: false };
      const named = positionals[2];
      if (sub === "select" || sub === "new") {
        workspace = { kind: "terraform-workspace", value: lit(named) || null, source: "command" };
        return { ...base(), risk: "mutating", operation: workspaceOperation, resources: shown(positionals.slice(2)), impact: "Switches the Terraform workspace for later commands in this folder." };
      }
      if (sub === "delete") return { ...base(), risk: "destructive", operation: workspaceOperation, resources: shown(positionals.slice(2)), reasons: ["It deletes a workspace and, with -force, its state."] };
      return unknownVerdict("terraform", workspaceOperation, `${name} workspace ${sub} is not an action Glyph knows.`, base());
    }
    default:
      return unknownVerdict("terraform", operation, `${name} ${verb} is not a command Glyph knows.`, base());
  }
}

const terraform: ToolHandler = (input) => terraformCore(input, input.program === "tofu" ? "tofu" : "terraform", input.args);

/** Terragrunt options Glyph skips; the working folder ones are kept as the
 *  folder the command acts in. */
const TERRAGRUNT_SKIPPED = /^--(?:terragrunt-[\w-]+|non-interactive|log-level|working-dir)(?:=|$)/;
const TERRAGRUNT_FOLDER = /^--(?:terragrunt-working-dir|working-dir)(?:=|$)/;

const terragrunt: ToolHandler = (input) => {
  let workingDir: string | null | undefined;
  const args: ShellWord[] = [];
  for (let index = 0; index < input.args.length; index++) {
    const word = input.args[index];
    if (TERRAGRUNT_FOLDER.test(word.value)) {
      if (word.value.includes("=")) workingDir = word.dynamic ? null : word.value.slice(word.value.indexOf("=") + 1);
      else { const value = input.args[++index]; workingDir = !value || value.dynamic ? null : value.value; }
      continue;
    }
    if (word.dynamic && TERRAGRUNT_SKIPPED.test(word.value)) { args.push(word); continue; }
    if (!TERRAGRUNT_SKIPPED.test(word.value)) args.push(word);
  }
  const first = lit(args[0]);
  if (first === "run-all" || first === "run") {
    let rest = args.slice(1);
    const all = first === "run-all" || rest.some((word) => word.value === "--all" || word.value === "-a");
    rest = rest.filter((word) => word.value !== "--all" && word.value !== "-a" && word.value !== "--");
    const verdict = terraformCore(input, "terragrunt", rest, [], workingDir);
    return all ? { ...verdict, operation: `${verdict.operation} (all modules)`, reasons: [...(verdict.reasons ?? []), "It runs in every module below this folder."] } : verdict;
  }
  if (first === "hclfmt" || first === "hcl") return { family: "terraform", risk: "mutating", operation: `terragrunt ${first}`, writes: true };
  if (first === "render-json" || first === "output-module-groups" || first === "graph-dependencies" || first === "validate-inputs" || first === "info" || first === "find" || first === "list") {
    return { family: "terraform", risk: "read-only", operation: `terragrunt ${first}` };
  }
  return terraformCore(input, "terragrunt", args, [], workingDir);
};

const PULUMI_FLAGS = flags({ values: ["-s", "--stack", "-C", "--cwd", "--color", "-m", "--message", "--target", "--config", "-c", "--parallel", "-p", "--secrets-provider"], booleans: ["-y", "--yes", "--skip-preview", "--show-secrets", "-f", "--force", "--json", "-j", "--refresh", "--non-interactive", "--diff", "--emoji", "--yes-really"] });

const pulumi: ToolHandler = (input) => {
  const parsed = parseArgs(input.args, PULUMI_FLAGS);
  const stack = option(parsed, "-s", "--stack") ?? envValue(input, "PULUMI_STACK");
  const target: TargetDraft = stack !== undefined
    ? { kind: "other", scope: "pulumi-stack", value: stack || null, source: "command" }
    : { kind: "other", scope: "pulumi-stack", value: null, source: literalOnly(parsed) ? "default" : "command" };
  const base = { family: "pulumi" as const, infrastructure: true, targets: [target] };
  const verbWord = parsed.positionals[0];
  if (!verbWord) return { ...base, risk: "read-only", operation: "pulumi", infrastructure: false, targets: [] };
  if (verbWord.dynamic || unknownBefore(parsed, 0)) return unknownVerdict("pulumi", "pulumi", "The pulumi command is not one Glyph can read.", base);
  const verb = verbWord.value;
  const sub = lit(parsed.positionals[1]);
  const operation = `pulumi ${verb}${sub && ["stack", "config", "state", "plugin"].includes(verb) ? ` ${sub}` : ""}`;
  const showSecrets = hasOption(parsed, "--show-secrets");
  switch (verb) {
    case "preview": case "pre": return { ...base, risk: "read-only", operation };
    case "up": case "update": return { ...base, risk: "mutating", operation, impact: "Creates, changes or deletes the stack’s resources." };
    case "destroy": case "down": return { ...base, risk: "destructive", operation, reasons: ["pulumi destroy deletes every resource in the stack."] };
    case "refresh": case "cancel": case "import": return { ...base, risk: "mutating", operation };
    case "login": case "logout": return { ...base, risk: "mutating", operation, infrastructure: false };
    case "whoami": case "about": case "version": case "help": return { ...base, risk: "read-only", operation, infrastructure: false, targets: [] };
    case "logs": return { ...base, risk: "read-only", operation, sensitive: "data", reasons: ["Logs can contain customer data."] };
    case "stack":
      if (!sub || sub === "ls" || sub === "history" || sub === "graph") return { ...base, risk: "read-only", operation };
      if (sub === "output" || sub === "export") return { ...base, risk: "read-only", operation, sensitive: showSecrets || sub === "export" ? "secrets" : null };
      if (sub === "rm") return { ...base, risk: "destructive", operation, reasons: ["pulumi stack rm deletes a stack."] };
      if (sub === "select") {
        const next = parsed.positionals[2];
        return { ...base, risk: "mutating", operation, targets: [target, { kind: "other", scope: "pulumi-stack", value: lit(next) || null, source: "command" }], impact: "Switches the Pulumi stack for later commands." };
      }
      return { ...base, risk: "mutating", operation };
    case "config":
      if (!sub || sub === "get") return { ...base, risk: "read-only", operation, sensitive: "secrets", reasons: ["Configuration can contain decrypted secrets."] };
      return { ...base, risk: "mutating", operation };
    case "state":
      if (sub === "delete") return { ...base, risk: "destructive", operation, reasons: ["It removes resources from the stack’s state."] };
      return { ...base, risk: "mutating", operation };
    default: return unknownVerdict("pulumi", `pulumi ${verb}`, `pulumi ${verb} is not a command Glyph knows.`, base);
  }
};

/* ── Generic infrastructure CLIs ────────────────────────────────────────── */

/** Infrastructure CLIs Glyph knows by name but not command by command. The
 *  account or target they act on is never identified, so protection is
 *  reviewed at minimum; the worst verb among the words sets the risk. */
export function genericVerbs(input: ToolInput, family: ToolVerdict["family"] = "infrastructure-cli", options: { local?: boolean } = {}): ToolVerdict {
  const name = input.program;
  const parsed = parseArgs(input.args, flags({}));
  const positionals = parsed.positionals;
  const target: TargetDraft = { kind: "other", scope: name.replace(/[^a-z0-9-]/g, "-").replace(/^-+/, "").slice(0, 64) || "cli", value: null, source: "command" };
  const base = { family, infrastructure: !options.local, targets: options.local ? [] : [target] };
  if (!positionals.length) {
    const versionOnly = input.args.length === 1 && ["--version", "-v", "-V", "version", "--help", "-h", "help"].includes(input.args[0].value);
    return versionOnly
      ? { ...base, risk: "read-only", operation: name, infrastructure: false, targets: [] }
      : unknownVerdict(family, name, `${name} without a command Glyph can read.`, base);
  }
  const operation = `${name} ${positionals.slice(0, 3).map((word) => word.dynamic ? "…" : word.value).join(" ")}`;
  const scanned = scanVerbs(positionals.slice(0, 4));
  const resources = shown(positionals.slice(1), 4);
  if (scanned.risk === "unknown") {
    return unknownVerdict(family, operation, scanned.verb ? `${operation} runs or connects to something Glyph cannot see.` : `${operation} is not a command Glyph can classify.`, { ...base, resources });
  }
  const secret = secretPath(positionals.slice(0, 4));
  return { ...base, risk: scanned.risk, operation, resources, sensitive: secret ? "secrets" : scanned.verb === "logs" || scanned.verb === "log" ? "data" : null,
    reasons: scanned.risk === "destructive" ? [`${operation} deletes or stops resources.`] : [] };
}

const generic: ToolHandler = (input) => genericVerbs(input);
const localManager: ToolHandler = (input) => genericVerbs(input, "infrastructure-cli", { local: true });

export const INFRA_HANDLERS: Readonly<Record<string, ToolHandler>> = {
  kubectl, oc, helm, kubectx, kubens: kubectx, stern, k9s, kustomize, flux: kubeGeneric, istioctl: kubeGeneric, linkerd: kubeGeneric, velero: kubeGeneric,
  skaffold: kubeGeneric, tilt: kubeGeneric, kubeseal: kubeGeneric, argocd: generic, kubeadm: generic,
  docker, podman, nerdctl: docker, "docker-compose": dockerCompose, "podman-compose": dockerCompose,
  aws, az, gcloud, gsutil, bq, oci: ociCli, openstack,
  terraform, tofu: terraform, terragrunt, pulumi,
  eksctl: generic, kops: generic, doctl: generic, hcloud: generic, flyctl: generic, fly: generic, heroku: generic,
  vercel: generic, netlify: generic, firebase: generic, wrangler: generic, supabase: generic, "linode-cli": generic,
  scw: generic, exo: generic, ibmcloud: generic, aliyun: generic, nomad: generic, consul: generic, packer: generic,
  vagrant: generic, cdk: generic, sam: generic, serverless: generic, sls: generic, tsh: generic, tctl: generic,
  boundary: generic, ngrok: generic, cloudflared: generic, glab: generic, railway: generic, render: generic,
  kind: localManager, minikube: localManager, k3d: localManager, colima: localManager, orb: localManager,
  orbctl: localManager, multipass: localManager, lima: localManager, limactl: localManager,
};

/* ── SQL ────────────────────────────────────────────────────────────────── */

const SQL_READ = new Set(["SELECT", "SHOW", "DESCRIBE", "DESC", "EXPLAIN", "VALUES", "TABLE", "PRAGMA", "HELP"]);
const SQL_MUTATING = new Set([
  "INSERT", "MERGE", "UPSERT", "REPLACE", "CREATE", "ALTER", "GRANT", "REVOKE", "COPY", "SET", "RESET", "BEGIN",
  "START", "COMMIT", "END", "ROLLBACK", "SAVEPOINT", "RELEASE", "VACUUM", "ANALYZE", "ANALYSE", "REINDEX",
  "CLUSTER", "LOCK", "REFRESH", "COMMENT", "SECURITY", "CHECKPOINT", "DISCARD", "LISTEN", "NOTIFY", "UNLISTEN",
  "PREPARE", "DEALLOCATE", "USE", "FLUSH", "KILL", "RENAME", "OPTIMIZE", "REPAIR", "LOAD", "IMPORT", "INSTALL",
  "UNINSTALL", "ATTACH", "DETACH", "UPDATE",
]);
const SQL_DESTRUCTIVE = new Set(["DELETE", "DROP", "TRUNCATE", "PURGE"]);
const SAFE_SQL_FUNCTIONS = new Set([
  "count", "sum", "avg", "min", "max", "coalesce", "nullif", "lower", "upper", "length", "char_length", "substring",
  "substr", "trim", "ltrim", "rtrim", "concat", "concat_ws", "now", "current_date", "current_timestamp", "date_trunc",
  "extract", "cast", "round", "floor", "ceil", "ceiling", "abs", "greatest", "least", "to_char", "to_date",
  "to_timestamp", "json_agg", "jsonb_agg", "array_agg", "string_agg", "group_concat", "row_number", "rank",
  "dense_rank", "lag", "lead", "first_value", "last_value", "version", "current_user", "current_database",
  "pg_size_pretty", "pg_database_size", "pg_relation_size", "pg_total_relation_size", "pg_table_size",
  "pg_indexes_size", "date", "time", "timestamp", "datetime", "strftime", "position", "replace", "split_part",
  "regexp_replace", "md5", "json_extract", "jsonb_extract_path", "date_part", "age", "interval", "ifnull", "iif",
  "if", "isnull", "nvl", "format", "left", "right", "lpad", "rpad", "reverse", "array_length", "unnest",
  "generate_series", "exists", "in", "any", "all", "some", "values", "over", "filter", "within", "as", "on",
  "using", "from", "select", "where", "and", "or", "not", "join", "case", "when", "then", "else", "is", "by",
  "partition", "having", "limit", "offset", "union", "intersect", "except", "distinct", "with", "lateral", "into",
  "char", "varchar", "numeric", "decimal", "int", "integer", "bigint", "float", "double", "boolean", "text",
  "database", "schema", "user", "table_name", "sqlite_version", "json", "jsonb", "row", "array", "uuid",
]);

export function classifySql(sql: string): { risk: CommandRisk; reason: string } {
  const cleaned = sql
    .replace(/'(?:[^']|'')*'/g, "''")
    .replace(/"(?:[^"]|"")*"/g, "\"x\"")
    .replace(/--[^\n]*/g, " ")
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/#[^\n]*/g, " ");
  const statements = cleaned.split(";").map((part) => part.trim()).filter(Boolean);
  if (!statements.length) return { risk: "unknown", reason: "There is no SQL statement Glyph can read." };
  let risk: CommandRisk = "read-only";
  let reason = "The SQL only reads.";
  const raise = (next: CommandRisk, text: string) => { if (RANK[next] > RANK[risk]) { risk = next; reason = text; } };
  for (const statement of statements) {
    if (statement.startsWith("\\")) {
      const meta = statement.slice(1).split(/\s+/)[0];
      if (/^(?:d[a-zA-Z+]*|l\+?|conninfo|x|timing|\?|h|q|pset|echo|encoding|set|unset|t|a)$/.test(meta)) continue;
      if (meta === "copy" || meta === "o" || meta === "out" || meta === "w") { raise("mutating", "It writes a file or copies data."); continue; }
      raise("unknown", `psql \\${meta} can run a shell command, a file or switch databases.`);
      continue;
    }
    const keyword = (/^[A-Za-z]+/.exec(statement)?.[0] ?? "").toUpperCase();
    const upper = statement.toUpperCase();
    if (SQL_DESTRUCTIVE.has(keyword)) { raise("destructive", `The SQL runs ${keyword}, which removes data or objects.`); continue; }
    if (keyword === "UPDATE") {
      raise(/\bWHERE\b/.test(upper) ? "mutating" : "destructive", /\bWHERE\b/.test(upper) ? "The SQL changes rows." : "The SQL runs UPDATE without WHERE, which overwrites every row.");
      continue;
    }
    if (keyword === "ALTER" && /\bDROP\b/.test(upper)) { raise("destructive", "The SQL runs ALTER … DROP, which removes columns or constraints."); continue; }
    if (keyword === "WITH") {
      if (/\b(?:DELETE|DROP|TRUNCATE)\b/.test(upper)) raise("destructive", "The SQL removes data inside a WITH query.");
      else if (/\b(?:INSERT|UPDATE|MERGE|ALTER|CREATE)\b/.test(upper)) raise("mutating", "The SQL changes data inside a WITH query.");
      else checkFunctions(statement, raise);
      continue;
    }
    if (keyword === "EXPLAIN" && /\bANALY[SZ]E\b/.test(upper)) { raise("unknown", "EXPLAIN ANALYZE runs the statement it explains."); continue; }
    if (SQL_READ.has(keyword)) {
      if (keyword === "SELECT" && /\bINTO\b/.test(upper)) { raise("mutating", "SELECT … INTO creates or writes a table or file."); continue; }
      if (keyword === "SELECT" && /\bFOR\s+(?:UPDATE|SHARE|NO\s+KEY\s+UPDATE)\b/.test(upper)) { raise("mutating", "SELECT … FOR UPDATE locks rows."); continue; }
      if (keyword === "PRAGMA" && /=/.test(statement)) { raise("mutating", "The PRAGMA changes a database setting."); continue; }
      checkFunctions(statement, raise);
      continue;
    }
    if (SQL_MUTATING.has(keyword)) { raise("mutating", `The SQL runs ${keyword}, which changes the database.`); continue; }
    raise("unknown", keyword ? `The SQL runs ${keyword}, which Glyph cannot classify.` : "Glyph cannot read the SQL.");
  }
  return { risk, reason };
}

function checkFunctions(statement: string, raise: (risk: CommandRisk, reason: string) => void): void {
  for (const match of statement.matchAll(/\b([A-Za-z_][\w.]*)\s*\(/g)) {
    const fn = match[1].toLowerCase().split(".").pop() ?? "";
    if (!SAFE_SQL_FUNCTIONS.has(fn)) {
      raise("unknown", `The SQL calls ${match[1]}(), a function Glyph cannot check.`);
      return;
    }
  }
}
