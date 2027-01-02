import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
const css = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// The operational panels (Remotes, Docker, Kubernetes, Tailscale) share one
// treatment on the shared scale (geometry.css): the sidebar heading voice for
// section headings, chip action buttons at control-md, one empty-state plate,
// banners with a status-coloured rule beside their words, and the Connections
// hue on identity glyphs only.
const HEADING_VOICE = "font: var(--glyph-weight-strong, 600) var(--glyph-type-small, 12px)/16px var(--font-sans); letter-spacing: 0;";
const EMPTY_PLATE = "width: 40px; height: 40px; margin-bottom: 4px; border-radius: var(--glyph-radius-lg); background: var(--glyph-side-row-hover, var(--muted)); color: var(--glyph-hue-connect, var(--glyph-secondary, var(--muted-foreground)));";
const CHIP_BUTTON = "min-height: var(--glyph-control-md, 28px); padding: 0 10px; border: 0; border-radius: var(--glyph-radius-sm); background: var(--glyph-chip, color-mix(in srgb, var(--primary) 8%, transparent)); color: var(--glyph-chip-text, var(--foreground));";
const PANELS = {
  docker: css("./docker.css"),
  kubernetes: css("../kubernetes/kubernetes.css"),
  tailscale: css("../tailscale/tailscale.css"),
  remotes: css("../remotes/RemotesView.css"),
};

it("keeps Docker metadata, raw output and tab overflow readable without black-only surfaces", () => {
  const source = PANELS.docker;
  expect(source).toContain("font: var(--glyph-type-row, 13px)/1.5 var(--font-sans)");
  expect(source).toMatch(/\.docker-tabs \{[^}]*overflow-x: auto/);
  expect(source).toMatch(/\.docker-code \{[^}]*var\(--font-mono\)/);
  expect(source).toMatch(/\.docker-facts dd \{[^}]*overflow-wrap: anywhere/);
  expect(source).not.toMatch(/#[0-9a-f]{3,8}\b|bg-black|scrollbar-width: none/);
});
it("uses shared theme tokens in Tailscale settings without fixed blue or slate colors", () => {
  const source = css("../tailscale/TailscaleSettingsDialog.tsx");
  expect(source).toContain("CompactForm");
  expect(source).not.toMatch(/(?:bg|text|border|ring)-(?:blue|slate|white|black|neutral)/);
  expect(PANELS.tailscale).toContain("overflow-wrap: anywhere");
});
it("keeps Kubernetes chrome compact, semantic statuses theme-aware, and diagnostic text monospaced", () => {
  const source = PANELS.kubernetes;
  expect(source).toContain("font-family: var(--font-sans)");
  expect(source).toContain("min-height: var(--glyph-control-lg, 32px)");
  expect(source).toContain("var(--status-warning");
  expect(source).toMatch(/\.k8s-access-diagnostics > pre \{[^}]*var\(--font-mono\)/);
});

it("sets every operational panel on the shared scale with one heading voice, one action chip and one empty state", () => {
  for (const [name, source] of Object.entries(PANELS)) {
    // Tailscale draws no section heading: its one device list is the panel.
    if (name !== "tailscale") expect(source, `${name} heading voice`).toContain(HEADING_VOICE);
    expect(source, `${name} empty-state plate`).toContain(EMPTY_PLATE);
    // Off-scale sizes, literal weights and the old accent-or-destructive
    // colours are gone; type, controls and edges come from the tokens.
    expect(source, `${name} type scale`).not.toMatch(/font-size: \d|font-weight: \d|font: (?:560|500|600) |font: 1[0-9](?:\.5)?px/);
    expect(source, `${name} no destructive token`).not.toContain("--destructive");
    expect(source, `${name} no edge stripe in the old colour`).not.toMatch(/border-left: 2px solid/);
  }
  for (const name of ["docker", "kubernetes", "tailscale"] as const) {
    expect(PANELS[name], `${name} chip button`).toContain(CHIP_BUTTON);
  }
  // Icon actions keep the PanelHeader's pixel geometry (see
  // tools-hub/ToolbarActions.styles.test.ts); Tailscale's header actions are
  // the shared .panel-header-action.
  for (const name of ["docker", "kubernetes"] as const) {
    expect(PANELS[name], `${name} icon action`).toContain("flex: 0 0 28px; width: 28px; height: 28px; padding: 0");
  }
  expect(PANELS.docker).toContain(".docker-notice { display: grid; gap: 4px; padding: 8px 10px; border-inline-start: 2px solid var(--glyph-status-danger, var(--status-error));");
  expect(PANELS.tailscale).toContain(".tailscale-error { display: grid; gap: 6px; margin-bottom: 10px; padding: 8px 10px; border-inline-start: 2px solid var(--glyph-status-danger, var(--status-error));");
  expect(PANELS.kubernetes).toContain(".k8s-notice { display: grid; gap: 4px; padding: 8px 10px; border-inline-start: 2px solid var(--k8s-danger);");
  // Tabs share the accent indicator; section headings share the voice.
  expect(PANELS.docker).toMatch(/\.docker-tabs > button\[aria-pressed="true"\] \{[^}]*box-shadow: inset 0 -2px var\(--glyph-accent, var\(--primary\)\)/);
  expect(PANELS.kubernetes).toMatch(/\.k8s-tabs > button\[aria-pressed="true"\] \{[^}]*box-shadow: inset 0 -2px var\(--glyph-accent, var\(--primary\)\)/);
  expect(PANELS.docker).toMatch(/\.docker-section > h3 \{[^}]*var\(--glyph-type-small, 12px\)/);
  expect(PANELS.kubernetes).toMatch(/\.k8s-section > h3, \.k8s-conditions > summary \{[^}]*var\(--glyph-type-small, 12px\)/);
  expect(PANELS.kubernetes).toMatch(/\.k8s-browse-heading \{[^}]*var\(--glyph-type-small, 12px\)/);
});

it("hues identity glyphs cyan and names state in words beside a status colour, never by colour alone", () => {
  // The hue appears only as the colour of an icon selector.
  for (const [name, source] of Object.entries(PANELS)) {
    for (const line of source.split("\n").filter((line) => line.includes("--glyph-hue-connect"))) {
      expect(line, `${name}: ${line}`).toMatch(/^\.[a-z0-9-]*(?:icon|-icon[^{]*) \{ [^}]*color: var\(--glyph-hue-connect/);
    }
  }
  expect(PANELS.docker).toMatch(/\.docker-state-dot\[data-state="running"\] \{ background: var\(--glyph-status-success, var\(--status-success\)\); \}/);
  expect(PANELS.tailscale).toMatch(/\.tailscale-state-dot\[data-online="true"\] \{ background: var\(--glyph-status-success, var\(--status-success\)\); \}/);
  expect(PANELS.kubernetes).toContain('.k8s-status-dot[data-status="ok"] { background: var(--k8s-success); }');
  expect(PANELS.kubernetes).toContain("--k8s-success: var(--glyph-status-success, var(--status-success));");
  expect(PANELS.kubernetes).toContain("--k8s-danger: var(--glyph-status-danger, var(--status-error));");

  // The views draw the dots beside their words and never from the raw palette
  // or the accent; identity glyphs carry the hue classes.
  const docker = css("./DockerView.tsx") + css("./DockerDetailPanel.tsx");
  const kubernetes = css("../kubernetes/KubernetesView.tsx") + css("../kubernetes/K8sDetailCommon.tsx") + css("../kubernetes/PodDetailPanel.tsx");
  const tailscale = css("../tailscale/TailscaleView.tsx");
  for (const [name, source] of Object.entries({ docker, kubernetes, tailscale })) {
    expect(source, `${name} raw palette`).not.toMatch(/bg-(?:emerald|amber|rose)-500|className="text-primary"|bg-primary\/10|focus-visible:ring-1/);
  }
  // Inline status text still written as Tailwind palette classes resolves to
  // the status tokens inside these surfaces.
  expect(PANELS.kubernetes).toContain(".k8s-surface :is(.text-rose-400, .text-rose-500) { color: var(--k8s-danger); }");
  expect(PANELS.docker).toContain(".docker-surface .text-rose-400 { color: var(--glyph-status-danger, var(--status-error)); }");
  expect(docker).toContain('<span className="docker-state-dot" data-state={c.state === "running" ? "running" : "stopped"} aria-hidden="true" />');
  expect(docker).toContain("<span>{c.status}</span>");
  expect(docker).toContain('className="docker-header-icon"');
  expect(docker).toContain('<span className="docker-state-icon" aria-hidden="true">');
  expect(kubernetes).toContain('<span className="k8s-status-dot" data-status={status} aria-hidden="true" />');
  expect(kubernetes).toContain("sub={`${p.namespace} · ${p.status} · ${p.ready} · ${p.age}`}");
  expect(kubernetes).toContain('className="k8s-header-icon"');
  expect(kubernetes).toContain('<span className="k8s-badge" data-variant={variant}>');
  expect(kubernetes).toContain('<span className="k8s-state-icon" aria-hidden="true">');
  expect(tailscale).toContain('<span className="tailscale-state-dot" data-online={device.online ? "true" : "false"} aria-hidden="true" />');
  expect(tailscale).toContain('{device.online ? "Online" : "Offline"}');
  expect(tailscale).toContain('className="tailscale-device-icon"');
  expect(tailscale).toContain('<span className="tailscale-setup-icon" aria-hidden="true">');
});
