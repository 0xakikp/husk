import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import {
  Search01Icon, Cancel01Icon, Settings02Icon, PaintBoardIcon, ComputerTerminal01Icon, SourceCodeIcon,
  AiBrain01Icon, Shield01Icon, Wrench01Icon, InformationCircleIcon, ConnectIcon,
} from "@hugeicons/core-free-icons";
import { Input } from "@/components/ui/input";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CompactButton } from "@/components/compact-form";
import { SETTINGS_AREAS, SETTINGS_SECTIONS, resolveSettingsArea, searchSettings, type SettingsAreaId } from "./settingsSearch";
import { confirmSettingsNavigation, useSettingsDraftState } from "./settingsDrafts";
import { flushNativeConfig, retryNativeConfig, useNativeConfigStatus } from "./nativeConfig";
import { SETTINGS_FOCUS_EVENT, SETTINGS_NAVIGATE_EVENT, takePendingSettingsArea, type SettingsNavigateDetail } from "./settingsNavigation";
import "./config/config-theme.css";

const PAGES = {
  config: lazy(() => import("./files/GeneralFile").then(m => ({ default: m.GeneralFile }))),
  terminal: lazy(() => import("./files/GeneralFile").then(m => ({ default: m.TerminalFile }))),
  editor: lazy(() => import("./files/GeneralFile").then(m => ({ default: m.EditorFile }))),
  languageServers: lazy(() => import("./files/LanguageServersFile").then(m => ({ default: m.LanguageServersFile }))),
  appearance: lazy(() => import("./files/AppearanceFile").then(m => ({ default: m.AppearanceFile }))),
  models: lazy(() => import("./files/AiModelsFile").then(m => ({ default: m.AiModelsFile }))),
  permissions: lazy(() => import("./files/PermissionsFile").then(m => ({ default: m.PermissionsFile }))),
  agents: lazy(() => import("./files/AgentsFile").then(m => ({ default: m.AgentsFile }))),
  prompts: lazy(() => import("./files/PromptsFile").then(m => ({ default: m.PromptsFile }))),
  connections: lazy(() => import("./files/ConnectionsFile").then(m => ({ default: m.ConnectionsFile }))),
  mcp: lazy(() => import("./files/McpFile").then(m => ({ default: m.McpFile }))),
  tools: lazy(() => import("./files/ToolsFile").then(m => ({ default: m.ToolsFile }))),
  sync: lazy(() => import("./files/SyncFile").then(m => ({ default: m.SyncFile }))),
  crash: lazy(() => import("./files/PrivacyFile").then(m => ({ default: m.PrivacyFile }))),
  manifest: lazy(() => import("./files/ManifestFile").then(m => ({ default: m.ManifestFile }))),
};

const NAVIGATION_ICONS: Record<string, IconSvgElement> = {
  general: Settings02Icon,
  appearance: PaintBoardIcon,
  terminal: ComputerTerminal01Icon,
  editor: SourceCodeIcon,
  ai: AiBrain01Icon,
  privacy: Shield01Icon,
  tools: Wrench01Icon,
  about: InformationCircleIcon,
};
/** Identity hues (glyph.css "Semantic colour"): Settings' own sections stay
 *  slate; a section that is a feature takes that feature's hue, on the glyph
 *  only. Editor & Files is the files blue, AI the signature mint. */
const SECTION_HUES: Record<string, "files" | "glyph"> = { editor: "files", ai: "glyph" };
/** A page whose subject is not its section's: Connections (cyan, with the
 *  other connection surfaces) rather than AI's brain. */
const PAGE_ICONS: Record<string, { icon: IconSvgElement; hue: "connect" }> = { connections: { icon: ConnectIcon, hue: "connect" } };
function NavigationIcon({ section }: { section: string }) {
  return <HugeiconsIcon className="settings-navigation-icon" data-hue={SECTION_HUES[section]} icon={NAVIGATION_ICONS[section]} size={16} strokeWidth={1.6} aria-hidden="true" />;
}

/* Primary sections grouped the way people look for them. Route IDs and the
   six section buttons are unchanged; the group labels are presentation only. */
const NAVIGATION_GROUPS = [
  { label: "Workspace", sections: ["general", "appearance", "terminal", "editor"] },
  { label: "Intelligence", sections: ["ai"] },
  { label: "Data", sections: ["privacy"] },
] as const;

/** Navigation is one Tab stop (the current section); Up/Down, Home and End
 *  move between items. Search results stay individually tabbable. */
function moveNavigationFocus(event: ReactKeyboardEvent<HTMLElement>) {
  const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
  if (!keys.includes(event.key)) return;
  const items = Array.from(event.currentTarget.closest(".settings-sidebar")?.querySelectorAll<HTMLButtonElement>(".cfgx-tree-item") ?? []);
  const index = items.indexOf(document.activeElement as HTMLButtonElement);
  if (!items.length) return;
  event.preventDefault();
  const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
    : event.key === "ArrowDown" ? Math.min(items.length - 1, index + 1) : Math.max(0, index - 1);
  items[next]?.focus();
}

export function SettingsPage({ onClose, initialArea = "config", initialTarget, active: visible = true }: { onClose: () => void | Promise<void>; initialArea?: SettingsAreaId; initialTarget?: string; active?: boolean }) {
  const [active, setActive] = useState<SettingsAreaId>(() => resolveSettingsArea(initialArea, initialTarget));
  const [search, setSearch] = useState("");
  const [jump, setJump] = useState<{ target: string; request: number } | null>(() => initialTarget ? { target: initialTarget, request: Date.now() } : null);
  const [pageRevision, setPageRevision] = useState(0);
  const [closeError, setCloseError] = useState<string | null>(null);
  const content = useRef<HTMLElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const navigationPending = useRef(false);
  const scrollPositions = useRef<Partial<Record<SettingsAreaId, number>>>({});
  const config = useNativeConfigStatus();
  const drafts = useSettingsDraftState();
  const results = useMemo(() => searchSettings(search), [search]);
  const activeDef = SETTINGS_AREAS.find(area => area.id === active)!;
  const sectionDef = SETTINGS_SECTIONS.find(section => section.id === activeDef.section) ?? activeDef;
  const subareas = SETTINGS_AREAS.filter(area => area.section === activeDef.section);
  const ActiveComponent = PAGES[active];
  const searching = Boolean(search.trim());

  async function openArea(requested: SettingsAreaId, target?: string) {
    const id = resolveSettingsArea(requested, target);
    if (navigationPending.current) return;
    navigationPending.current = true;
    try {
      // Search may target an overview setting while this area shows an entity
      // editor. Returning to the overview must respect its unsaved draft too.
      const resetOverview = id === active && Boolean(target) && !Array.from(content.current?.querySelectorAll<HTMLElement>("[data-setting-key]") ?? []).some(node => node.dataset.settingKey === target);
      if ((id !== active || resetOverview) && !await confirmSettingsNavigation()) return;
      if (content.current) scrollPositions.current[active] = content.current.scrollTop;
      if (resetOverview) setPageRevision(value => value + 1);
      setActive(id);
      setJump(target ? { target, request: Date.now() } : null);
      if (id === active && !target && content.current) content.current.scrollTop = 0;
    } finally { navigationPending.current = false; }
  }

  async function close() {
    if (navigationPending.current) return;
    navigationPending.current = true;
    try {
      if (!await confirmSettingsNavigation()) return;
      await flushNativeConfig();
      await onClose();
    } catch (cause) {
      setCloseError(cause instanceof Error ? cause.message : String(cause));
    } finally { navigationPending.current = false; }
  }

  // Opening Settings, or returning to its tab, moves keyboard focus into it
  // (the current section in the navigation), unless a deep link will focus
  // its own control, and never steals focus from a field the user is typing in.
  const sidebar = useRef<HTMLElement>(null);
  const deepLinked = useRef(Boolean(initialTarget));
  const shell = useRef<HTMLDivElement>(null);
  const pageHead = useRef<HTMLElement>(null);

  // Sticky page parts (the Studio's action bar, previews) sit below the page
  // heading, whatever height its description wraps to.
  useLayoutEffect(() => {
    const head = pageHead.current;
    const root = shell.current;
    if (!head || !root) return;
    const sync = () => root.style.setProperty("--settings-head-h", `${Math.ceil(head.getBoundingClientRect().height)}px`);
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(sync);
    observer.observe(head);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!visible) return;
    const takeFocus = () => {
      const current = document.activeElement;
      if (current && current !== document.body && shell.current?.contains(current)) return;
      if (current instanceof HTMLElement && current.closest("input, textarea, [contenteditable=true]") && !current.closest(".xterm")) return;
      sidebar.current?.querySelector<HTMLButtonElement>(".cfgx-tree-item.active, .cfgx-tree-item")?.focus({ preventScroll: true });
    };
    // Focus can still drop to <body> (a dialog closing onto a removed node).
    // Keep the Settings search shortcut working then, and only then.
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || (document.activeElement && document.activeElement !== document.body)) return;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchInput.current?.focus();
        searchInput.current?.select();
      }
    };
    window.addEventListener(SETTINGS_FOCUS_EVENT, takeFocus);
    window.addEventListener("keydown", onWindowKeyDown);
    if (deepLinked.current) deepLinked.current = false;
    else takeFocus();
    return () => {
      window.removeEventListener(SETTINGS_FOCUS_EVENT, takeFocus);
      window.removeEventListener("keydown", onWindowKeyDown);
    };
  }, [visible]);

  // In-page links (for example Terminal → Appearance Studio).
  const openAreaRef = useRef(openArea);
  openAreaRef.current = openArea;
  useEffect(() => {
    const onNavigate = (event: Event) => {
      const detail = (event as CustomEvent<SettingsNavigateDetail>).detail;
      if (detail && SETTINGS_AREAS.some(area => area.id === detail.area)) void openAreaRef.current(detail.area, detail.target);
    };
    window.addEventListener(SETTINGS_NAVIGATE_EVENT, onNavigate);
    const pending = takePendingSettingsArea();
    if (pending && SETTINGS_AREAS.some(area => area.id === pending.area)) void openAreaRef.current(pending.area, pending.target);
    return () => window.removeEventListener(SETTINGS_NAVIGATE_EVENT, onNavigate);
  }, []);

  useEffect(() => {
    const main = content.current;
    if (!main) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let matched: HTMLElement | undefined;
    function reveal(): boolean {
      if (!main || main.querySelector("[data-settings-loading]")) return false;
      if (!jump) { main.scrollTop = scrollPositions.current[active] ?? 0; return true; }
      matched = Array.from(main.querySelectorAll<HTMLElement>("[data-setting-key]")).find(node => node.dataset.settingKey === jump.target);
      if (!matched && active === "appearance" && (jump.target === "theme" || jump.target === "appearance.Terminal palette")) {
        matched = main.querySelector<HTMLElement>('[data-setting-key="appearance.Theme"]') ?? undefined;
      }
      if (!matched) return false;
      for (let parent = matched.parentElement; parent && parent !== main; parent = parent.parentElement) {
        if (parent instanceof HTMLDetailsElement) parent.open = true;
      }
      matched.classList.add("settings-search-highlight");
      matched.scrollIntoView({ block: "center" });
      (matched.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]') ?? matched.querySelector<HTMLElement>("input, select, textarea, button") ?? matched).focus({ preventScroll: true });
      timer = setTimeout(() => matched?.classList.remove("settings-search-highlight"), 2400);
      return true;
    }
    const observer = new MutationObserver(() => { if (reveal()) observer.disconnect(); });
    if (!reveal()) observer.observe(main, { childList: true, subtree: true });
    return () => { observer.disconnect(); clearTimeout(timer); matched?.classList.remove("settings-search-highlight"); };
  }, [active, jump]);

  function onShellKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "f") {
      event.preventDefault();
      searchInput.current?.focus();
      searchInput.current?.select();
    }
  }

  function onSearchKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (search) setSearch("");
      else content.current?.focus({ preventScroll: true });
    } else if (event.key === "Enter" && searching && results[0] && !event.nativeEvent.isComposing) {
      // Return opens the best match, like the command palette.
      event.preventDefault();
      void openArea(results[0].area, results[0].target);
    } else if (event.key === "ArrowDown" && searching) {
      event.preventDefault();
      event.currentTarget.closest(".settings-sidebar")?.querySelector<HTMLButtonElement>(".settings-search-result")?.focus();
    }
  }

  const sectionOf = (area: SettingsAreaId) => SETTINGS_AREAS.find(item => item.id === area)!.section;
  const groupedResults = [...SETTINGS_SECTIONS.map(section => ({ id: section.id as string, label: section.label as string })), { id: "more", label: "More" }]
    .map(group => ({ ...group, results: results.filter(result => group.id === "more" ? !SETTINGS_SECTIONS.some(section => section.id === sectionOf(result.area)) : sectionOf(result.area) === group.id) }))
    .filter(group => group.results.length)
    // Best match first, so the top result shown is the one Return opens.
    .sort((a, b) => results.indexOf(a.results[0]) - results.indexOf(b.results[0]));

  const saveLabel = config.phase === "error" ? "Not saved" : config.phase === "loading" ? "Loading…" : config.saving || drafts.some(draft => draft.busy) ? "Saving…" : config.dirty ? "Changes pending" : drafts.length ? "Unsaved draft" : "Saved locally";

  const busy = config.saving || drafts.some(draft => draft.busy);
  const saveTone = config.phase === "error" ? "error" : busy || config.dirty || drafts.length ? "pending" : "saved";

  return (
    <TooltipProvider delayDuration={300}>
    <div ref={shell} className="settings-shell flex h-full flex-col overflow-hidden bg-background text-foreground" onKeyDown={onShellKeyDown}>
      {(config.error || closeError) && <div className="settings-save-error" role="alert"><span>Could not save settings. {config.error || closeError}</span><button type="button" onClick={() => { setCloseError(null); void retryNativeConfig().catch(cause => setCloseError(String(cause))); }}>Retry</button></div>}
      <div className="settings-body flex min-h-0 flex-1 overflow-hidden">
        <aside ref={sidebar} className="cfgx-sidebar settings-sidebar flex shrink-0 flex-col">
          <div className="settings-search-bar"><div className="glyph-search relative">
            <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.8} className="settings-search-icon glyph-search-icon" aria-hidden="true" />
            <Input ref={searchInput} type="search" aria-label="Search settings" aria-keyshortcuts="Meta+F" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="Search settings" value={search} onChange={event => setSearch(event.target.value)} onKeyDown={onSearchKeyDown} className="settings-search-input glyph-search-input" />
            <kbd className="settings-search-key" aria-hidden="true">⌘F</kbd>
          </div></div>
          <nav className={`settings-area-navigation min-h-0 flex-1 overflow-y-auto${searching ? " is-searching" : ""}`} aria-label="Settings areas" onKeyDown={moveNavigationFocus}>
            {searching ? <>
              <p className="cfgx-sidebar-kicker" role="status">{results.length} {results.length === 1 ? "result" : "results"}</p>
              {!results.length && <p className="settings-search-empty">No settings match “{search}”.</p>}
              {groupedResults.map(group => <div key={group.id} className="settings-search-group">
                <p className="settings-navigation-group" aria-hidden="true">{group.label}</p>
                {group.results.map(result => <button type="button" key={`${result.area}:${result.target ?? "area"}`} className="cfgx-tree-item settings-search-result" onClick={() => void openArea(result.area, result.target)}><span><span className="block">{result.label}</span><span className="cfgx-tree-detail">{SETTINGS_AREAS.find(area => area.id === result.area)!.label}</span></span></button>)}
              </div>)}
            </> : NAVIGATION_GROUPS.map(group => <div key={group.label} className="settings-navigation-section" role="group" aria-label={group.label}>
              <p className="settings-navigation-group" aria-hidden="true">{group.label}</p>
              {group.sections.map(id => SETTINGS_SECTIONS.find(section => section.id === id)!).map(section => <button type="button" key={section.id} className={`cfgx-tree-item${activeDef.section === section.id ? " active" : ""}`} aria-current={activeDef.section === section.id ? "page" : undefined} tabIndex={activeDef.section === section.id ? 0 : -1} onClick={() => void openArea(section.area)}><NavigationIcon section={section.id} /><span>{section.label}</span></button>)}
            </div>)}
          </nav>
          {!searching && <nav className="settings-utilities" aria-label="Settings utilities" onKeyDown={moveNavigationFocus}>
            {SETTINGS_AREAS.filter(area => area.id === "tools" || area.id === "manifest").map(area => <button type="button" key={area.id} className={`cfgx-tree-item${active === area.id ? " active" : ""}`} aria-current={active === area.id ? "page" : undefined} tabIndex={active === area.id ? 0 : -1} onClick={() => void openArea(area.id)}><NavigationIcon section={area.section} /><span>{area.label}</span></button>)}
          </nav>}
        </aside>
        <main ref={content} tabIndex={-1} className="settings-native-content min-h-0 min-w-0 flex-1 overflow-y-auto" aria-label={activeDef.label}>
          <header ref={pageHead} className="settings-page-head">
            <span key={`icon:${PAGE_ICONS[active] ? active : sectionDef.id}`} className="settings-page-icon" data-hue={PAGE_ICONS[active]?.hue ?? SECTION_HUES[activeDef.section]} aria-hidden="true"><HugeiconsIcon icon={PAGE_ICONS[active]?.icon ?? NAVIGATION_ICONS[activeDef.section]} size={20} strokeWidth={1.6} /></span>
            <div key={sectionDef.id} className="settings-native-heading"><h1>{sectionDef.label}</h1><p>{sectionDef.description}</p></div>
            <span className={`settings-save-status${config.error ? " is-error" : ""}`} data-tone={saveTone} role="status">{saveLabel}</span>
            <CompactButton icon variant="ghost" onClick={() => void close()} aria-label="Close settings" className="settings-close"><HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.75} /></CompactButton>
          </header>
          <label className="settings-area-select">
            <span className="sr-only">Settings area</span>
            <select value={active} onChange={event => void openArea(event.target.value as SettingsAreaId)}>
              {SETTINGS_SECTIONS.map(section => <optgroup key={section.id} label={section.label}>
                {SETTINGS_AREAS.filter(area => area.section === section.id).map(area => <option key={area.id} value={area.id}>{area.label}</option>)}
              </optgroup>)}
              <optgroup label="More">{SETTINGS_AREAS.filter(area => area.id === "tools" || area.id === "manifest").map(area => <option key={area.id} value={area.id}>{area.label}</option>)}</optgroup>
            </select>
          </label>
          <div className="settings-native-frame">
            {subareas.length > 1 && <nav className="settings-subnavigation" aria-label={`${sectionDef.label} pages`}>
              {subareas.map(area => <button type="button" key={area.id} aria-current={area.id === active ? "page" : undefined} onClick={() => void openArea(area.id)}>{area.label}</button>)}
            </nav>}
            <div key={active} className="settings-native-form"><Suspense fallback={<p data-settings-loading role="status">Loading settings…</p>}><ActiveComponent key={`${active}:${pageRevision}`} /></Suspense></div>
          </div>
        </main>
      </div>
    </div>
    </TooltipProvider>
  );
}
