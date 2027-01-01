import { BRAND } from "../brand/brand";
// Existing route IDs stay valid; primary navigation groups related pages instead
// of turning each feature into another top-level category.
export const SETTINGS_AREAS = [
  { id: "config", label: "General", description: "Startup, profile, and everyday behavior", section: "general", keywords: "workspace profile name workflow routine suggestions automation session" },
  { id: "appearance", label: "Appearance", description: "Color, motion, and optional backgrounds", section: "appearance", keywords: "color opacity blur font custom css presets precision layout animations theme graphite pitch black" },
  { id: "terminal", label: "Terminal", description: "Text, cursor, and live scrollback", section: "terminal", keywords: "font shell output line height size welcome banner" },
  { id: "editor", label: "Editor & Files", description: "Code editing, browsing, and notes", section: "editor", keywords: "vim hidden minimap tab whitespace explorer notes" },
  { id: "languageServers", label: "Language servers", description: "Code intelligence, trusted folders, and running servers", section: "editor", keywords: "lsp language server rust-analyzer gopls pyright typescript kotlin clangd completion diagnostics definition references rename format trust folder" },
  { id: "models", label: "Models", description: "Assistant and model access", section: "ai", keywords: "AI api key anthropic openai claude deepseek local endpoint credentials enable" },
  { id: "permissions", label: "Permissions", description: "Context defaults and tool access", section: "ai", keywords: "AI terminal file selection budget consent approval tools production guard protection" },
  { id: "agents", label: "Agents", description: "Personas and assistant behavior", section: "ai", keywords: "AI system prompt composer instructions memory response style" },
  { id: "prompts", label: "Prompts", description: "Templates and quick actions", section: "ai", keywords: "AI slash commands" },
  { id: "connections", label: "Connections", description: "Coding agents, providers and services", section: "ai", keywords: "AI claude code codex gemini kimi cli github gh accounts git identity api providers local mcp sign in subscription" },
  { id: "mcp", label: "Integrations", description: "MCP servers and tools", section: "ai", keywords: "AI protocol arguments environment command" },
  { id: "tools", label: "Command tools", description: "CLI tools and setup", section: "tools", keywords: "install eza bat fzf" },
  { id: "sync", label: "Backup & transfer", description: "Encrypted export and import", section: "privacy", keywords: "privacy data sync cloud backup passphrase" },
  { id: "crash", label: "Privacy", description: "Saved output, retention, and crash reporting", section: "privacy", keywords: "data terminal history telemetry sentry errors consent" },
  { id: "manifest", label: `About ${BRAND.name}`, description: "Version, updates, and support", section: "about", keywords: "manifest license github" },
] as const;
export type SettingsAreaId = typeof SETTINGS_AREAS[number]["id"];
export const SETTINGS_SECTIONS = [
  { id: "general", area: "config", label: "General", description: "Startup, profile, and everyday behavior" },
  { id: "appearance", area: "appearance", label: "Appearance", description: "Color, motion, and optional backgrounds" },
  { id: "terminal", area: "terminal", label: "Terminal", description: "Text, cursor, and live scrollback" },
  { id: "editor", area: "editor", label: "Editor & Files", description: "Code editing, browsing, and notes" },
  { id: "ai", area: "models", label: "AI", description: "Models, permissions, and your assistant" },
  { id: "privacy", area: "crash", label: "Privacy & Data", description: "Control what is saved, shared, and transferred" },
] as const satisfies ReadonlyArray<{ id: string; area: SettingsAreaId; label: string; description: string }>;
export type SettingsSearchResult = { area: SettingsAreaId; label: string; target?: string; keywords: string };

// Metadata only: never index credentials, prompt contents, or user paths.
const workspaceFields = [
  ["name", "Profile name", "greeting username"],
  ["openAtStartup", "Open at startup", "launch home welcome previous workspace fresh terminal startup view dashboard"],
  ["walkthrough", "Walkthrough", "onboarding tour welcome getting started first run introduction show again"],
  ["suggestRepeatedRoutines", "Suggest repeated routines", "workflow automation successful command sequences"],
  ["ignoredRoutines", "Ignored routines", "workflow dismissals suggestions reset"],
  ["enabled", "Enable AI", "assistant chat"],
  ["vimMode", "Vim mode", "editor keybindings"],
  ["editor.cursorBlink", "Editor cursor blink", "caret"],
  ["minimap", "Editor minimap", "code overview"],
  ["stickyScroll", "Editor sticky scroll", "pin function class"],
  ["editor.fontSize", "Editor font size", "text pixels"],
  ["tabSize", "Editor tab size", "indent spaces"],
  ["wordWrap", "Editor word wrap", "long lines"],
  ["lineNumbers", "Editor line numbers", "gutter relative"],
  ["editor.cursorStyle", "Editor cursor style", "caret shape"],
  ["lineHighlight", "Editor line highlight", "rectangle border active line"],
  ["whitespace", "Editor whitespace", "spaces tabs dots"],
  ["ligatures", "Editor font ligatures", "glyphs"],
  ["bracketColors", "Editor bracket colors", "matching pairs"],
  ["smoothScroll", "Editor smooth scroll", "animation"],
  ["formatOnPaste", "Editor format on paste", "reindent"],
  ["showHiddenFiles", "Show hidden files", "explorer dotfiles"],
  ["restoreSession", "Restore session", "tabs pane splits directories startup"],
  ["welcomeBanner", "Terminal welcome greeting", "ascii banner first pane every off"],
  ["terminal.suggestions", "Command suggestions", "autocomplete autosuggest history dropdown tab zsh-autosuggestions"],
  ["terminal.cursorBlink", "Terminal cursor blink", "caret"],
  ["terminal.fontSize", "Terminal font size", "text pixels"],
  ["terminal.lineHeight", "Terminal line spacing", "row height density compact comfortable relaxed precision"],
  ["fontFamily", "Terminal font family", "typeface"],
  ["boldFont", "Terminal bold font", "text weight"],
  ["scrollback", "Terminal scrollback", "history lines"],
  ["terminalRestoreScrollback", "Restore terminal history", "scrollback output persistence restart recording plain text credentials privacy"],
  ["terminalScrollbackRetentionDays", "Terminal history retention", "scrollback output days expiration storage limits"],
  ["deleteTerminalHistory", "Delete saved terminal history", "scrollback output archive remove erase clear privacy"],
  ["clipboardHistory", "Clipboard history", "copy paste saved session off privacy password manager"],
  ["clipboardStorage", "Clipboard storage", "encrypted encryption keychain at rest saved history privacy"],
  ["sensitiveClipboardItems", "Sensitive clipboard items", "secrets tokens keys passwords review remove privacy"],
  ["clearClipboardHistory", "Clear clipboard history", "delete erase remove privacy"],
  ["terminal.cursorStyle", "Terminal cursor style", "caret shape"],
  ["errorAssist", "Explain failed commands", "terminal AI error assistant"],
  ["notesDirectory", "Notes directory", "vault folder path"],
];
const privacyTargets = new Set(["terminalRestoreScrollback", "terminalScrollbackRetentionDays", "deleteTerminalHistory", "clipboardHistory", "clipboardStorage", "sensitiveClipboardItems", "clearClipboardHistory"]);
const terminalTargets = new Set(["welcomeBanner", "fontFamily", "boldFont", "scrollback", "errorAssist"]);
const generalTargets = new Set(["name", "openAtStartup", "walkthrough", "restoreSession", "suggestRepeatedRoutines", "ignoredRoutines"]);
const editorTargets = new Set(["vimMode", "minimap", "stickyScroll", "tabSize", "wordWrap", "lineNumbers", "lineHighlight", "whitespace", "ligatures", "bracketColors", "smoothScroll", "formatOnPaste", "showHiddenFiles", "notesDirectory"]);
const permissionTargets = new Set(["contextBudget", "includeTerminal", "includeCurrentFile", "includeSelection", "workspaceFileTools", "connectedMcpTools"]);

/** Old search/deep-link targets follow their controls to the new sections. */
export function resolveSettingsArea(area: SettingsAreaId, target?: string): SettingsAreaId {
  if ((area === "config" || area === "terminal") && target === "theme") return "appearance";
  if (area === "agents" && target && permissionTargets.has(target)) return "permissions";
  if (area !== "config" || !target) return area;
  if (privacyTargets.has(target)) return "crash";
  if (target === "enabled") return "models";
  if (target.startsWith("terminal.") || terminalTargets.has(target)) return "terminal";
  if (generalTargets.has(target)) return "config";
  return target.startsWith("editor.") || editorTargets.has(target) ? "editor" : "config";
}
// Appearance targets: the Studio (previewed, applied together) and the
// immediate Ask Glyph, wallpaper folder and Custom CSS controls. Terminal
// font, size, line height, weight and cursor also appear in the Studio, but
// search sends them to their Terminal page rows so each has one result.
const appearanceFields: [target: string, label: string, keywords: string][] = [
  ["Theme", "Theme", "carbon graphite pitch black dark light surfaces material studio"],
  ["Accent", "Accent colour", "color highlight selection focus"],
  ["Terminal palette", "ANSI palette · Pitch Black", "terminal theme color colour glyph husk hacker ocean rose"],
  ["Interface font", "Interface font", "typeface typography geist inter system ui"],
  ["Density", "Interface density", "compact comfortable spacing rows tabs explorer"],
  ["Icons", "Icons", "icon colour color semantic monochrome mono slate neutral hue"],
  ["Animations", "Animations", "motion reduce transitions"],
  ["Letter spacing", "Terminal letter spacing", "tracking characters"],
  ["Terminal padding", "Terminal padding", "inset margin gutter"],
  ["Cursor colour", "Terminal cursor colour", "caret color"],
  ["Wallpaper", "Wallpaper", "background image enabled"],
  ["Wallpaper opacity", "Wallpaper opacity", "background image transparency"],
  ["Wallpaper blur", "Wallpaper blur", "background image"],
  ["Wallpaper fit", "Wallpaper fit", "background image cover contain fill"],
  ["Editor opacity", "Editor transparency", "wallpaper code editor opacity"],
  ["Wallpaper folder", "Wallpaper folder", "background images cycle switch"],
  ["Dock", "Ask Glyph dock", "AI panel side left right composer"],
  ["Side-by-side width", "Ask Glyph width", "AI panel side by side auto manual resize chat width"],
  ["Conversation text", "Ask Glyph text size", "AI conversation custom font composer"],
  ["AI opacity", "Ask Glyph opacity", "AI panel transparency composer"],
  ["AI blur", "Ask Glyph background blur", "AI panel composer"],
  ["Background dim", "Ask Glyph background dim", "AI panel tint composer"],
  ["Background style", "Ask Glyph background style", "AI panel solid composer"],
  ["Background color", "Ask Glyph background colour", "AI panel solid composer"],
  ["Custom CSS", "Custom CSS", "stylesheet overrides advanced"],
];
const entries: SettingsSearchResult[] = [
  ...SETTINGS_AREAS.map(area => ({ area: area.id, label: area.label, keywords: `${area.description} ${area.keywords}` })),
  ...workspaceFields.map(([target, label, keywords]) => ({ area: resolveSettingsArea("config", target), label, target, keywords })),
  ...appearanceFields.map(([key, label, keywords]) => ({ area: "appearance" as const, label, target: `appearance.${key}`, keywords: `appearance ${keywords}` })),
  ...["responseStyle", "globalInstructions", "personalMemory", "contextBudget", "includeTerminal", "includeCurrentFile", "includeSelection", "workspaceFileTools", "connectedMcpTools", "activeAgent"].map(target => ({ area: resolveSettingsArea("agents", target), label: target.replace(/([a-z])([A-Z])/g, (_, before: string, after: string) => `${before} ${after.toLowerCase()}`).replace(/^./, letter => letter.toUpperCase()), target, keywords: "AI agents" })),
  { area: "models", label: "Default model", target: "defaultModel", keywords: "AI provider composer" },
  { area: "crash", label: "Crash reporting", target: "crashReporting", keywords: "privacy telemetry sentry consent" },
  { area: "connections", label: "GitHub accounts", target: "connection.github", keywords: "github account gh login assign repository default workspace" },
  { area: "permissions", label: "Production Guard", target: "productionGuard", keywords: "protection level production protected reviewed execution trusted development approval infrastructure AI run commands" },
  { area: "permissions", label: "Protection assignments", target: "productionGuardAssignments", keywords: "production guard workspace folder ssh host kubernetes context kubectl cloud profile aws azure subscription gcloud project oci openstack terraform workspace docker database protected reviewed trusted" },
];
function normalize(value: string): string { return value.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim(); }
export function searchSettings(query: string): SettingsSearchResult[] {
  const tokens = normalize(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  return entries.filter(entry => {
    const area = SETTINGS_AREAS.find(area => area.id === entry.area)!;
    const haystack = normalize(`${entry.label} ${entry.target ?? ""} ${entry.keywords} ${area.label}`);
    const compact = haystack.replace(/\s+/g, "");
    return tokens.every(token => haystack.includes(token) || compact.includes(token));
  }).map((entry, index) => ({ entry, index, rank: labelRank(entry.label, query, tokens) }))
    // Matches in the setting's own name outrank keyword-only matches; ties
    // keep registration order, which follows the page layout.
    .sort((a, b) => b.rank - a.rank || a.index - b.index)
    .map(item => item.entry);
}

function labelRank(label: string, query: string, tokens: string[]): number {
  const name = normalize(label);
  const whole = normalize(query).trim();
  if (name === whole) return 4;
  if (name.startsWith(whole)) return 3;
  if (name.split(/\s+/).some(word => word.startsWith(whole))) return 2;
  return tokens.every(token => name.includes(token)) ? 1 : 0;
}
