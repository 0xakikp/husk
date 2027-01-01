import { ConfigEditor, CfgSection } from "../config/controls";
import { SettingsFacts, SettingsPanel, SettingsSplit } from "../config/layout";
import { usePrefs } from "../preferences";
import { useNativeConfigStatus } from "../nativeConfig";
import { useSentryEnabled } from "../crashReporting";
import { savedClipCount, useClipHistory, useClipVault } from "../../clipboard/store";
import { CrashFile } from "./CrashFile";
import { TerminalHistorySettings } from "./TerminalHistorySettings";
import { ClipboardPrivacySettings } from "./ClipboardPrivacySettings";

export function PrivacyFile() {
  return (
    <SettingsSplit asideLabel="Privacy at a glance" aside={<PrivacyGlance />}>
      <ConfigEditor>
        <CfgSection name="savedTerminalOutput" />
        <TerminalHistorySettings />
        <CfgSection name="clipboardHistory" />
        <ClipboardPrivacySettings />
      </ConfigEditor>
      <CrashFile />
    </SettingsSplit>
  );
}

/* What this device keeps, from the same preferences and stores the controls
   beside it change. The saved-output archive is never opened to measure it:
   its limits are the ones Glyph enforces. */
export function PrivacyGlance() {
  const prefs = usePrefs();
  const config = useNativeConfigStatus();
  const crashReports = useSentryEnabled();
  const vault = useClipVault();
  useClipHistory();
  const saved = savedClipCount();
  const days = prefs.terminalScrollbackRetentionDays;
  const clipboard = prefs.clipboardHistory === "off" ? "Off"
    : prefs.clipboardHistory === "session" || vault.phase === "unavailable" ? "This launch only"
      : "Saved, encrypted";
  return (
    <SettingsPanel title="Kept on this device">
      <SettingsFacts
        label="Stored data"
        facts={[
          {
            label: "Terminal output",
            value: prefs.terminalRestoreScrollback ? `Saved for ${days} day${days === 1 ? "" : "s"}` : "Not saved",
            detail: prefs.terminalRestoreScrollback ? "Plain text · up to 1 MiB per pane, 20 MiB in all" : "Live scrollback ends with its terminal.",
          },
          {
            label: "Clipboard",
            value: clipboard,
            /* Saved is chosen, but its encrypted storage could not open. */
            detail: prefs.clipboardHistory === "saved" && vault.phase === "unavailable"
              ? "Saved history is unavailable; nothing is written unencrypted."
              : prefs.clipboardHistory === "saved" || saved ? `${saved} item${saved === 1 ? "" : "s"} saved` : undefined,
          },
          { label: "Crash reports", value: crashReports ? "On" : "Off", detail: crashReports ? "Error messages and stack traces are sent when something fails." : "Nothing is sent." },
          {
            label: "Preferences",
            value: <code>{config.path ?? "~/.husk/config.toml"}</code>,
            detail: "Non-secret settings. Keys and tokens stay in the system keychain.",
          },
        ]}
      />
    </SettingsPanel>
  );
}
