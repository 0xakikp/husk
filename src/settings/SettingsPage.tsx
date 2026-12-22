import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Search01Icon, Cancel01Icon } from "@hugeicons/core-free-icons";
import { Input } from "@/components/ui/input";
import { CompactButton } from "@/components/compact-form";
import { SETTINGS_AREAS, SETTINGS_SECTIONS, resolveSettingsArea, searchSettings, type SettingsAreaId } from "./settingsSearch";
import { confirmSettingsNavigation, useSettingsDraftState } from "./settingsDrafts";
import { flushNativeConfig, retryNativeConfig, useNativeConfigStatus } from "./nativeConfig";
import "./config/config-theme.css";

const PAGES = {
  config: lazy(() => import("./files/GeneralFile").then(m => ({ default: m.GeneralFile }))),
  terminal: lazy(() => import("./files/GeneralFile").then(m => ({ default: m.TerminalFile }))),
  editor: lazy(() => import("./files/GeneralFile").then(m => ({ default: m.EditorFile }))),
  appearance: lazy(() => import("./files/AppearanceFile").then(m => ({ default: m.AppearanceFile }))),
  models: lazy(() => import("./files/AiModelsFile").then(m => ({ default: m.AiModelsFile }))),
  permissions: lazy(() => import("./files/PermissionsFile").then(m => ({ default: m.PermissionsFile }))),
  agents: lazy(() => import("./files/AgentsFile").then(m => ({ default: m.AgentsFile }))),
  prompts: lazy(() => import("./files/PromptsFile").then(m => ({ default: m.PromptsFile }))),
  mcp: lazy(() => import("./files/McpFile").then(m => ({ default: m.McpFile }))),
  tools: lazy(() => import("./files/ToolsFile").then(m => ({ default: m.ToolsFile }))),
  sync: lazy(() => import("./files/SyncFile").then(m => ({ default: m.SyncFile }))),
  crash: lazy(() => import("./files/PrivacyFile").then(m => ({ default: m.PrivacyFile }))),
  manifest: lazy(() => import("./files/ManifestFile").then(m => ({ default: m.ManifestFile }))),
};

const navigationPaths: Record<string, string> = {
  general: "M3 5h18M3 12h18M3 19h18M8 2v6M16 9v6M9 16v6",
  appearance: "M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1-3.7 1.5 1.5 0 0 1 .8-2.8H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3ZM7 10h.01M10 6h.01M15 6h.01M18 10h.01",
  terminal: "M4 4h16v16H4ZM7 9l3 3-3 3M13 15h4",
  editor: "M14 3H6v18h12V7ZM14 3v5h4M9 12l-2 2 2 2M14 12l2 2-2 2",
  ai: "m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5ZM20 2v4M18 4h4",
  privacy: "m12 3 8 3v6c0 4-8 9-8 9s-8-5-8-9V6ZM8 12l3 3 5-6",
  tools: "m5 7 4 5-4 5M12 17h7",
  about: "M12 8h.01M12 11v6M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
};
function NavigationIcon({ section }: { section: string }) {
  return <svg className="settings-navigation-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={navigationPaths[section]} /></svg>;
}

export function SettingsPage({ onClose, initialArea = "config", initialTarget }: { onClose: () => void | Promise<void>; initialArea?: SettingsAreaId; initialTarget?: string }) {
  const [active, setActive] = useState<SettingsAreaId>(() => resolveSettingsArea(initialArea, initialTarget));
  const [search, setSearch] = useState("");
  const [jump, setJump] = useState<{ target: string; request: number } | null>(() => initialTarget ? { target: initialTarget, request: Date.now() } : null);
  const [pageRevision, setPageRevision] = useState(0);
  const [closeError, setCloseError] = useState<string | null>(null);
  const content = useRef<HTMLElement>(null);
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
      (matched.querySelector<HTMLElement>("input, select, textarea, button") ?? matched).focus({ preventScroll: true });
      timer = setTimeout(() => matched?.classList.remove("settings-search-highlight"), 2400);
      return true;
    }
    const observer = new MutationObserver(() => { if (reveal()) observer.disconnect(); });
    if (!reveal()) observer.observe(main, { childList: true, subtree: true });
    return () => { observer.disconnect(); clearTimeout(timer); matched?.classList.remove("settings-search-highlight"); };
  }, [active, jump]);

  const saveLabel = config.phase === "error" ? "Not saved" : config.phase === "loading" ? "Loading…" : config.saving || drafts.some(draft => draft.busy) ? "Saving…" : config.dirty ? "Changes pending" : drafts.length ? "Unsaved draft" : "Saved locally";

  return (
    <div className="settings-shell flex h-full flex-col overflow-hidden bg-background text-foreground">
      <header className="settings-toolbar">
        <p>Settings</p>
        <span className={`settings-save-status${config.error ? " is-error" : ""}`} role="status">{saveLabel}</span>
        <CompactButton icon variant="ghost" onClick={() => void close()} aria-label="Close settings" className="settings-close"><HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.75} /></CompactButton>
      </header>
      {(config.error || closeError) && <div className="settings-save-error" role="alert"><span>Could not save settings. {config.error || closeError}</span><button type="button" onClick={() => { setCloseError(null); void retryNativeConfig().catch(cause => setCloseError(String(cause))); }}>Retry</button></div>}
      <div className="settings-body flex min-h-0 flex-1 overflow-hidden">
        <aside className="cfgx-sidebar settings-sidebar flex shrink-0 flex-col border-r border-border">
          <div className="p-2.5"><div className="relative">
            <HugeiconsIcon icon={Search01Icon} size={13} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input type="search" aria-label="Search settings" placeholder="Search settings…" value={search} onChange={event => setSearch(event.target.value)} className="h-8 rounded border-border bg-muted/30 py-0 pl-7 pr-2 text-[13px]" />
          </div></div>
          <nav className={`settings-area-navigation min-h-0 flex-1 overflow-y-auto px-1.5 pb-3${searching ? " is-searching" : ""}`} aria-label="Settings areas">
            {searching ? <>
              <p className="cfgx-sidebar-kicker" role="status">{results.length} {results.length === 1 ? "result" : "results"}</p>
              {!results.length && <p className="settings-search-empty">No settings match “{search}”.</p>}
              {results.map(result => <button type="button" key={`${result.area}:${result.target ?? "area"}`} className="cfgx-tree-item settings-search-result" onClick={() => void openArea(result.area, result.target)}><span><span className="block">{result.label}</span><span className="cfgx-tree-detail">{SETTINGS_AREAS.find(area => area.id === result.area)!.label}</span></span></button>)}
            </> : SETTINGS_SECTIONS.map(section => <button type="button" key={section.id} className={`cfgx-tree-item${activeDef.section === section.id ? " active" : ""}`} aria-current={activeDef.section === section.id ? "page" : undefined} onClick={() => void openArea(section.area)}><NavigationIcon section={section.id} /><span>{section.label}</span></button>)}
          </nav>
          {!searching && <nav className="settings-utilities" aria-label="Settings utilities">
            {SETTINGS_AREAS.filter(area => area.id === "tools" || area.id === "manifest").map(area => <button type="button" key={area.id} className={`cfgx-tree-item${active === area.id ? " active" : ""}`} aria-current={active === area.id ? "page" : undefined} onClick={() => void openArea(area.id)}><NavigationIcon section={area.section} /><span>{area.label}</span></button>)}
          </nav>}
        </aside>
        <main ref={content} className="settings-native-content min-h-0 min-w-0 flex-1 overflow-y-auto" aria-label={activeDef.label}>
          <div className="settings-native-frame">
            <div className="settings-native-heading"><h1>{sectionDef.label}</h1><p>{sectionDef.description}</p></div>
            {subareas.length > 1 && <nav className="settings-subnavigation" aria-label={`${sectionDef.label} pages`}>
              {subareas.map(area => <button type="button" key={area.id} aria-current={area.id === active ? "page" : undefined} onClick={() => void openArea(area.id)}>{area.label}</button>)}
            </nav>}
            <div className="settings-native-form"><Suspense fallback={<p data-settings-loading role="status">Loading settings…</p>}><ActiveComponent key={`${active}:${pageRevision}`} /></Suspense></div>
          </div>
        </main>
      </div>
    </div>
  );
}
