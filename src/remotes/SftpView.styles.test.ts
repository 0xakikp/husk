import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
const css = readFileSync(new URL("./SftpView.css", import.meta.url), "utf8");
const view = readFileSync(new URL("./SftpView.tsx", import.meta.url), "utf8");

it("uses sans chrome and theme-aware statuses while preserving monospaced paths and output", () => {
  expect(css).toContain("font: var(--glyph-type-small, 12px)/1.5 var(--font-sans)");
  expect(css).toContain(".sftp-connection-state.is-connected { background: var(--status-success)");
  expect(css).toContain(".sftp-connection-state.is-disconnected { background: transparent; border: 1.5px solid var(--status-error)");
  expect(css).toMatch(/\.sftp-panel nav\s*\{[^}]*font-family: var\(--font-mono\)/);
  expect(css).toMatch(/\.sftp-panel :is\(code, pre\)\s*\{[^}]*var\(--font-mono\)/);
  expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgba\(|box-shadow:|text-shadow:/i);
});

it("speaks the sidebar heading voice in its table and transfer headings, with folders in the Files hue", () => {
  // Column headings and the transfer queue's heading: meta type at the strong
  // weight, sentence case, no tracking; no size off the scale.
  expect(css).toContain(".sftp-panel th { font: var(--glyph-weight-strong, 600) var(--glyph-type-meta, 11px)/1.5 var(--font-sans); letter-spacing: 0; text-transform: none; }");
  expect(css).toMatch(/\.sftp-transfer-queue > header \{[^}]*font-size: var\(--glyph-type-meta, 11px\); letter-spacing: 0; text-transform: none;/);
  expect(css).not.toMatch(/font-size: \d|font: \d|letter-spacing: \.0/);
  expect(view).not.toMatch(/uppercase tracking-|text-\[11\.5px\]|text-\[10px\]/);
  expect(view).toContain('<span className="sftp-transfer-title text-foreground/85">Transfer queue</span>');
  // Folders take the neutral folder silver and files the neutral slate, on the
  // icon only; the connection dot names its state for assistive technology.
  expect(css).toContain('.sftp-entry-icon[data-kind="folder"] { color: var(--glyph-icon-folder, var(--primary)); }');
  expect(css).toContain('.sftp-entry-icon[data-kind="file"] { color: var(--glyph-icon-neutral, var(--muted-foreground)); }');
  expect(view).toContain('className="sftp-entry-icon shrink-0" data-kind={entry.is_dir ? "folder" : "file"}');
  expect(view).toContain('role="img" aria-label={connected ? "Connected" : "Disconnected"}');
  expect(css).toContain(".sftp-panel .text-red-400 { color: var(--status-error); }");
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
