import { BRAND } from "../brand/brand";
// Existing route IDs stay valid; primary navigation groups related pages instead
// of turning each feature into another top-level category.
export const SETTINGS_AREAS = [
  { id: "config", label: "General", description: "Startup, profile, and everyday behavior", section: "general", keywords: "workspace profile name workflow routine suggestions automation session" },
  { id: "appearance", label: "Appearance", description: "Color, motion, and optional backgrounds", section: "appearance", keywords: "color opacity blur font custom css presets precision layout animations theme graphite pitch black" },
  { id: "terminal", label: "Terminal", description: "Text, cursor, and live scrollback", section: "terminal", keywords: "font shell output line height size welcome banner" },
  { id: "editor", label: "Editor & Files", description: "Code editing, browsing, and notes", section: "editor", keywords: "vim hidden minimap tab whitespace explorer notes" },
  { id: "models", label: "Models", description: "Assistant and model access", section: "ai", keywords: "AI api key anthropic openai claude deepseek local endpoint credentials enable" },
  { id: "permissions", label: "Permissions", description: "Context defaults and tool access", section: "ai", keywords: "AI terminal file selection budget consent approval tools" },
  { id: "agents", label: "Agents", description: "Personas and assistant behavior", section: "ai", keywords: "AI system prompt composer instructions memory response style" },
  { id: "prompts", label: "Prompts", description: "Templates and quick actions", section: "ai", keywords: "AI slash commands" },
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
  ["showWelcomeOnStartup", "Show welcome on startup", "launch welcome page"],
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
  ["welcomeBanner", "Terminal welcome greeting", "ascii banner"],
  ["terminal.cursorBlink", "Terminal cursor blink", "caret"],
  ["terminal.fontSize", "Terminal font size", "text pixels"],
  ["terminal.lineHeight", "Terminal line spacing", "row height density compact comfortable relaxed precision"],
  ["fontFamily", "Terminal font family", "typeface"],
  ["boldFont", "Terminal bold font", "text weight"],
  ["scrollback", "Terminal scrollback", "history lines"],
  ["terminalRestoreScrollback", "Restore terminal history", "scrollback output persistence restart recording plain text credentials privacy"],
  ["terminalScrollbackRetentionDays", "Terminal history retention", "scrollback output days expiration storage limits"],
  ["deleteTerminalHistory", "Delete saved terminal history", "scrollback output archive remove erase clear privacy"],
  ["terminal.cursorStyle", "Terminal cursor style", "caret shape"],
  ["errorAssist", "Explain failed commands", "terminal AI error assistant"],
  ["notesDirectory", "Notes directory", "vault folder path"],
];
const privacyTargets = new Set(["terminalRestoreScrollback", "terminalScrollbackRetentionDays", "deleteTerminalHistory"]);
const terminalTargets = new Set(["welcomeBanner", "fontFamily", "boldFont", "scrollback", "errorAssist"]);
const generalTargets = new Set(["name", "showWelcomeOnStartup", "restoreSession", "suggestRepeatedRoutines", "ignoredRoutines"]);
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
const appearanceFields = ["Theme", "Accent", "Enabled", "Fit", "Opacity", "Blur", "Editor opacity", "Wallpaper folder", "Animations", "Dock", "AI opacity", "Conversation text", "Background blur", "Background dim", "Background style", "Background color", "Custom CSS"];
const entries: SettingsSearchResult[] = [
  ...SETTINGS_AREAS.map(area => ({ area: area.id, label: area.label, keywords: `${area.description} ${area.keywords}` })),
  ...workspaceFields.map(([target, label, keywords]) => ({ area: resolveSettingsArea("config", target), label, target, keywords })),
  ...appearanceFields.map(label => ({ area: "appearance" as const, label: label === "Enabled" ? "Wallpaper enabled" : label, target: `appearance.${label}`, keywords: `appearance wallpaper composer${label === "Conversation text" ? " custom text size font" : ""}${label === "Theme" ? " graphite pitch black dark light surfaces" : ""}` })),
  ...["responseStyle", "globalInstructions", "personalMemory", "contextBudget", "includeTerminal", "includeCurrentFile", "includeSelection", "workspaceFileTools", "connectedMcpTools", "activeAgent"].map(target => ({ area: resolveSettingsArea("agents", target), label: target.replace(/([a-z])([A-Z])/g, (_, before: string, after: string) => `${before} ${after.toLowerCase()}`).replace(/^./, letter => letter.toUpperCase()), target, keywords: "AI agents" })),
  { area: "appearance", label: "Terminal palette · Pitch Black", target: "appearance.Terminal palette", keywords: "terminal theme color colour husk hacker ocean rose" },
  { area: "models", label: "Default model", target: "defaultModel", keywords: "AI provider composer" },
  { area: "crash", label: "Crash reporting", target: "crashReporting", keywords: "privacy telemetry sentry consent" },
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
  }).sort((a, b) => Number(normalize(b.label) === normalize(query)) - Number(normalize(a.label) === normalize(query)));
}
