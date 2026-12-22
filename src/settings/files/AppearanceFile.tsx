import { useCallback, useId, useMemo, useState, type ReactNode } from "react";
import { resolveAiConversationFontSize, usePrefs, setPrefs, type AiFontSizeMode } from "../preferences";
import {
  allPresets,
  applyAppearancePreset,
  saveCurrentAsPreset,
  deleteCustomPreset,
} from "../appearancePresets";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  ConfigEditor,
  CfgAct,
  CfgBlock,
  CfgColor,
  CfgEnum,
  CfgSlider,
  SettingsFieldContext,
} from "../config/controls";
import { AppearanceStudio } from "../studio/AppearanceStudio";
import type { StudioDraft } from "../studio/studioDraft";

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
  const aiConversationFontSize = resolveAiConversationFontSize(p);
  // The Studio's reversible draft lives here so presets can respect it.
  const [draft, setDraft] = useState<StudioDraft>({});
  const studioDirty = Object.keys(draft).length > 0;
  /* Custom presets are mirrored from config.toml into the synchronous browser
     cache, so a tick forces the list to re-read after a save or delete. */
  const [presetTick, setPresetTick] = useState(0);
  const [newPresetName, setNewPresetName] = useState("");
  const presets = useMemo(() => allPresets(), [presetTick]);
  const bg = p.background;

  const pickFolder = useCallback(async () => {
    const selected = await openDialog({ directory: true, multiple: false });
    if (selected && typeof selected === "string") {
      setPrefs({ background: { ...bg, dir: selected } });
    }
  }, [bg]);

  return (
    <ConfigEditor>
      <div className="appearance-workbench">
        <AppearanceStudio saved={p} draft={draft} onDraft={setDraft} />

        <section className="appearance-workbench-section appearance-composer-options" aria-label="Ask Glyph appearance">
          <header className="appearance-section-head"><h3>Ask Glyph</h3></header>
          <div className="appearance-control-grid">
            <AppearanceControl label="Dock" description="Which side the AI panel sits on, in both the terminal and editor."><CfgEnum<"left" | "right"> value={p.aiPanelDock} onChange={(aiPanelDock) => setPrefs({ aiPanelDock })} options={[{ value: "left", label: "Left" }, { value: "right", label: "Right" }]} /></AppearanceControl>
            <AppearanceControl label="Side-by-side width" description={p.aiComposerSideWidthMode === "auto"
              ? "Auto fits the chat to the window, explorer and terminal splits, and keeps the terminal usable. Drag the chat's edge to choose a width."
              : `Manual keeps ${p.aiComposerSideWidth}px, narrowed only when the terminal needs room. Double-click the chat's edge, or choose Auto, to return.`}>
              <CfgEnum<"auto" | "manual"> value={p.aiComposerSideWidthMode} onChange={(aiComposerSideWidthMode) => setPrefs({ aiComposerSideWidthMode })} options={[{ value: "auto", label: "Auto" }, { value: "manual", label: "Manual" }]} />
            </AppearanceControl>
            <AppearanceControl
              label="Conversation text"
              description={p.aiFontSizeMode === "terminal"
                ? `${aiConversationFontSize}px now — one pixel below terminal text, kept between 12–15px.`
                : `${aiConversationFontSize}px custom size for messages, input, and code.`}
            >
              <CfgEnum<AiFontSizeMode>
                value={p.aiFontSizeMode}
                onChange={(aiFontSizeMode) => setPrefs({ aiFontSizeMode })}
                variant="segmented"
                options={[
                  { value: "terminal", label: "Follow terminal" },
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
            <summary><span>Panel transparency</span><small>Opacity, blur and tint behind conversations</small></summary>
            <div className="settings-advanced-group-content appearance-control-grid">
              <AppearanceControl label="Opacity" searchId="AI opacity" description="100% keeps the panel opaque. Narrow docks stay opaque for readability."><CfgSlider value={p.aiMiniOpacity} min={10} max={100} step={5} unit="%" onChange={(aiMiniOpacity) => setPrefs({ aiMiniOpacity })} /></AppearanceControl>
              <AppearanceControl label="Background blur" searchId="AI blur" description="Softens what is behind a translucent AI panel. Lower opacity to see the effect."><CfgSlider value={p.aiMiniBgBlur} min={0} max={20} step={1} unit="px" onChange={(aiMiniBgBlur) => setPrefs({ aiMiniBgBlur })} /></AppearanceControl>
              <AppearanceControl label="Background dim" description="Adds a dark tint in dark theme, or a light tint in light theme, behind conversation text."><CfgSlider value={p.aiMiniBgDim} min={0} max={90} step={5} unit="%" onChange={(aiMiniBgDim) => setPrefs({ aiMiniBgDim })} /></AppearanceControl>
              <AppearanceControl label="Background style" description="Theme background or a custom solid colour in dark theme."><CfgEnum value={p.aiComposerBgStyle === "gradient" ? "solid" : p.aiComposerBgStyle} onChange={(aiComposerBgStyle) => setPrefs({ aiComposerBgStyle })} options={[{ value: "default", label: "Theme" }, { value: "solid", label: "Solid" }]} /></AppearanceControl>
              <AppearanceControl label="Background color" description="Used by Solid in dark theme. Theme backgrounds keep their own colour."><CfgColor value={p.aiComposerBgColor} onChange={(aiComposerBgColor) => setPrefs({ aiComposerBgColor })} /></AppearanceControl>
            </div>
          </details>
        </section>

        <details className="settings-advanced-group appearance-preset-options">
          <summary><span>Appearance presets</span><small>Apply or save a complete look</small></summary>
          <header className="appearance-section-head">
            <div>
              <small>{studioDirty
                ? "Apply or cancel your Studio changes before switching presets."
                : "Precision restores the original graphite design, sage accent and system monospace. Pitch Black keeps your accent and fonts, with opaque black surfaces and wallpaper off. Kath adds atmosphere. Your wallpaper files and shell configuration are always kept."}</small>
            </div>
          </header>
          <div className="appearance-preset-list">
            {presets.map((preset) => (
              <div key={preset.id} className="appearance-preset">
                <button
                  type="button"
                  className="appearance-preset-apply"
                  disabled={studioDirty}
                  onClick={() => {
                    applyAppearancePreset(preset);
                    setPresetTick((n) => n + 1);
                  }}
                >
                  <span><strong>{preset.name}</strong><small>{preset.description}</small></span>
                  <em>Apply</em>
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
              <input value={newPresetName} onChange={(event) => setNewPresetName(event.target.value)} placeholder="Name this look" aria-label="Preset name" />
              <button type="submit">Save current</button>
            </form>
          </div>
        </details>

        <details className="settings-advanced-group appearance-wallpaper-options">
          <summary><span>Wallpaper folder</span><small>{bg.dir ? bg.dir.split(/[\\/]/).pop() ?? bg.dir : "Off"}</small></summary>
          <div className="settings-advanced-group-content appearance-control-grid">
            <AppearanceControl label="Wallpaper folder" description={bg.dir ? "Switch with ⌘/Ctrl+Shift+B or from the launcher (wall:)." : "Optional. Pick a folder, then switch anytime with ⌘/Ctrl+Shift+B or from the launcher (wall:)."} wide>
              <span className="appearance-folder-value">{bg.dir ? bg.dir.split(/[\\/]/).pop() ?? bg.dir : "No folder"}</span>
              <CfgAct onClick={pickFolder}>Pick folder</CfgAct>
              {bg.dir ? <CfgAct onClick={() => setPrefs({ background: { ...bg, dir: "" } })} danger>Clear</CfgAct> : null}
            </AppearanceControl>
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
