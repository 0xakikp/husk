import { ConfigEditor, CfgBool, CfgRow, CfgSection, settingLabel } from "../config/controls";
import { SettingsFacts, SettingsPanel, SettingsPanelLink, SettingsSplit } from "../config/layout";
import { resolveAiConversationFontSize, setPrefs, usePrefs, type Prefs } from "../preferences";
import { openSettingsArea } from "../settingsNavigation";
import { MODELS } from "../../ai/models";
import { PROVIDERS, type Provider } from "../../ai/providers";
import { engineCapabilities } from "../../ai/engineCapabilities";
import { useConfig } from "../../ai/store";
import { ModelsFile, useProviderAvailability } from "./ModelsFile";

export function AiModelsFile() {
  const p = usePrefs();
  return (
    <SettingsSplit asideLabel="AI at a glance" aside={<AiGlance prefs={p} />}>
      <ConfigEditor>
        <CfgSection name="assistant" />
        <CfgRow name="enableAI" searchId="enabled" comment="Show Ask Glyph, AI traces, and shortcuts. Turning this off does not delete your models, agents, or conversations.">
          <CfgBool value={p.aiEnabled} onChange={aiEnabled => setPrefs({ aiEnabled })} />
        </CfgRow>
      </ConfigEditor>
      <ModelsFile />
    </SettingsSplit>
  );
}

/* What the assistant will use, read from the same preferences and provider
   state the pages below edit: the default model and whether its provider can
   answer, what that engine can do in Glyph, the composer's placement, and the
   context and tool defaults. Nothing is probed beyond what the provider cards
   already check. */

// The capability rows that matter most at a glance; the provider inspector
// lists every one.
const GLANCE_CAPABILITIES = ["engine", "actions", "images"];

function ProviderState({ provider }: { provider: Provider }) {
  const availability = useProviderAvailability(provider);
  return <SettingsFacts label="Default provider" facts={[{ label: "Provider", value: provider.label, tone: availability.ready ? "ok" : "attention", detail: availability.state }]} />;
}

function AiGlance({ prefs }: { prefs: Prefs }) {
  const config = useConfig();
  const provider = PROVIDERS.find((item) => item.id === config.providerId) ?? null;
  const model = MODELS.find((item) => item.id === config.model);
  const attached = [
    prefs.aiDefaultIncludeTerminal && "terminal output",
    prefs.aiDefaultIncludeFile && "current file",
    prefs.aiDefaultIncludeSelection && "selection",
  ].filter(Boolean) as string[];
  return (
    <SettingsPanel
      title="At a glance"
      caption={<span className="settings-panel-links">
        <SettingsPanelLink onClick={() => openSettingsArea("permissions")}>Permissions</SettingsPanelLink>
        <SettingsPanelLink onClick={() => openSettingsArea("appearance", "appearance.Dock")}>Composer appearance</SettingsPanelLink>
      </span>}
    >
      <SettingsFacts
        label="Assistant"
        facts={[
          { label: "Ask Glyph", value: prefs.aiEnabled ? "On" : "Off", tone: prefs.aiEnabled ? "ok" : "off" },
          { label: "Default model", value: model?.label ?? config.model },
        ]}
      />
      {provider ? <ProviderState provider={provider} /> : null}
      {provider ? (
        <SettingsFacts
          label="In Glyph"
          facts={engineCapabilities(provider).filter((row) => GLANCE_CAPABILITIES.includes(row.name)).map((row) => ({ label: settingLabel(row.name), value: row.value }))}
        />
      ) : null}
      <SettingsFacts
        label="Composer and permissions"
        facts={[
          { label: "Composer", value: `${prefs.aiPanelDock === "left" ? "Left" : "Right"} dock · ${prefs.aiComposerSideWidthMode === "auto" ? "auto width" : `${prefs.aiComposerSideWidth}px`} · ${resolveAiConversationFontSize(prefs)}px text` },
          { label: "New chats attach", value: attached.length ? attached.join(", ") : "nothing by default", detail: `Up to ${prefs.aiContextBudgetKb ?? 32} KB of context` },
          { label: "Tools", value: [prefs.aiFileToolsEnabled ? "workspace files on" : "workspace files off", prefs.aiMcpToolsEnabled ? "integrations on" : "integrations off"].join(" · ") },
        ]}
      />
    </SettingsPanel>
  );
}
