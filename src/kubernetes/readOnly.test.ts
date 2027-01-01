import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { K8S_READ_ONLY_NOTE, kubernetesReadRefusal } from "./readOnly";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("the Kubernetes inspector's read-only boundary", () => {
  it.each([
    ["get", "pods", "-n", "team"], ["describe", "pod", "api"], ["logs", "api", "--tail=200"], ["top", "pod", "api"],
    ["events", "-n", "team"], ["explain", "pods"], ["api-resources"], ["api-versions"], ["version", "--client=true"],
    ["auth", "can-i", "list", "pods"], ["auth", "whoami"], ["config", "view", "--minify"], ["config", "current-context"],
    ["config", "get-contexts", "-o", "name"], ["config", "get-clusters"], ["config", "get-users"],
  ])("lets kubectl %s … through", (...args) => {
    expect(kubernetesReadRefusal(args)).toBeNull();
  });

  it.each([
    ["delete", "pod", "api"], ["apply", "-f", "deploy.yaml"], ["create", "ns", "x"], ["replace", "-f", "x"], ["patch", "deploy", "api"],
    ["edit", "deploy", "api"], ["scale", "deploy/api", "--replicas=0"], ["autoscale", "deploy", "api"], ["rollout", "restart", "deploy/api"],
    ["label", "pod", "api", "a=b"], ["annotate", "pod", "api", "a=b"], ["set", "image", "deploy/api", "api=x"], ["taint", "nodes", "n1", "k=v:NoSchedule"],
    ["cordon", "n1"], ["uncordon", "n1"], ["drain", "n1"], ["expose", "deploy", "api"], ["run", "x", "--image=busybox"],
    ["exec", "api", "--", "sh"], ["attach", "api"], ["cp", "api:/etc/passwd", "."], ["debug", "api"], ["port-forward", "api", "8080"],
    ["proxy"], ["cluster-info", "dump", "--output-directory=/tmp/x"], ["certificate", "approve", "csr"], ["ctx"], ["ns", "prod"],
    ["config", "use-context", "prod"], ["config", "set-context", "--current", "--namespace=x"], ["config", "set", "k", "v"],
    ["config", "unset", "k"], ["config", "delete-context", "x"], ["config", "rename-context", "a", "b"], ["config", "set-credentials", "u"],
    ["auth", "reconcile", "-f", "rbac.yaml"], ["--context=prod", "delete", "pod", "api"], ["-n", "team", "get", "pods"], [],
  ])("refuses kubectl %s …", (...args) => {
    expect(kubernetesReadRefusal(args)).toMatch(/only reads, so it does not run .*RBAC/);
  });

  it("names the refused command, and says where changes belong", () => {
    expect(kubernetesReadRefusal(["delete", "pod", "api"])).toContain('"kubectl delete"');
    expect(kubernetesReadRefusal(["config", "use-context", "prod"])).toContain('"kubectl config use-context"');
    expect(kubernetesReadRefusal(["--context=prod", "delete"])).toContain("does not start with a read verb");
  });

  it("passes every kubectl command Glyph itself builds", () => {
    const commands = ["./client.ts", "../command-palette/sources.ts"].flatMap((path) =>
      [...source(path).matchAll(/shell\(\s*["`]kubectl ([a-z][a-z-]*)(?: ([a-z][a-z-]*))?/g)].map((match) => [match[1], match[2] ?? ""]));
    expect(commands.length).toBeGreaterThan(30);
    for (const args of commands) expect(kubernetesReadRefusal(args), args.join(" ")).toBeNull();
    const access = [...source("./namespaceAccess.ts").matchAll(/\["(auth)", "([a-z-]+)"/g)];
    expect(access.length).toBeGreaterThan(0);
    for (const match of access) expect(kubernetesReadRefusal([match[1], match[2]])).toBeNull();
  });

  it("checks before either native runner is reached, in the client and in the permission check", () => {
    for (const path of ["./client.ts", "./namespaceAccess.ts"]) {
      const text = source(path);
      const check = text.indexOf("kubernetesReadRefusal(args)");
      expect(check, path).toBeGreaterThan(-1);
      expect(check, path).toBeLessThan(text.indexOf('"kubernetes_run_command"'));
      expect(check, path).toBeLessThan(text.indexOf('"shell_run_command"'));
    }
  });

  it("tells people what read-only covers, and what it does not", () => {
    expect(K8S_READ_ONLY_NOTE).toMatch(/only reads/);
    expect(K8S_READ_ONLY_NOTE).toMatch(/RBAC/);
    expect(K8S_READ_ONLY_NOTE).toMatch(/terminal/);
    expect(K8S_READ_ONLY_NOTE).toMatch(/Ask Glyph/);
    expect(source("./KubernetesView.tsx")).toContain("{K8S_READ_ONLY_NOTE}");
  });
});
