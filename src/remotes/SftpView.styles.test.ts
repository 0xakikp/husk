import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
const css = readFileSync(new URL("./SftpView.css", import.meta.url), "utf8");

it("uses sans chrome and theme-aware statuses while preserving monospaced paths and output", () => {
  expect(css).toContain("font: 12px/1.5 var(--font-sans)");
  expect(css).toContain(".sftp-connection-state.is-connected { background: var(--status-success)");
  expect(css).toContain(".sftp-connection-state.is-disconnected { background: var(--status-error)");
  expect(css).toMatch(/\.sftp-panel nav\s*\{[^}]*font-family: var\(--font-mono\)/);
  expect(css).toMatch(/\.sftp-panel :is\(code, pre\)\s*\{[^}]*var\(--font-mono\)/);
  expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba\(|box-shadow:|text-shadow:/i);
});

it("keeps navigation/data scrollbars and wraps toolbars/transfer controls at narrow pane sizes", () => {
  expect(css).toContain("container: sftp-panel / inline-size");
  expect(css).toMatch(/\.sftp-panel :is\(nav, main\)\s*\{[^}]*scrollbar-width: thin;[^}]*overscroll-behavior: contain/);
  expect(css).toMatch(/\.sftp-toolbar\s*\{[^}]*flex-wrap: wrap/);
  expect(css).toMatch(/\.sftp-transfer-queue > header\s*\{[^}]*flex-wrap: wrap;[^}]*height: auto/);
  expect(css).toContain("@container sftp-panel (max-width: 480px)");
  expect(css).toContain("flex-basis: 100%");
  expect(css).not.toContain("scrollbar-width: none");
});
