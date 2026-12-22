import { ConfigEditor, CfgBool, CfgRow, CfgSection } from "../config/controls";
import { setPrefs, usePrefs } from "../preferences";
import { ModelsFile } from "./ModelsFile";

export function AiModelsFile() {
  const p = usePrefs();
  return <>
    <ConfigEditor>
      <CfgSection name="assistant" />
      <CfgRow name="enableAI" searchId="enabled" comment="Show Ask Glyph, AI traces, and shortcuts. Turning this off does not delete your models, agents, or conversations.">
        <CfgBool value={p.aiEnabled} onChange={aiEnabled => setPrefs({ aiEnabled })} />
      </CfgRow>
    </ConfigEditor>
    <ModelsFile />
  </>;
}
