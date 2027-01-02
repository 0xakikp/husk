import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync(new URL("./TerminalAiComposer.css", import.meta.url), "utf8");
function rule(selector: string) {
  const start = css.indexOf("\n" + selector + " {");
  expect(start, `Missing selector ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start) + 1);
}

it("uses a two-row header without shrinking away workspace or conversation controls", () => {
  expect(rule(".composer-header")).toContain("grid-template-columns: minmax(0, 1fr) auto;");
  expect(rule(".composer-header")).toContain("grid-template-rows: 28px auto;");
  for (const selector of [".composer-title", ".composer-header-actions"]) expect(rule(selector)).toContain("grid-row: 1;");
  for (const selector of [".composer-workspace-scope-wrap", ".composer-session-picker-wrap"]) expect(rule(selector)).toContain("grid-row: 2;");
  expect(rule(".composer-header-main")).toContain("display: contents;");
  expect(css).not.toMatch(/\.composer-dock-side \.composer-workspace-scope-full\s*,/);
});

it("retains the resize and scroll boundaries while using system typography for conversation", () => {
  expect(rule(".composer-panel")).toContain("box-sizing: border-box;");
  expect(rule(".composer-dock-side")).toContain("overflow: hidden;");
  expect(rule(".composer-full")).toContain("min-height: 0;");
  expect(rule(".composer-messages")).toContain("overflow-y: auto;");
  expect(rule(".composer-messages")).toContain("min-height: 0;");
  expect(rule(".composer-resize-handle-side")).toContain("width: 9px;");
  // Its grip is the shared seam's: 2px × 24px in the edge tone at rest, drawn
  // out in the accent by transform, with no tint across the target.
  expect(rule(".composer-resize-handle-side::after")).toMatch(/width: 2px;\s*height: 24px;/);
  expect(rule(".composer-resize-handle-side::after")).toContain("background-color: var(--glyph-edge, ");
  expect(rule(".composer-resize-handle-side:active::after")).toContain("transform: translateY(-50%) scaleY(3);");
  expect(css).not.toMatch(/\n\.composer-resize-handle-side:(?:hover|active|focus-visible) \{[^}]*background/);
  expect(rule(".composer-textarea")).toContain("font-family: var(--font-sans);");
  expect(rule(".composer-code-pre")).toContain("font-family: var(--wb-mono);");
  expect(rule(".composer-textarea")).toContain("var(--composer-font-size");
});

it("keeps conversation history available in narrow windows and anchors menus inside the dock", () => {
  const declarations = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]+)\}/g)];
  const pickerRules = declarations.filter(([, selectors]) => selectors.includes(".composer-session-picker-wrap"));
  expect(pickerRules.length).toBeGreaterThan(0);
  for (const [, , body] of pickerRules) expect(body).not.toMatch(/display\s*:\s*none/);
  expect(rule(".composer-header")).toContain("position: relative;");
  for (const selector of [".composer-session-menu", ".composer-workspace-menu"]) expect(rule(selector)).toContain("box-sizing: border-box;");
  const narrow = css.slice(css.indexOf("@container (max-width: 440px)", css.indexOf("/* The dock can be deliberately narrow.")));
  for (const selector of [".composer-dock-side .composer-workspace-scope-wrap", ".composer-dock-side .composer-session-picker-wrap"]) {
    const start = narrow.indexOf(selector + " {");
    expect(start).toBeGreaterThanOrEqual(0);
    expect(narrow.slice(start, narrow.indexOf("}", start))).toContain("position: static;");
  }
  for (const selector of [".composer-dock-side .composer-workspace-menu", ".composer-dock-side .composer-session-menu"]) {
    const start = narrow.indexOf(selector + " {");
    expect(start).toBeGreaterThanOrEqual(0);
    const body = narrow.slice(start, narrow.indexOf("}", start));
    expect(body).toContain("left: 0;");
    expect(body).toMatch(/width: min\(\d+px, 100%\);/);
  }
});

it("uses flat backgrounds in default, saved gradient mode, and both themes", () => {
  expect(css).not.toMatch(/(?:linear|radial|conic)-gradient\s*\(/);
  for (const selector of [".composer-panel", '.composer-panel[data-bg-style="gradient"]', '.composer-panel[data-bg-style="solid"]', '[data-theme="light"]:not([data-glyph]) .composer-panel', '[data-theme="light"]:not([data-glyph]) .composer-panel[data-bg-style="gradient"]', '[data-theme="light"]:not([data-glyph]) .composer-panel[data-bg-style="solid"]']) {
    expect(rule(selector)).toContain("--composer-opacity");
    expect(rule(selector)).toContain("--background");
  }
  for (const mode of ["gradient", "solid"]) expect(rule(`.composer-panel[data-bg-style="${mode}"]`)).toContain("--composer-bg-color");
  expect(rule(".composer-panel")).toContain("--composer-bg-blur");
  expect(rule(".composer-panel::before")).toContain("--composer-bg-dim");
});

it("removes decorative glow from panel, briefing, prompt, status and send actions", () => {
  for (const selector of [".composer-panel", ".composer-dock-side", ".composer-dock-left", ".project-lens-card", ".composer-pulse-dot", ".composer-resize-handle-side:active::after", ".composer-send-btn:hover:not(:disabled)", ".composer-send-btn.is-stop:hover:not(:disabled)"]) {
    expect(rule(selector)).toContain("box-shadow: none;");
  }
  for (const selector of [".wb-empty-glyph", ".wb-prompt", ".wb-status-dot"]) expect(rule(selector)).toContain("text-shadow: none;");
  expect(rule('[data-theme="light"]:not([data-glyph]) .composer-panel')).toContain("box-shadow: none !important;");
});

it("keeps a neutral idle input border and a single focused border without glow", () => {
  expect(rule(".wb-composer")).toContain("border: 1px solid var(--border);");
  expect(rule('[data-theme="light"]:not([data-glyph]) .wb-composer')).toContain("border-color: var(--border);");
  for (const selector of [".wb-composer:focus-within", '[data-theme="light"]:not([data-glyph]) .wb-composer:focus-within']) {
    expect(rule(selector)).toContain("border-color: var(--primary);");
    expect(rule(selector)).toContain("box-shadow: none;");
  }
});

it("wires the new header and single composer to existing safety and context controls", () => {
  const source = readFileSync(new URL("./TerminalAiComposer.tsx", import.meta.url), "utf8");
  expect(source).toContain('className="composer-title"');
  expect(source).not.toContain('className="composer-crumb-prefix"');
  expect(source.match(/<textarea\b/g)).toHaveLength(1);
  // Phase 07 (CORE native chat.tsx): one field holds context, agent, model,
  // the Ask/Task mode and Send; the separate footer is gone.
  expect(source).not.toContain('<div className="composer-footer">');
  const toolbar = source.slice(source.indexOf('<div className="wb-composer-toolbar">'), source.indexOf('{inspectorOpen && ('));
  expect(toolbar).toContain('onClick={handleFileUpload}');
  expect(toolbar).toContain('onClick={() => setInspectorOpen(true)}');
  expect(toolbar).toContain('<ModelSwitcher busy={busy || automaticBusy} sessionId={sessionId} />');
  expect(toolbar).toContain('setActiveAgent(agent.id)');
  expect(toolbar).toContain('aria-pressed={askMode === "task"}');
  expect(toolbar).toContain('"Stop generating"');
  const submit = source.slice(source.indexOf("const submit = () => {"), source.indexOf("const submit = () => {") + 400);
  expect(submit).toContain("startRemoteDiagnosis()");
  expect(submit).toContain("void startTaskMode()");
  expect(submit).toContain("void handleSend()");
  expect(source).toContain('else if (action === "send") submit();');
  for (const control of ["<NeedsReviewIndicator", "<PendingEditsReview", "<PendingMcpActionsReview", "<ContextInspector", "terminalWorkspaceMoved &&", "validateApprovalTarget"]) expect(source).toContain(control);
});

it("retains semantic task, stop, connection and streaming accents", () => {
  expect(rule(".task-mode-card")).toContain("var(--primary)");
  expect(rule(".composer-send-btn.is-stop")).toContain("var(--destructive)");
  expect(rule(".wb-status-dot")).toContain("color: var(--primary);");
  expect(rule(".composer-pulse-dot")).toContain("background: var(--primary);");
  expect(rule(".composer-pulse-dot")).toContain("animation: pulse-dot");
});

it("draws warnings in the appearance's warning ink, readable in Light, beside their words", () => {
  for (const selector of [".project-lens-error", ".task-mode-card.is-paused .task-mode-status", ".task-mode-stage.is-review .task-mode-stage-mark"]) {
    expect(css).toContain(`\n${selector} { color: var(--glyph-status-warning, var(--status-warning)); }`);
  }
  expect(css).not.toMatch(/color:\s*#d9a93f/);
});

it("gives attachment chips one treatment, a named remove button and the shared tooltip", () => {
  const source = readFileSync(new URL("./TerminalAiComposer.tsx", import.meta.url), "utf8");
  const head = source.slice(source.indexOf('<div className="wb-composer-head">'), source.indexOf("{runPickerOpen && ("));
  // Chips are not links: no underline on the label or the preview button.
  expect(head).not.toMatch(/underline/);
  expect(head.match(/className="wb-chip-main"/g)).toHaveLength(2);
  expect(head).toContain("aria-expanded={previewChipId === item.id}");
  // Remove keeps its accessible name; the tooltip shows it on hover or focus.
  expect(head).toContain('aria-label={`Remove ${item.label}`}');
  expect(head).toContain("<ComposerTip label={`Remove ${item.label}`}>");
  // The sensitivity mark and its reasons stay on the chip.
  expect(head).toContain('aria-label="Possibly sensitive"');
  expect(head).toContain("review before sending");
  const toolbar = source.slice(source.indexOf('<div className="wb-composer-toolbar">'), source.indexOf("{inspectorOpen && ("));
  expect(toolbar).toContain('<ComposerTip label="Attach file">');
  expect(toolbar).toContain('aria-label="Attach file"');
  expect(toolbar).not.toContain('title="Attach file"');
});

it("gives conversation history the chat list's rows, heading voice and mint", () => {
  const option = rule(".composer-session-option");
  expect(option).toContain("border-radius: var(--glyph-side-row-radius");
  expect(option).toContain("gap: var(--glyph-side-row-gap");
  expect(option).toContain("padding: var(--glyph-side-row-pad-block, 6px) var(--glyph-side-row-pad-inline, 8px);");
  expect(rule(".composer-session-option:hover")).toContain("background: var(--glyph-side-row-hover");
  expect(rule(".composer-session-option.is-active")).toContain("background: var(--glyph-side-row-selected");
  expect(rule(".composer-session-option.is-active .composer-session-option-copy strong")).toContain("var(--glyph-side-row-selected-ink");
  // The conversations' mint, quiet at rest; the accent is not an icon colour here.
  expect(rule(".composer-session-option-mark")).toMatch(/color: color-mix\(in srgb, var\(--glyph-hue-glyph[^;]*var\(--glyph-hue-quiet/);
  expect(css).not.toContain(".composer-session-option.is-active .composer-session-option-mark { color: var(--glyph-accent");
  const heading = rule(".composer-session-group > p");
  expect(heading).toContain("text-transform: none;");
  expect(heading).toContain("var(--glyph-type-meta");
  // Quiet actions, not bordered chips, with a readable glyph.
  const action = rule(".composer-session-menu-actions button");
  expect(action).toContain("border: 0;");
  expect(action).toContain("min-height: var(--glyph-control-md");
  const source = readFileSync(new URL("./TerminalAiComposer.tsx", import.meta.url), "utf8");
  const menu = source.slice(source.indexOf('<div className="composer-session-menu-actions">'), source.indexOf("Open all chats"));
  expect(menu).not.toMatch(/size=\{10\}/);
  expect(menu).toContain('className="composer-session-menu-chats"');
});

it("draws the composer's menus as one floating menu with the shared rows, one focus ring and identity only on glyphs", () => {
  for (const selector of [".composer-slash-palette", ".composer-agent-menu"]) {
    expect(rule(selector)).toContain("border-radius: var(--glyph-radius-lg);");
    expect(rule(selector)).toContain("padding: var(--glyph-float-inset);");
  }
  expect(rule(".model-switcher-option")).toContain("border-radius: var(--glyph-radius-sm);");
  expect(rule(".model-switcher-option")).toContain("font-size: var(--glyph-type-row, 13px);");
  expect(css).not.toMatch(/\.model-switcher-option[^{]*\{[^}]*translateX/);
  // The shared ring (glyph.css) is the only one: no thinner composer ring.
  expect(css).not.toContain(".composer-panel button:focus-visible");
  expect(css).not.toMatch(/\.model-switcher-plan-info:focus-visible/);
  expect(rule(".composer-icon-btn")).toContain("color: var(--glyph-icon-neutral");
  expect(rule(".composer-maximize-btn.is-restore")).toContain("width: auto;");
  expect(css).toContain(".composer-workspace-scope.is-remote .composer-workspace-scope-mark { color: var(--glyph-hue-connect");
  expect(rule(".composer-scope-chip.is-elsewhere")).toContain("var(--glyph-status-warning");
  expect(css).not.toMatch(/\.composer-scope-chip[^{]*\{[^}]*#[0-9a-f]{3,6}/i);
});
