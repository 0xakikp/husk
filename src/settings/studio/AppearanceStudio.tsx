import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { setPrefs, type InterfaceDensity, type InterfaceFont, type InterfaceIcons, type Prefs, type TerminalCursorStyle } from "../preferences";
import { setWindowPreview } from "../appearancePreview";
import { useSettingsDraft } from "../settingsDrafts";
import { CfgBool, CfgColor, CfgEnum, CfgRow, CfgSlider } from "../config/controls";
import { FONT_FAMILIES, isFamilyInstalled, type FontFamilyId } from "../../styles/fonts";
import { buildTerminalTheme, TERMINAL_THEME_PRESETS, type TerminalThemePreset } from "../../styles/terminalTheme";
import { BUILT_IN_WALLPAPERS, WALLPAPER_EXTENSIONS, builtInWallpaperPath, getBuiltInWallpaper, wallpaperName } from "../wallpapers";
import { classifyWallpaperError, describeWallpaperProblem, loadWallpaperImage, useWallpaperStatus, wallpaperFailure } from "../wallpaperImage";
import { ICON_CHOICES, THEME_CHOICES, themeChoiceOf, themePatch, type ThemeChoice } from "../quickAppearance";
import { studioChanges, studioDefaults, studioPreview, type StudioDraft } from "./studioDraft";
import { StudioTerminal } from "./StudioTerminal";
import { stagePadding } from "./stagePadding";
import "./studio.css";

export const ACCENT_PRESETS = ["#95c4a5", "#8cb9c7", "#11c700", "#00d4ff", "#ff6b9d", "#f1c40f", "#e74c3c", "#9b59b6", "#3498db", "#e67e22", "#1abc9c", "#ff79c6"];

const CHANGE_LABELS: Partial<Record<keyof StudioDraft, string>> = {
  theme: "theme", darkTheme: "theme", accentColor: "accent", terminalTheme: "palette",
  interfaceFont: "interface font", interfaceDensity: "density", interfaceIcons: "icons", animationsEnabled: "motion",
  fontFamily: "terminal font", terminalFontSize: "text size", terminalLineHeight: "line height",
  terminalLetterSpacing: "letter spacing", terminalBoldFont: "weight", terminalPaddingMode: "padding", terminalPadding: "padding",
  terminalCursorStyle: "cursor", cursorBlink: "cursor", terminalCursorColor: "cursor",
  background: "wallpaper", editorWallpaperOpacity: "wallpaper",
};

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    query.addEventListener?.("change", update);
    return () => query.removeEventListener?.("change", update);
  }, []);
  return reduced;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="studio-group" aria-labelledby={id}>
      <h3 id={id} className="studio-group-title">{title}</h3>
      {children}
    </section>
  );
}

/** A miniature of each appearance drawn from its own CORE tokens (glyph.css
 *  scopes them by data-glyph), so the card shows the real materials. */
function ThemeSwatch({ theme }: { theme: ThemeChoice }) {
  return (
    <span className="studio-theme-swatch" data-glyph={theme} aria-hidden="true">
      <span className="studio-theme-rail" />
      <span className="studio-theme-canvas"><i /><i /><i /></span>
    </span>
  );
}

/**
 * Appearance Studio: one reversible draft over the saved preferences.
 * Interface-level choices (theme, accent, typeface, density, motion,
 * wallpaper) preview on the whole window through the real window chrome and
 * wallpaper layer; terminal typography, cursor and palette preview on a real
 * xterm in the stage, built by the same option builder as live terminals.
 * Nothing is written until Apply, which saves every change at once.
 */
export function AppearanceStudio({ saved, draft, onDraft }: { saved: Prefs; draft: StudioDraft; onDraft: (draft: StudioDraft) => void }) {
  const preview = useMemo(() => studioPreview(saved, draft), [saved, draft]);
  const changes = useMemo(() => studioChanges(saved, draft), [saved, draft]);
  const changed = Object.keys(changes) as (keyof StudioDraft)[];
  const dirty = changed.length > 0;
  const reducedMotion = useReducedMotion();
  const [applied, setApplied] = useState(false);
  useEffect(() => {
    if (!applied) return;
    const timer = setTimeout(() => setApplied(false), 2400);
    return () => clearTimeout(timer);
  }, [applied]);
  const paletteName = useId();
  useSettingsDraft(dirty, "Appearance Studio");

  // Window-level preview follows the draft and always ends with the Studio.
  useEffect(() => { setWindowPreview(dirty ? changes : null); }, [dirty, changes]);
  useEffect(() => () => setWindowPreview(null), []);

  const edit = useCallback((patch: StudioDraft) => { setApplied(false); onDraft({ ...draft, ...patch }); }, [draft, onDraft]);
  const editBackground = (patch: Partial<Prefs["background"]>) => edit({ background: { ...preview.background, ...patch } });
  // Apply and Cancel disable themselves; keep keyboard focus in the Studio
  // instead of letting it fall to <body>, where Settings shortcuts stop working.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const headRef = useRef<HTMLElement>(null);
  const settle = () => requestAnimationFrame(() => headingRef.current?.focus({ preventScroll: true }));
  const apply = () => { if (!dirty) return; setPrefs(changes); onDraft({}); setApplied(true); settle(); };
  const cancel = () => { setApplied(false); onDraft({}); settle(); };

  // The sticky stage sits below the sticky header, whatever height it wraps to.
  useEffect(() => {
    const head = headRef.current;
    if (!head || typeof ResizeObserver === "undefined") return;
    const sync = () => head.parentElement?.style.setProperty("--studio-head-h", `${Math.ceil(head.getBoundingClientRect().height)}px`);
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(head);
    return () => observer.disconnect();
  }, []);
  const reset = () => { setApplied(false); onDraft(studioDefaults(saved)); };

  const chooseImage = async () => {
    const selected = await openDialog({ multiple: false, filters: [{ name: "Images", extensions: [...WALLPAPER_EXTENSIONS] }] });
    if (selected && typeof selected === "string") editBackground({ enabled: true, path: selected });
  };

  const fontOptions = (Object.keys(FONT_FAMILIES) as FontFamilyId[]).map((id) => ({
    value: id,
    label: isFamilyInstalled(id) ? FONT_FAMILIES[id].name : `${FONT_FAMILIES[id].name} (not installed)`,
  }));
  const themeValue: ThemeChoice = themeChoiceOf(preview);
  const pitchBlack = preview.theme === "dark" && preview.darkTheme === "pitch-black";
  const builtIn = getBuiltInWallpaper(preview.background.path);
  // The wallpaper layer reports an image it could not show; say so here too.
  const wallpaperStatus = useWallpaperStatus();
  const wallpaperError = preview.background.enabled ? wallpaperFailure(wallpaperStatus, preview.background.path) : null;
  const summary = [...new Set(changed.map((key) => CHANGE_LABELS[key] ?? key))];

  return (
    <section className="appearance-studio" aria-label="Appearance Studio" data-dirty={dirty || undefined}>
      <header ref={headRef} className="studio-head">
        <div className="studio-head-copy">
          <h2 ref={headingRef} tabIndex={-1}>Appearance Studio</h2>
          <p role="status">{dirty ? `Previewing ${summary.join(", ")}. Nothing is saved until you apply.` : applied ? "Applied and saved." : "Matches your saved appearance. Changes preview here before they are saved."}</p>
        </div>
        <div className="studio-actions">
          <button type="button" className="studio-button is-quiet" onClick={reset}>Reset to defaults</button>
          <button type="button" className="studio-button" onClick={cancel} disabled={!dirty}>Cancel</button>
          <button type="button" className="studio-button is-primary" onClick={apply} disabled={!dirty}>Apply</button>
        </div>
      </header>

      <div className="studio-body">
        <figure className="studio-stage" aria-label="Live preview">
          <div className="studio-window">
            <div className="studio-tabs" aria-hidden="true">
              <span className="studio-tab is-active">zsh <small>~/fixture-app</small></span>
              <span className="studio-tab">README.md</span>
            </div>
            <div className="studio-main">
              <div className="studio-explorer" aria-hidden="true">
                <span className="studio-node is-folder">src</span>
                <span className="studio-node is-nested">terminal.ts</span>
                <span className="studio-node is-nested is-active">App.tsx</span>
                <span className="studio-node is-folder">notes</span>
                <span className="studio-node">package.json</span>
                <span className="studio-node">README.md</span>
              </div>
              <StudioTerminal prefs={preview} padding={stagePadding(preview)} />
            </div>
            <div className="studio-statusbar" aria-hidden="true"><span>main</span><span>zsh</span><span>UTF-8</span></div>
          </div>
          <figcaption>
            Interface changes preview on this window. The terminal above renders sample output with the exact settings open terminals receive after Apply.
          </figcaption>
        </figure>

        <div className="studio-controls">
          <Group title="Theme & colour">
            <CfgRow name="theme" searchId="appearance.Theme" comment="Carbon is Glyph's material. Graphite and Pitch Black are the earlier dark themes; Light suits bright rooms.">
              <CfgEnum<ThemeChoice>
                value={themeValue}
                variant="cards"
                onChange={(theme) => edit(themePatch(theme))}
                options={THEME_CHOICES.map((choice) => ({ ...choice, preview: <ThemeSwatch theme={choice.value} /> }))}
              />
            </CfgRow>
            <CfgRow name="accent" searchId="appearance.Accent" comment="Selection, focus rings and the terminal cursor unless you choose a cursor colour.">
              <CfgColor value={preview.accentColor} onChange={(accentColor) => edit({ accentColor })} presets={ACCENT_PRESETS} />
            </CfgRow>
            <div className="studio-palette" data-setting-key="appearance.Terminal palette" tabIndex={-1}>
              <div className="studio-palette-copy">
                <span className="cfg-key">ANSI palette</span>
                <p className="cfg-comment">{pitchBlack ? "The 16 colours programs use for output." : "Available with Pitch Black. Carbon, Graphite and Light use their own tuned palette, shown in the preview."}</p>
              </div>
              <div className="terminal-palette-options" role="radiogroup" aria-label="ANSI palette">
                {(Object.keys(TERMINAL_THEME_PRESETS) as TerminalThemePreset[]).map((key) => {
                  const sample = buildTerminalTheme(key, true, false, preview.accentColor, "pitch-black");
                  return (
                    <label key={key} aria-disabled={!pitchBlack || undefined}>
                      <input type="radio" name={paletteName} value={key} checked={preview.terminalTheme === key} disabled={!pitchBlack} onChange={() => edit({ terminalTheme: key })} />
                      {TERMINAL_THEME_PRESETS[key].name}
                      <span className="studio-palette-swatches" aria-hidden="true">
                        {[sample.red, sample.green, sample.yellow, sample.blue, sample.magenta, sample.cyan].map((color, index) => <i key={index} style={{ background: color }} />)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </Group>

          <Group title="Interface">
            <CfgRow name="interfaceFont" searchId="appearance.Interface font" comment="Menus, tabs, settings and conversations. Terminal and editor text keep their own font.">
              <CfgEnum<InterfaceFont>
                value={preview.interfaceFont}
                onChange={(interfaceFont) => edit({ interfaceFont })}
                options={[{ value: "theme", label: "Theme" }, { value: "geist", label: "Geist" }, { value: "inter", label: "Inter" }, { value: "system", label: "System" }]}
              />
            </CfgRow>
            <CfgRow name="density" searchId="appearance.Density" comment="Compact tightens tabs and the explorer in Carbon, and rows in Settings.">
              <CfgEnum<InterfaceDensity>
                value={preview.interfaceDensity}
                onChange={(interfaceDensity) => edit({ interfaceDensity })}
                options={[{ value: "comfortable", label: "Comfortable" }, { value: "compact", label: "Compact" }]}
              />
            </CfgRow>
            <CfgRow name="icons" searchId="appearance.Icons" comment="Semantic gives each feature's icon its own colour: mint for Glyph, blue for files, lavender for Source Control, cyan for connections. Monochrome draws every icon in one slate.">
              <CfgEnum<InterfaceIcons>
                value={preview.interfaceIcons}
                onChange={(interfaceIcons) => edit({ interfaceIcons })}
                options={ICON_CHOICES.map(({ value, label }) => ({ value, label }))}
              />
            </CfgRow>
            <CfgRow name="animations" searchId="appearance.Animations" comment={reducedMotion ? "macOS Reduce Motion is on, so Glyph keeps motion minimal whatever this is set to." : "Panel, menu and arrival transitions. Glyph also follows macOS Reduce Motion."}>
              <CfgBool value={preview.animationsEnabled} onChange={(animationsEnabled) => edit({ animationsEnabled })} />
            </CfgRow>
          </Group>

          <Group title="Terminal text">
            <CfgRow name="font" searchId="appearance.Terminal font" comment="Terminal typeface. Ligature support varies by font.">
              <CfgEnum<FontFamilyId> value={preview.fontFamily} onChange={(fontFamily) => edit({ fontFamily })} options={fontOptions} />
            </CfgRow>
            <CfgRow name="size" searchId="appearance.Terminal size">
              <CfgSlider value={preview.terminalFontSize} min={10} max={24} step={1} unit="px" onChange={(terminalFontSize) => edit({ terminalFontSize })} />
            </CfgRow>
            <CfgRow name="lineHeight" searchId="appearance.Line height">
              <CfgSlider value={preview.terminalLineHeight} min={1} max={2} step={0.05} onChange={(terminalLineHeight) => edit({ terminalLineHeight: Math.round(terminalLineHeight * 100) / 100 })} />
            </CfgRow>
            <CfgRow name="letterSpacing" searchId="appearance.Letter spacing">
              <CfgSlider value={preview.terminalLetterSpacing} min={0} max={4} step={0.5} unit="px" onChange={(terminalLetterSpacing) => edit({ terminalLetterSpacing })} />
            </CfgRow>
            <CfgRow name="boldText" searchId="appearance.Bold text" comment="Draw all terminal text bold; bold output goes heavier still.">
              <CfgBool value={preview.terminalBoldFont} onChange={(terminalBoldFont) => edit({ terminalBoldFont })} />
            </CfgRow>
            <CfgRow name="padding" searchId="appearance.Terminal padding" comment="Auto keeps Glyph's insets: wider for a single pane, tighter in splits and narrow windows.">
              <CfgEnum<"auto" | "custom">
                value={preview.terminalPaddingMode}
                onChange={(terminalPaddingMode) => edit({ terminalPaddingMode })}
                options={[{ value: "auto", label: "Auto" }, { value: "custom", label: "Custom" }]}
              />
            </CfgRow>
            {preview.terminalPaddingMode === "custom" && (
              <CfgRow name="sidePadding" searchId="appearance.Side padding">
                <CfgSlider value={preview.terminalPadding} min={0} max={32} step={2} unit="px" onChange={(terminalPadding) => edit({ terminalPadding })} />
              </CfgRow>
            )}
          </Group>

          <Group title="Cursor">
            <CfgRow name="shape" searchId="appearance.Cursor shape">
              <CfgEnum<TerminalCursorStyle>
                value={preview.terminalCursorStyle}
                onChange={(terminalCursorStyle) => edit({ terminalCursorStyle })}
                options={[{ value: "block", label: "Block" }, { value: "bar", label: "Bar" }, { value: "underline", label: "Underline" }]}
              />
            </CfgRow>
            <CfgRow name="blink" searchId="appearance.Cursor blink" comment="Blinks while a terminal has focus.">
              <CfgBool value={preview.cursorBlink} onChange={(cursorBlink) => edit({ cursorBlink })} />
            </CfgRow>
            <CfgRow name="colour" searchId="appearance.Cursor colour">
              <CfgEnum<"accent" | "custom">
                value={preview.terminalCursorColor ? "custom" : "accent"}
                onChange={(mode) => edit({ terminalCursorColor: mode === "custom" ? preview.terminalCursorColor || preview.accentColor : "" })}
                options={[{ value: "accent", label: "Accent" }, { value: "custom", label: "Custom" }]}
              />
            </CfgRow>
            {preview.terminalCursorColor && (
              <CfgRow name="customColour" searchId="appearance.Custom cursor colour">
                <CfgColor value={preview.terminalCursorColor} onChange={(terminalCursorColor) => edit({ terminalCursorColor })} />
              </CfgRow>
            )}
          </Group>

          <Group title="Wallpaper & transparency">
            <CfgRow name="wallpaper" searchId="appearance.Wallpaper" error={wallpaperError ?? undefined} comment={preview.background.path ? `${builtIn ? builtIn.name : wallpaperName(preview.background.path)} · ${builtIn ? "built into Glyph" : "from this device"}` : "An optional image behind the workspace."}>
              <CfgBool value={preview.background.enabled} onChange={(enabled) => editBackground({ enabled })} />
            </CfgRow>
            {/* A labelled group of toggle buttons: a list role on the buttons would replace their button role. */}
            <div className="cfg-wallpaper-gallery studio-wallpapers" role="group" aria-label="Wallpapers">
              {BUILT_IN_WALLPAPERS.map((wallpaper) => {
                const selected = builtIn?.id === wallpaper.id;
                return (
                  <button key={wallpaper.id} type="button" className={`cfg-wallpaper-card${selected ? " is-selected" : ""}`} aria-pressed={selected}
                    onClick={() => editBackground({ enabled: true, path: builtInWallpaperPath(wallpaper.id) })}>
                    <img className="cfg-wallpaper-preview" src={wallpaper.thumb} alt="" decoding="async" aria-hidden="true" />
                    <span className="cfg-wallpaper-card-copy"><span>{wallpaper.name}</span><small>{wallpaper.description}</small></span>
                  </button>
                );
              })}
              <LocalWallpaperCard path={builtIn ? "" : preview.background.path} onChoose={() => void chooseImage()} />
            </div>
            <div className="studio-wallpaper-effects" data-inactive={!preview.background.enabled || undefined}>
              <CfgRow name="imageOpacity" searchId="appearance.Wallpaper opacity">
                <CfgSlider value={preview.background.opacity} min={10} max={100} step={5} unit="%" onChange={(opacity) => editBackground({ opacity })} />
              </CfgRow>
              <CfgRow name="imageBlur" searchId="appearance.Wallpaper blur" comment="Softens the image behind the workspace.">
                <CfgSlider value={preview.background.blur} min={0} max={20} step={1} unit="px" onChange={(blur) => editBackground({ blur })} />
              </CfgRow>
              <CfgRow name="fit" searchId="appearance.Wallpaper fit">
                <CfgEnum<"cover" | "contain"> value={preview.background.fit} onChange={(fit) => editBackground({ fit })} options={[{ value: "cover", label: "Fill" }, { value: "contain", label: "Fit" }]} />
              </CfgRow>
              <CfgRow name="editorTransparency" searchId="appearance.Editor opacity" comment="How much wallpaper shows through the code editor in a dark theme. Light theme stays opaque.">
                <CfgSlider value={preview.editorWallpaperOpacity} min={0} max={50} step={5} unit="%" onChange={(editorWallpaperOpacity) => edit({ editorWallpaperOpacity })} />
              </CfgRow>
              {!preview.background.enabled && <p className="studio-wallpaper-note" role="note">These take effect once the wallpaper is on.</p>}
            </div>
          </Group>
        </div>
      </div>
    </section>
  );
}

/** "Your image" card: previews the chosen local file without exposing its
 *  path beyond the file name, and opens the system picker. It shares the
 *  wallpaper layer's read of the file, and says why an image cannot be shown. */
function LocalWallpaperCard({ path, onChoose }: { path: string; onChoose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    setUrl(null); setProblem(null);
    if (path) loadWallpaperImage(path).then(
      (value) => { if (!cancelled) setUrl(value); },
      (error: unknown) => { if (!cancelled) setProblem(describeWallpaperProblem(classifyWallpaperError(error), path)); },
    );
    return () => { cancelled = true; };
  }, [path]);
  return (
    <button type="button" className={`cfg-wallpaper-card${path ? " is-selected" : ""}${problem ? " is-failed" : ""}`} aria-pressed={Boolean(path)} onClick={onChoose}
      title={problem ?? undefined}>
      {url
        ? <img className="cfg-wallpaper-preview" src={url} alt="" decoding="async" aria-hidden="true"
            onError={() => { setUrl(null); setProblem(describeWallpaperProblem("undecodable", path)); }} />
        : <span className="cfg-wallpaper-preview studio-wallpaper-local" aria-hidden="true" />}
      <span className="cfg-wallpaper-card-copy">
        <span>{path ? wallpaperName(path) : "Your image"}</span>
        <small>{problem ? "Cannot be shown — choose again" : path ? "Choose another…" : "Choose an image…"}</small>
      </span>
    </button>
  );
}
