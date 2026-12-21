import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("utility and infrastructure toolbar geometry", () => {
  it.each([
    ["../docker/docker.css", "docker-icon-action"],
    ["../kubernetes/kubernetes.css", "k8s-icon-action"],
    ["../remotes/SftpView.css", "sftp-icon-action"],
    ["../totp/TotpDialog.css", "totp-icon-action"],
    ["../remotes/RemotesView.css", "remote-host-action"],
  ])("keeps %s icon actions at 28px without padding squeezing their glyphs", (path, hook) => {
    const source = read(path);
    const rule = source.match(new RegExp(`[^{}]*\\.${hook}\\s*\\{([^}]+)\\}`))?.[1] ?? "";
    expect(rule).toContain("box-sizing: border-box");
    expect(rule).toContain("width: 28px");
    expect(rule).toContain("height: 28px");
    expect(rule).toContain("flex: 0 0 28px");
    expect(rule).toContain("padding: 0");
    expect(source).toContain(`.${hook} > svg`);
    expect(source).toContain("width: 16px; height: 16px");
  });

  it.each([
    "../docker/DockerView.tsx", "../kubernetes/KubernetesView.tsx",
    "../tailscale/TailscaleView.tsx", "../remotes/RemotesView.tsx",
    "../plugins/PluginPanel.tsx", "../ports/PortsView.tsx",
    "../dev-tools/DevToolsView.tsx", "./ToolsHubView.tsx",
  ])("opts %s into shared header action sizing", (path) => {
    expect(read(path)).toContain("panel-header-action");
  });

  it("keeps saved SSH action space aligned with its larger targets", () => {
    const source = read("../remotes/RemotesView.css");
    expect(source).toContain("min-height: 28px; padding-inline-end: 96px");
    expect(source).toContain(".remote-connection-action, .remote-host-action");
  });

  it("does not enlarge all SVGs, status dots, file glyphs or badges", () => {
    for (const path of ["../docker/docker.css", "../kubernetes/kubernetes.css", "../remotes/SftpView.css", "../totp/TotpDialog.css", "../remotes/RemotesView.css"]) {
      expect(read(path)).not.toMatch(/(?:^|\n)\s*(?:svg|\.[\w-]+\s+svg)\s*\{/);
    }
  });
});
