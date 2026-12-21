import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
const css = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
it("keeps Docker metadata, raw output and tab overflow readable without black-only surfaces", () => {
  const source = css("./docker.css");
  expect(source).toContain("font: 13px/1.5 var(--font-sans)");
  expect(source).toMatch(/\.docker-tabs \{[^}]*overflow-x: auto/);
  expect(source).toMatch(/\.docker-code \{[^}]*var\(--font-mono\)/);
  expect(source).toMatch(/\.docker-facts dd \{[^}]*overflow-wrap: anywhere/);
  expect(source).not.toMatch(/#[0-9a-f]{3,8}\b|bg-black|scrollbar-width: none/);
});
it("uses shared theme tokens in Tailscale settings without fixed blue or slate colors", () => {
  const source = css("../tailscale/TailscaleSettingsDialog.tsx");
  expect(source).toContain("CompactForm");
  expect(source).not.toMatch(/(?:bg|text|border|ring)-(?:blue|slate|white|black|neutral)/);
  expect(css("../tailscale/tailscale.css")).toContain("overflow-wrap: anywhere");
});
it("keeps Kubernetes chrome compact, semantic statuses theme-aware, and diagnostic text monospaced", () => {
  const source = css("../kubernetes/kubernetes.css");
  expect(source).toContain("font-family: var(--font-sans)");
  expect(source).toContain("min-height: 32px");
  expect(source).toContain("var(--status-warning");
  expect(source).toMatch(/\.k8s-access-diagnostics > pre \{[^}]*var\(--font-mono\)/);
});
