import { ConfigEditor, CfgBool, CfgComment, CfgEnum, CfgRow, CfgSection } from "../config/controls";
import { setPrefs, usePrefs } from "../preferences";

/** Global defaults, not a per-agent grant. Runtime review rules stay unchanged. */
export function PermissionsFile() {
  const p = usePrefs();
  return <ConfigEditor>
    <CfgSection name="newChatContext" />
    <CfgComment>Defaults for new chats. Review or remove context chips before sending; changes here do not attach anything to an existing conversation.</CfgComment>
    <CfgRow name="contextBudget" comment="Maximum context attached to a new request, measured in bytes, not tokens. Roughly 8,000 English tokens per 32 KB. Glyph asks before handling attachments over the limit.">
      <CfgEnum<number> value={p.aiContextBudgetKb ?? 32} options={[8, 16, 32, 64].map(value => ({ value, label: `${value} KB` }))} onChange={aiContextBudgetKb => setPrefs({ aiContextBudgetKb })} />
    </CfgRow>
    <CfgRow name="includeTerminal" comment="Attach current terminal output by default. Review the chip before sending if output may contain secrets.">
      <CfgBool value={p.aiDefaultIncludeTerminal} onChange={aiDefaultIncludeTerminal => setPrefs({ aiDefaultIncludeTerminal })} />
    </CfgRow>
    <CfgRow name="includeCurrentFile" comment="Attach the current editor file by default when one is open.">
      <CfgBool value={p.aiDefaultIncludeFile} onChange={aiDefaultIncludeFile => setPrefs({ aiDefaultIncludeFile })} />
    </CfgRow>
    <CfgRow name="includeSelection" comment="Attach the current editor selection by default when one is active.">
      <CfgBool value={p.aiDefaultIncludeSelection} onChange={aiDefaultIncludeSelection => setPrefs({ aiDefaultIncludeSelection })} />
    </CfgRow>
    <CfgSection name="toolAccess" />
    <CfgComment>These controls apply to every agent and model. API models use Glyph’s action broker; signed-in CLIs submit validated proposals. Workspace boundaries and approval rules still apply.</CfgComment>
    <CfgRow name="workspaceFileTools" comment="Allow AI chats to inspect selected workspace files and propose edits. Existing-file changes still go through review.">
      <CfgBool value={p.aiFileToolsEnabled} onChange={aiFileToolsEnabled => setPrefs({ aiFileToolsEnabled })} />
    </CfgRow>
    <CfgRow name="connectedMcpTools" comment="Allow configured MCP integrations. Read-only calls can run directly; other integration actions always require approval.">
      <CfgBool value={p.aiMcpToolsEnabled} onChange={aiMcpToolsEnabled => setPrefs({ aiMcpToolsEnabled })} />
    </CfgRow>
  </ConfigEditor>;
}
