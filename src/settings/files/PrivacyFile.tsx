import { ConfigEditor, CfgSection } from "../config/controls";
import { CrashFile } from "./CrashFile";
import { TerminalHistorySettings } from "./TerminalHistorySettings";

export function PrivacyFile() {
  return <>
    <ConfigEditor>
      <CfgSection name="savedTerminalOutput" />
      <TerminalHistorySettings />
    </ConfigEditor>
    <CrashFile />
  </>;
}
