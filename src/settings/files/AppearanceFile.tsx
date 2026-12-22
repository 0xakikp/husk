import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { readFileBase64 } from "../../fs";
import { resolveAiConversationFontSize, usePrefs, setPrefs, type AiFontSizeMode, type DarkTheme } from "../preferences";
import {
  allPresets,
  applyAppearancePreset,
  saveCurrentAsPreset,
  deleteCustomPreset,
} from "../appearancePresets";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  ConfigEditor,
  CfgArt,
  CfgAct,
  CfgBlock,
  CfgBool,
  CfgColor,
  CfgEnum,
  CfgSlider,
  SettingsFieldContext,
} from "../config/controls";
import { BANNERS } from "../config/banners";
import { buildTerminalTheme, TERMINAL_THEME_PRESETS, type TerminalThemePreset } from "../../styles/terminalTheme";
import {
  BUILT_IN_WALLPAPERS,
  builtInWallpaperPath,
  getBuiltInWallpaper,
  wallpaperName,
  applyWallpaper,
} from "../wallpapers";

const PRESET_COLORS = [
  "#95c4a5",
  "#8cb9c7",
  "#11c700",
  "#00d4ff",
  "#ff6b9d",
  "#f1c40f",
  "#e74c3c",
  "#9b59b6",
  "#3498db",
  "#e67e22",
  "#1abc9c",
  "#ff79c6",
];

function AppearanceControl({
  label,
  description,
  children,
  wide = false,
  className = "",
  searchId,
}: {
  label: string;
  description: string;
  children: ReactNode;
  wide?: boolean;
  className?: string;
  searchId?: string;
}) {
  const id = useId();
  return (
    <SettingsFieldContext.Provider value={{ label, labelId: `${id}-label`, descriptionId: `${id}-hint` }}>
    <div data-setting-key={`appearance.${searchId ?? label}`} tabIndex={-1} className={`appearance-control${wide ? " is-wide" : ""}${className ? ` ${className}` : ""}`}>
      <div className="appearance-control-copy">
        <strong id={`${id}-label`}>{label}</strong>
        <small id={`${id}-hint`}>{description}</small>
      </div>
      <div className="appearance-control-value">{children}</div>
    </div>
    </SettingsFieldContext.Provider>
  );
}

export function AppearanceFile() {
  const p = usePrefs();
  const paletteGroup = useId();
  const aiConversationFontSize = resolveAiConversationFontSize(p);
  /* Custom presets are mirrored from config.toml into the synchronous browser
     cache, so a tick forces the list to re-read after a save or delete. */
  const [presetTick, setPresetTick] = useState(0);
  const [newPresetName, setNewPresetName] = useState("");
  const presets = useMemo(() => allPresets(), [presetTick]);
  const bg = p.background;

  const pickImage = useCallback(async () => {
    const selected = await openDialog({
      multiple: false,
      filters: [
        { name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif", "bmp"] },
        { name: "All files", extensions: ["*"] },
      ],
    });
    if (selected && typeof selected === "string") {
      setPrefs({ background: { ...bg, enabled: true, path: selected } });
    }
  }, [bg]);

  const pickFolder = useCallback(async () => {
    const selected = await openDialog({ directory: true, multiple: false });
    if (selected && typeof selected === "string") {
      setPrefs({ background: { ...bg, dir: selected } });
    }
  }, [bg]);

  const clearImage = useCallback(() => {
    setPrefs({ background: { ...bg, enabled: false, path: "" } });
  }, [bg]);

  const patchBg = useCallback(
    (patch: Partial<typeof bg>) => {
      setPrefs({ background: { ...bg, ...patch } });
    },
    [bg],
  );

  const selectedBuiltIn = getBuiltInWallpaper(bg.path);
  const fileName = bg.path ? wallpaperName(bg.path) : null;
  const [localPreview, setLocalPreview] = useState<{ path: string; url: string } | null>(null);
  const [previewError, setPreviewError] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setLocalPreview(null);
    setPreviewError(false);
    if (bg.path && !selectedBuiltIn) {
      readFileBase64(bg.path).then(url => {
        if (!cancelled) setLocalPreview({ path: bg.path, url });
      }).catch(() => { if (!cancelled) setPreviewError(true); });
    }
    return () => { cancelled = true; };
  }, [bg.path, selectedBuiltIn]);
  const previewImage = selectedBuiltIn?.src ?? (localPreview?.path === bg.path ? localPreview.url : undefined);

  return (
    <ConfigEditor>
      <CfgArt lines={BANNERS.appearance} />
      <div className="appearance-workbench">
        <section className="appearance-workbench-section" aria-label="Theme and color">
          <header className="appearance-section-head"><h3>Theme &amp; color</h3></header>
          <div className="appearance-control-grid">
            <AppearanceControl label="Interface theme" searchId="Theme" description="Carbon is Glyph's material. Pitch Black adds coloured file icons and a choice of terminal palettes.">
              <CfgEnum<DarkTheme | "light">
                value={p.theme === "light" ? "light" : p.darkTheme}
                onChange={theme => setPrefs(theme === "light" ? { theme } : { theme: "dark", darkTheme: theme })}
                options={[{ value: "carbon", label: "Carbon" }, { value: "graphite", label: "Graphite" }, { value: "pitch-black", label: "Pitch Black" }, { value: "light", label: "Light" }]}
              />
            </AppearanceControl>
            {p.theme === "dark" && p.darkTheme === "pitch-black" && (
              <AppearanceControl label="Terminal palette" description="Colours for terminal text and output in Pitch Black." wide className="appearance-terminal-palette">
                <div className="terminal-palette-options" role="radiogroup" aria-label="Terminal palette">
                  {(Object.keys(TERMINAL_THEME_PRESETS) as TerminalThemePreset[]).map(key => {
                    const sample = buildTerminalTheme(key, true, false, p.accentColor, "pitch-black");
                    return (
                      <label key={key}>
                        <input type="radio" name={paletteGroup} value={key} checked={p.terminalTheme === key}
                          onChange={() => setPrefs({ terminalTheme: key })} />
                        {TERMINAL_THEME_PRESETS[key].name}
                        <code aria-hidden="true" style={{ color: sample.foreground }}>
                          <span style={{ color: sample.green }}>❯</span> git <span style={{ color: sample.cyan }}>status</span>
                        </code>
                      </label>
                    );
                  })}
                </div>
              </AppearanceControl>
            )}
            <AppearanceControl label="Accent" description="Used for selection and focused controls." wide className="appearance-accent-control">
              <CfgColor value={p.accentColor} onChange={accentColor => setPrefs({ accentColor })} presets={PRESET_COLORS} />
            </AppearanceControl>
            <AppearanceControl label="Animations" description="Panel and menu transitions. Turn off to reduce motion."><CfgBool value={p.animationsEnabled} onChange={animationsEnabled => setPrefs({ animationsEnabled })} /></AppearanceControl>
          </div>
        </section>

        <section className="appearance-workbench-section appearance-composer-options" aria-label="Ask Glyph appearance">
          <header className="appearance-section-head"><h3>Ask Glyph</h3></header>
          <div className="appearance-control-grid">
            <AppearanceControl label="Dock" description="Which side the AI panel sits on, in both the terminal and editor."><CfgEnum<"left" | "right"> value={p.aiPanelDock} onChange={(aiPanelDock) => setPrefs({ aiPanelDock })} options={[{ value: "left", label: "Left" }, { value: "right", label: "Right" }]} /></AppearanceControl>
            <AppearanceControl
              label="Conversation text"
              description={p.aiFontSizeMode === "terminal"
                ? `${aiConversationFontSize}px now — one pixel below terminal text, kept between 12–15px.`
                : `${aiConversationFontSize}px custom size for messages, input, and code.`}
            >
              <CfgEnum<AiFontSizeMode>
                value={p.aiFontSizeMode}
                onChange={(aiFontSizeMode) => setPrefs({ aiFontSizeMode })}
                options={[
                  { value: "terminal", label: "Follow terminal −1px" },
                  { value: "custom", label: "Custom" },
                ]}
              />
            </AppearanceControl>
            {p.aiFontSizeMode === "custom" && (
              <AppearanceControl label="Custom text size" description="Used for AI messages, the composer input, and code blocks.">
                <CfgSlider value={p.aiMiniFontSize} min={9} max={18} step={1} unit="px" onChange={(aiMiniFontSize) => setPrefs({ aiMiniFontSize })} />
              </AppearanceControl>
            )}
          </div>
          <details className="settings-advanced-group appearance-composer-background">
            <summary><span>Background effects</span><small>Optional transparency and colour</small></summary>
            <div className="settings-advanced-group-content appearance-control-grid">
              <AppearanceControl label="Opacity" searchId="AI opacity" description="100% keeps the panel opaque. Narrow docks stay opaque for readability."><CfgSlider value={p.aiMiniOpacity} min={10} max={100} step={5} onChange={(aiMiniOpacity) => setPrefs({ aiMiniOpacity })} /></AppearanceControl>
              <AppearanceControl label="Background blur" description="Softens what is behind a translucent AI panel. Lower opacity to see the effect."><CfgSlider value={p.aiMiniBgBlur} min={0} max={20} step={1} unit="px" onChange={(aiMiniBgBlur) => setPrefs({ aiMiniBgBlur })} /></AppearanceControl>
              <AppearanceControl label="Background dim" description="Adds a dark tint in dark theme, or a light tint in light theme, behind conversation text."><CfgSlider value={p.aiMiniBgDim} min={0} max={90} step={5} onChange={(aiMiniBgDim) => setPrefs({ aiMiniBgDim })} /></AppearanceControl>
              <AppearanceControl label="Background style" description="Theme background or a custom solid colour in dark theme."><CfgEnum value={p.aiComposerBgStyle === "gradient" ? "solid" : p.aiComposerBgStyle} onChange={(aiComposerBgStyle) => setPrefs({ aiComposerBgStyle })} options={[{ value: "default", label: "Theme" }, { value: "solid", label: "Solid" }]} /></AppearanceControl>
              <AppearanceControl label="Background color" description="Used by Solid in dark theme. Theme backgrounds keep their own colour."><CfgColor value={p.aiComposerBgColor} onChange={(aiComposerBgColor) => setPrefs({ aiComposerBgColor })} /></AppearanceControl>
            </div>
          </details>
        </section>

        <details className="settings-advanced-group appearance-preset-options">
          <summary><span>Appearance presets</span><small>Apply or save a complete look</small></summary>
          <header className="appearance-section-head">
            <div>
              <small>Precision restores the original graphite design, sage accent and system monospace. Pitch Black keeps your accent and fonts, with opaque black surfaces and wallpaper off. Kath adds atmosphere. Your wallpaper files and shell configuration are always kept.</small>
            </div>
          </header>
          <div className="appearance-preset-list">
            {presets.map((preset) => (
              <div key={preset.id} className="appearance-preset">
                <button
                  type="button"
                  className="appearance-preset-apply"
                  onClick={() => {
                    applyAppearancePreset(preset);
                    setPresetTick((n) => n + 1);
                  }}
                >
                  <span><strong>{preset.name}</strong><small>{preset.description}</small></span>
                  <em>apply ›</em>
                </button>
                {preset.custom ? (
                  <button
                    type="button"
                    className="appearance-preset-delete"
                    aria-label={`Delete ${preset.name} preset`}
                    onClick={() => {
                      deleteCustomPreset(preset.id);
                      setPresetTick((n) => n + 1);
                    }}
                  >
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" /></svg>
                  </button>
                ) : null}
              </div>
            ))}
            <form
              className="appearance-preset-save"
              onSubmit={(event) => {
                event.preventDefault();
                if (!saveCurrentAsPreset(newPresetName)) return;
                setNewPresetName("");
                setPresetTick((n) => n + 1);
              }}
            >
              <input value={newPresetName} onChange={(event) => setNewPresetName(event.target.value)} placeholder="name this look" aria-label="Preset name" />
              <button type="submit">save current ›</button>
            </form>
          </div>
        </details>

        <details className="settings-advanced-group appearance-wallpaper-options">
          <summary><span>Wallpaper</span><small>{bg.enabled ? fileName ?? "Choose an image" : "Off"}</small></summary>
          <div className="settings-advanced-group-content">
          <AppearanceControl label="Enabled" description="Optional image behind the workspace. Turning it off keeps your image and settings.">
            <CfgBool value={bg.enabled} onChange={value => patchBg({ enabled: value })} />
          </AppearanceControl>
          <header className="appearance-section-head appearance-section-head--actions">
            <div className="appearance-section-actions">
              <CfgAct onClick={pickImage}>choose image</CfgAct>
              {bg.path ? <CfgAct onClick={clearImage} danger>clear</CfgAct> : null}
            </div>
          </header>
          <div className="appearance-wallpaper-status">
            <div className="appearance-wallpaper-status-preview" style={previewImage ? { backgroundImage: `url("${previewImage}")` } : undefined} />
            <div>
              <strong>{fileName ?? "No image selected"}</strong>
              <small>{selectedBuiltIn ? "Built into Glyph" : bg.path ? "From this device" : "Choose a Glyph wallpaper or an image from your machine"}</small>
            </div>
          </div>
          {previewError && <p role="status">Wallpaper preview unavailable. Choose the image again if it has moved.</p>}
          <AppearanceControl label="Opacity" description="Image visibility while wallpaper is enabled.">
            <CfgSlider value={bg.opacity} min={10} max={100} step={5} onChange={(opacity) => patchBg({ opacity })} />
          </AppearanceControl>
          <details className="settings-advanced-group appearance-wallpaper-advanced">
          <summary><span>More wallpaper options</span><small>Built-in images, effects, and folder cycling</small></summary>
          <div className="settings-advanced-group-content">
          <div className="cfg-wallpaper-gallery appearance-wallpaper-gallery" role="list" aria-label="Glyph built-in wallpapers">
            {BUILT_IN_WALLPAPERS.map((wallpaper) => {
              const selected = selectedBuiltIn?.id === wallpaper.id;
              return (
                <button
                  key={wallpaper.id}
                  type="button"
                  className={`cfg-wallpaper-card${selected ? " is-selected" : ""}`}
                  aria-pressed={selected}
                  onClick={() => applyWallpaper(builtInWallpaperPath(wallpaper.id))}
                >
                  <span className="cfg-wallpaper-preview" style={{ backgroundImage: `url("${wallpaper.src}")` }} aria-hidden="true" />
                  <span className="cfg-wallpaper-card-copy"><span>{wallpaper.name}</span><small>{wallpaper.description}</small></span>
                </button>
              );
            })}
          </div>
          <div className="appearance-control-grid">
            <AppearanceControl label="Fit" description="Cover fills the window; contain shows the whole image.">
              <CfgEnum value={bg.fit} options={[{ value: "cover" as const, label: "cover (fill)" }, { value: "contain" as const, label: "contain (fit)" }]} onChange={(fit) => patchBg({ fit })} />
            </AppearanceControl>
            <AppearanceControl label="Blur" description="Softens the image while wallpaper is enabled.">
              <CfgSlider value={bg.blur} min={0} max={20} step={1} unit="px" onChange={(blur) => patchBg({ blur })} />
            </AppearanceControl>
            <AppearanceControl label="Editor opacity" description="Wallpaper visibility through the code editor in dark theme. Light theme stays opaque.">
              <CfgSlider value={p.editorWallpaperOpacity} min={0} max={50} step={5} onChange={(editorWallpaperOpacity) => setPrefs({ editorWallpaperOpacity })} />
            </AppearanceControl>
            <AppearanceControl label="Wallpaper folder" description={bg.dir ? "Switch with ⌘/Ctrl+Shift+B or from the launcher (wall:)." : "Optional. Pick a folder, then switch anytime with ⌘/Ctrl+Shift+B or from the launcher (wall:)."} wide>
              <span className="appearance-folder-value">{bg.dir ? bg.dir.split(/[\\/]/).pop() ?? bg.dir : "No folder"}</span>
              <CfgAct onClick={pickFolder}>pick folder</CfgAct>
              {bg.dir ? <CfgAct onClick={() => patchBg({ dir: "" })} danger>clear</CfgAct> : null}
            </AppearanceControl>
          </div>
          </div>
          </details>
          </div>
        </details>

        <details className="appearance-custom-css">
          <summary><span>Custom CSS</span><small>Global overrides for advanced customisation</small></summary>
          <div>
            <p>Inject custom CSS rules. Applied globally — use with care.</p>
            <AppearanceControl label="Custom CSS" description="Stylesheet overrides. Changes apply automatically." wide>
              <CfgBlock value={p.customCSS || ""} onChange={(customCSS) => setPrefs({ customCSS })} placeholder={"/* Example: make terminal text larger */\n.terminal-host { font-size: 14px; }"} rows={6} />
            </AppearanceControl>
          </div>
        </details>
      </div>
    </ConfigEditor>
  );
}
