/** Glyph's Kubernetes inspector is read-only. Every kubectl call Glyph makes
 * for it, and for the Command Center's context list, passes this check before
 * it is sent, whichever native runner carries it. The pinned runner
 * (`kubernetes_run_command`) repeats the same check natively, so a caller in
 * the webview cannot use it to change a cluster.
 *
 * This limits what Glyph runs. It is not access control: the cluster's RBAC
 * decides what the credentials may do, and commands that run in a terminal
 * (typed, staged, from a workflow, or approved from Ask Glyph) are not
 * limited by it. Production Guard reviews the commands Glyph proposes. */

/** Verbs that only read, and for `auth` and `config` the read-only subcommands. */
const READ_VERBS = new Set(["get", "describe", "logs", "top", "events", "explain", "api-resources", "api-versions", "version"]);
const READ_SUBCOMMANDS: Readonly<Record<string, ReadonlySet<string>>> = {
  auth: new Set(["can-i", "whoami"]),
  config: new Set(["view", "current-context", "get-contexts", "get-clusters", "get-users"]),
};

/** Why Glyph refuses to run `kubectl <args>`, or null for a read. The verb must
 * come first: a leading flag, an unknown verb (which kubectl would hand to a
 * `kubectl-*` plugin) and any command that changes a cluster or a kubeconfig
 * are refused. */
export function kubernetesReadRefusal(args: readonly string[]): string | null {
  const [verb = "", sub = ""] = args;
  const allowedSubcommands = READ_SUBCOMMANDS[verb];
  if (READ_VERBS.has(verb) || allowedSubcommands?.has(sub)) return null;
  const named = verb.startsWith("-") || !verb ? "a command that does not start with a read verb" : `"kubectl ${allowedSubcommands ? `${verb} ${sub}`.trim() : verb}"`;
  return `Glyph's Kubernetes inspector only reads, so it does not run ${named}. Run changes yourself in a terminal, where your cluster's permissions (RBAC) decide what is allowed.`;
}

export const K8S_READ_ONLY_NOTE = "This inspector only reads: get, describe, logs, events, top and permission checks. Glyph refuses every other kubectl command here, in the app and again in its native runner. That limits what Glyph runs, not what your credentials allow: only your cluster’s RBAC enforces that. Commands in a terminal are not limited by it, including staged commands you run and commands you approve from Ask Glyph; Production Guard reviews the ones Glyph proposes.";
