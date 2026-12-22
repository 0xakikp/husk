import { ConfigEditor, CfgSection } from "../config/controls";
import { CrashFile } from "./CrashFile";
import { TerminalHistorySettings } from "./TerminalHistorySettings";
import { ClipboardPrivacySettings } from "./ClipboardPrivacySettings";

export function PrivacyFile() {
  return <>
    <ConfigEditor>
      <CfgSection name="savedTerminalOutput" />
      <TerminalHistorySettings />
      <CfgSection name="clipboardHistory" />
      <ClipboardPrivacySettings />
    </ConfigEditor>
    <CrashFile />
  </>;
}
