// One sidebar presentation across Files, Source Control, Remotes, Notes,
// Timeline, Workflows and the tools: the shared row material (glyph.css
// "Sidebar rows"), one heading voice, the one focus ring and the Files tree's
// columns. Stylesheet contracts only; happy-dom does not render the cascade.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const rule = (css: string, selector: string) => {
  const start = css.indexOf(`${selector} {`);
  expect(start, `Missing CSS rule: ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start) + 1);
};
const host = strip(read("./SidebarHost.css"));
const shell = strip(read("./GlyphCarbonShell.css"));
const app = strip(read("../App.css"));
const interaction = strip(read("../styles/interaction.css"));

it("selects a tree row on the shared sidebar selection, with no !important rule defeating it", () => {
  expect(rule(app, ".enode.active")).not.toContain("!important");
  expect(rule(host, ".precision-sidebar-panel .enode.active")).not.toContain("!important");
  expect(rule(host, ".precision-sidebar-panel .enode.active")).toContain("background: var(--glyph-side-row-selected, var(--bg-elev))");
  const selected = rule(shell, ":root[data-glyph] .precision-sidebar-panel .enode.active");
  expect(selected).toContain("background: var(--glyph-side-row-selected)");
  expect(selected).toContain("color: var(--glyph-side-row-selected-ink)");
  expect(rule(shell, ":root[data-glyph] .precision-sidebar-panel .enode")).toContain("border-radius: var(--glyph-side-row-radius)");
  // The same selection in Source Control, Notes and Timeline.
  expect(read("../git/SourceControlPanel.css")).toContain(".git-file-row[data-selected] { background:var(--glyph-side-row-selected,");
  expect(read("../notes/NotesView.css")).toContain('.notes-view [data-vault-item][aria-current="true"] { background: var(--glyph-side-row-selected, var(--muted)); }');
  expect(read("../timeline/TimelineView.css")).toContain(".timeline-event[data-selected] { background: var(--glyph-side-row-selected,");
});

it("keeps a selected or current row's surface under the pointer", () => {
  const exclusions = interaction.slice(interaction.indexOf(":where(:not("), interaction.indexOf("background-color: var(--row-hover-fill)"));
  for (const state of [".active", '[aria-selected="true"]', '[data-selected="true"]', "[data-current]", '[aria-current="true"]']) {
    expect(exclusions).toContain(state);
  }
  // Workflow rows are rows now, not cards that gain a frame on hover.
  expect(interaction).not.toMatch(/\.wf-library-item:hover/);
});

it("marks the current note without an edge stripe and draws Notes folders with the explorer's icon", () => {
  const notes = read("../notes/NotesView.tsx");
  expect(notes).not.toMatch(/border-l-2|border-primary|bg-primary\/\[0\.0\d+\]/);
  expect(notes.match(/aria-current=\{[^}]+\|\| undefined\}/g)?.length).toBeGreaterThanOrEqual(4);
  expect(notes).toContain("<ExplorerEntryIcon name={node.name} directory expanded={!!isExpanded} />");
  expect(notes).not.toContain("folderIconUrl");
});

it("lines the Files tree's columns up with the Working Set's and every sidebar's row inset", () => {
  const explorer = read("../explorer/FileExplorer.tsx");
  expect(explorer).toContain("const treeIndent = (depth: number) => ({ paddingLeft: `calc(var(--glyph-side-row-pad-inline, 6px) + ${depth * 12}px)` });");
  expect(explorer.match(/treeIndent\(depth\)/g)).toHaveLength(2);
  const set = read("../explorer/WorkingSet.css");
  // The inset + a 12px caret + 6px gap - 2px: a root file's icon 16px past the inset.
  expect(set).toMatch(/\.working-set-open \{[^}]*padding: 0 0 0 calc\(var\(--glyph-side-row-pad-inline, 6px\) \+ 16px\);/);
  expect(rule(host, ".precision-sidebar-panel .enode")).toContain("gap: 6px");
  expect(rule(host, ".precision-sidebar-panel .enode-caret")).toMatch(/flex: 0 0 12px;[^}]*margin-inline-end: -2px;/);
  // The Working Set's group carets start on the same inset, and every
  // sidebar's header on the content edge it makes (8px + inset): a sheet's
  // plain title, and a view's capsule icon, the capsule's own 8px inside it.
  expect(set).toMatch(/\.working-set-group-head \{[^}]*padding: 0 29px 0 var\(--glyph-side-row-pad-inline, 6px\);/);
  expect(rule(shell, ":root[data-glyph] .precision-sidebar-panel .panel-header")).toContain("padding: 3px var(--glyph-space-2) 3px calc(var(--glyph-space-2) + var(--glyph-side-row-pad-inline));");
  expect(rule(shell, ":root[data-glyph] .precision-sidebar-body .panel-header")).toContain("padding-left: var(--glyph-side-row-pad-inline);");
  expect(rule(shell, ":root[data-glyph] :is(.precision-sidebar-body, .session-outline, .context-panel) .panel-header-identity")).toContain("padding: 0 10px 0 8px;");
  expect(rule(host, ".workspace-identity")).toContain("padding: 12px 12px 8px calc(var(--glyph-space-2, 8px) + var(--glyph-side-row-pad-inline, 6px));");
});

it("ends tree rows with the Working Set's status column and shares its git colours", () => {
  const letter = rule(host, ".precision-sidebar-panel .enode-git");
  for (const declaration of ["flex: 0 0 16px", "border: 0", "background: none", "text-align: center"]) expect(letter).toContain(declaration);
  expect(host).toContain(".precision-sidebar-panel .enode > .files-entry-name { margin-inline-end: auto; }");
  for (const token of ["--glyph-git-modified", "--glyph-git-added", "--glyph-git-conflict"]) {
    expect(host).toContain(`var(${token}`);
    expect(read("../git/SourceControlPanel.css")).toContain(`var(${token}`);
  }
  expect(read("../explorer/FileExplorer.tsx")).toContain('const GIT_DISPLAY: Readonly<Record<string, string>> = { "?": "U", U: "!" };');
});

it("draws folders in the neutral folder silver in every appearance, leaving Graphite's file palette and Pitch Black's file artwork", () => {
  expect(rule(host, '.precision-sidebar-panel .explorer-entry-icon:where([data-entry-icon="folder"], [data-entry-icon="folder-open"])'))
    .toContain("color: var(--glyph-icon-folder, var(--text-muted));");
  // Files are slate, brightening on the selected row; no accent tint on icons.
  expect(rule(host, ".precision-sidebar-panel .explorer-entry-icon")).toContain("color: var(--glyph-icon-neutral, var(--text-muted));");
  expect(host).not.toMatch(/explorer-entry-icon[^{]*\{[^}]*--glyph-accent/);
  expect(host).toContain(':where(:root[data-theme="dark"][data-dark-theme="graphite"]) .precision-sidebar-panel');
  expect(host).toContain('&:where([data-entry-icon="folder"], [data-entry-icon="folder-open"]) { color: var(--glyph-icon-folder');
  // No folder rule anywhere in the sidebar takes the Files hue: that hue names the destination, not folders.
  expect(host).not.toMatch(/folder[^{}]*\{[^{}]*--glyph-hue-files/);
  // Monochrome turns Graphite's per-type palette slate as well.
  expect(host).toContain(':where(:root[data-icons="mono"]) .precision-sidebar-panel .explorer-entry-icon');
  expect(read("../explorer/ExplorerEntryIcon.css")).toContain(':root[data-theme="dark"][data-dark-theme="pitch-black"] .explorer-entry-color');
});

it("speaks in one sentence-case heading voice in every sidebar view", () => {
  // Sidebar titles (every header's, a sheet's and the capsule's in a view,
  // the contextual panel's and the Context page's) are small type at the
  // strong weight; section headings inside a panel are meta type at strong.
  // The contextual panel's view switch is a control among its header's
  // controls now, in the meta type at the medium weight.
  const title = rule(shell, ":root[data-glyph] .precision-sidebar-panel .panel-header-title");
  expect(title).toContain("font-size: var(--glyph-type-small);");
  expect(title).toContain("font-weight: var(--glyph-weight-strong);");
  const capsule = rule(shell, ":root[data-glyph] :is(.precision-sidebar-body, .session-outline, .context-panel) .panel-header-title");
  expect(capsule).toContain("font-size: var(--glyph-type-small);");
  expect(capsule).toContain("font-weight: var(--glyph-weight-strong);");
  expect(rule(strip(read("../outline/SessionOutline.css")), ".session-outline-tabs > .session-outline-tab")).toContain("font: var(--glyph-weight-medium, 500) var(--glyph-type-meta, 11px)/16px var(--font-sans);");
  const set = strip(read("../explorer/WorkingSet.css"));
  expect(rule(set, ".working-set-group-head")).toContain("font: var(--glyph-weight-strong, 600) var(--glyph-type-meta, 11px)/16px var(--font-sans);");
  // The other sidebars' section headings keep one sentence-case voice with no
  // tracking: the earlier 560 12px, or the type tokens as their owners adopt them.
  const voice = /font: (?:560 12px|var\(--glyph-weight-strong(?:, 600)?\) var\(--glyph-type-(?:meta|small)(?:, 1[12]px)?\))\/(?:16|24)px var\(--font-sans\); letter-spacing: 0;/;
  // Notes, Timeline, Workflows and the tools have adopted them: meta type at strong.
  const meta = /font: var\(--glyph-weight-strong, 600\) var\(--glyph-type-meta, 11px\)\/(?:16|24)px var\(--font-sans\); letter-spacing: 0;/;
  expect(rule(strip(read("../tools-hub/ToolsHubView.css")), ".tools-hub h3")).toMatch(meta);
  expect(rule(strip(read("../workflows/workflowLibrary.css")), ".wf-library-heading")).toMatch(meta);
  expect(rule(strip(read("../notes/NotesView.css")), ".notes-section-heading")).toMatch(meta);
  expect(rule(strip(read("../timeline/TimelineView.css")), ".timeline-day-heading")).toMatch(meta);
  expect(rule(strip(read("../remotes/RemotesView.css")), ".remote-section-heading")).toMatch(voice);
  for (const path of ["../tools-hub/ToolsHubView.css", "../workflows/workflowLibrary.css"]) expect(strip(read(path)), path).not.toContain("uppercase");
  expect(read("../notes/NotesView.tsx")).not.toMatch(/notes-section-heading[^"]*uppercase|uppercase tracking-\[0\.12em\] text-muted-foreground">\s*<HugeiconsIcon/);
  const timeline = read("../timeline/TimelineView.tsx");
  expect(timeline).toContain('<div className="timeline-day-heading">{group.label}</div>');
  expect(timeline).not.toMatch(/backdrop-blur|uppercase tracking-wider/);
});

it("leaves keyboard focus to the one shared ring instead of thinner restated ones", () => {
  const files = [
    "./SidebarHost.css", "./PanelHeader.css", "../explorer/FileExplorer.css", "../notes/NotesView.css",
    "../workflows/workflowLibrary.css", "../workflows/workflowUi.css", "../tools-hub/ToolsHubView.css",
    "../timeline/TimelineView.css",
  ];
  for (const path of files) expect(strip(read(path)), path).not.toMatch(/:focus-visible[^{]*\{[^}]*outline/);
  // The tree's treeitems are buttons, so the shared ring draws on them.
  expect(read("../styles/glyph.css")).toContain("[data-glyph] :is(button, input, textarea, select, a):focus-visible");
  expect(read("../explorer/FileExplorer.tsx")).toMatch(/<button\s+ref=\{row\}\s+type="button"\s+data-explorer-node=\{path\}\s+role="treeitem"/);
});

it("lets the Command Center's shared search card stand: no older Jump-to geometry over it", () => {
  const generic = [...shell.matchAll(/([^{}]+)\{/g)].map((match) => match[1].trim()).filter((selector) => selector.includes(".launcher-palette"));
  for (const selector of generic) expect(selector).toMatch(/\.launcher-palette\.launcher-palette-anchored/);
  expect(shell).not.toMatch(/\[cmdk-item\]|command-input/);
});

it("sets the workspace identity on the type scale in both densities, which change only its height", () => {
  // Every rule that names the selector, grouped or alone.
  const declarations = (css: string, selector: string) => [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter((match) => match[1].split(",").map((part) => part.trim()).includes(selector)).map((match) => match[2]).join("\n");
  // One geometry in every appearance, in one stylesheet.
  expect(shell).not.toContain(".workspace-identity");
  expect(declarations(host, ".workspace-identity-text strong")).toContain("font: var(--glyph-weight-strong) var(--glyph-type-title)/");
  expect(declarations(host, ".workspace-identity-text small")).toContain("font: var(--glyph-weight-text) var(--glyph-type-meta)/");
  const mark = declarations(host, ".workspace-identity-mark");
  expect(mark).toMatch(/width: 30px;\s*height: 32px;/);
  expect(mark).toContain("font: var(--glyph-weight-strong) var(--glyph-type-title)/1");
  // The initial takes the Files hue on a neutral tile: never an accent or coloured block.
  expect(mark).toContain("color: var(--glyph-hue-files");
  expect(mark).not.toMatch(/background:[^;]*(accent|hue|primary)/);
  const compact = [...host.matchAll(/([^{}]*data-density="compact"[^{}]*workspace-identity[^{}]*)\{([^}]*)\}/g)];
  expect(compact.length).toBeGreaterThan(0);
  for (const [, , body] of compact) expect(body).not.toMatch(/font|letter-spacing|width/);
});
