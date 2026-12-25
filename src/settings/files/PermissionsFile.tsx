import { useId, useRef, useState } from "react";
import { removeProtectionAssignment, saveProtectionAssignment, useProtectionAssignments } from "../../guard/assignments";
import {
  assignmentKey,
  CLOUD_PROVIDER_LABEL,
  CLOUD_PROVIDERS,
  OTHER_TARGET_CATEGORIES,
  PROTECTION_LEVEL_DESCRIPTION,
  PROTECTION_LEVEL_LABEL,
  PROTECTION_LEVELS,
  PROTECTION_TARGET_KINDS,
  PROTECTION_TARGET_LABEL,
  type CloudProvider,
  type ProtectionAssignment,
  type ProtectionLevel,
  type ProtectionTargetKind,
} from "../../guard/policy";
import { ProtectionLevelBadge } from "../../guard/ProtectionLevelBadge";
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
    <ProductionGuardSettings />
  </ConfigEditor>;
}

/* Settings → Permissions · Production Guard (Phase 10C). The three levels and
 * the explicit assignments. Only policy and the stored assignments are read
 * here: nothing in Settings looks at a terminal. */

const VALUE_HINT: Readonly<Record<ProtectionTargetKind, string>> = {
  workspace: "/srv/app",
  "ssh-host": "deploy@host or an ssh alias",
  "kubernetes-context": "Exact context name",
  "cloud-profile": "Exact name",
  "terraform-workspace": "Exact workspace name",
  other: "Exact name",
};

const DEFAULT_SCOPE: Partial<Record<ProtectionTargetKind, string>> = { "cloud-profile": "aws", other: "docker-context" };

/** "AWS profile", "Docker context", "Workspace folder"… */
export function assignmentTargetLabel(assignment: Pick<ProtectionAssignment, "kind" | "scope">): string {
  if (assignment.kind === "cloud-profile" && assignment.scope) return CLOUD_PROVIDER_LABEL[assignment.scope as CloudProvider] ?? `${assignment.scope} cloud profile`;
  if (assignment.kind === "other" && assignment.scope) return OTHER_TARGET_CATEGORIES[assignment.scope] ?? `${assignment.scope} target`;
  return PROTECTION_TARGET_LABEL[assignment.kind];
}

function LevelOptions() {
  return <>{PROTECTION_LEVELS.map((level) => <option key={level} value={level}>{PROTECTION_LEVEL_LABEL[level]}</option>)}</>;
}

function ProductionGuardSettings() {
  const assignments = useProtectionAssignments();
  const [kind, setKind] = useState<ProtectionTargetKind>("workspace");
  const [scope, setScope] = useState("");
  const [value, setValue] = useState("");
  const [level, setLevel] = useState<ProtectionLevel>("protected");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const kindRef = useRef<HTMLSelectElement>(null);
  const id = useId();
  const scoped = kind === "cloud-profile" || kind === "other";
  const currentScope = scoped ? scope || DEFAULT_SCOPE[kind]! : undefined;

  const assign = () => {
    const result = saveProtectionAssignment({ kind, value, level, ...(currentScope ? { scope: currentScope } : {}) });
    if (!result.ok) { setError(result.error); setStatus(""); return; }
    setError(null);
    setValue("");
    setStatus(`${assignmentTargetLabel(result.assignment)} ${result.assignment.value} is now ${PROTECTION_LEVEL_LABEL[result.assignment.level]}.`);
  };

  const change = (assignment: ProtectionAssignment, next: ProtectionLevel) => {
    const result = saveProtectionAssignment({ ...assignment, level: next });
    setStatus(result.ok ? `${assignmentTargetLabel(assignment)} ${assignment.value} is now ${PROTECTION_LEVEL_LABEL[next]}.` : result.error);
  };

  const remove = (assignment: ProtectionAssignment) => {
    removeProtectionAssignment(assignment);
    setStatus(`Removed ${assignmentTargetLabel(assignment)} ${assignment.value}. It uses the default again.`);
    // The focused button is gone; keep the keyboard in this section.
    kindRef.current?.focus();
  };

  return (
    <>
      <section className="cfg-section" aria-label="Production Guard">
        <h2 className="cfg-sec">Production Guard</h2>
      </section>
      <CfgComment>
        Production Guard decides what Ask Glyph, Suggest command, Terminal Pilot and workflows may run in a terminal, and when they ask first. AI edits auto-apply only in Trusted development. Commands you type yourself are never affected.
      </CfgComment>
      <div className="cfg-setting guard-settings-levels" data-setting-key="productionGuard" tabIndex={-1}>
        <ul className="guard-level-list" aria-label="Protection levels">
          {PROTECTION_LEVELS.map((item) => (
            <li key={item}>
              <ProtectionLevelBadge level={item} />
              <span>{PROTECTION_LEVEL_DESCRIPTION[item]}</span>
            </li>
          ))}
        </ul>
      </div>
      <CfgComment>
        Without an assignment, an SSH host, Kubernetes context, cloud profile, Terraform workspace or other target is Reviewed execution, and a local folder that reaches none of them is Trusted development. A folder assignment covers its subfolders, and the most specific one applies. When a command reaches several targets, the strictest level wins. A name such as “prod” adds a hint, never a level.
      </CfgComment>

      <section className="cfg-section" aria-label="Protection assignments">
        <h2 className="cfg-sec">Protection assignments</h2>
      </section>
      <div className="cfg-setting guard-assignments" data-setting-key="productionGuardAssignments" tabIndex={-1}>
        {assignments.length ? (
          <ul className="guard-assignment-list" aria-label="Assigned targets">
            {assignments.map((assignment) => {
              const label = assignmentTargetLabel(assignment);
              return (
                <li key={assignmentKey(assignment)} className="guard-assignment">
                  <span className="guard-assignment-target">
                    <span className="guard-assignment-kind">{label}</span>
                    <code className="guard-assignment-value">{assignment.value}</code>
                  </span>
                  <span className="cfg-select">
                    <select className="cfg-enum" aria-label={`Protection level for ${label} ${assignment.value}`} value={assignment.level}
                      onChange={(event) => change(assignment, event.target.value as ProtectionLevel)}>
                      <LevelOptions />
                    </select>
                  </span>
                  <button type="button" className="cfg-act cfg-act-danger" aria-label={`Remove ${label} ${assignment.value}`} onClick={() => remove(assignment)}>Remove</button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="cfg-note guard-assignment-empty">No targets are assigned. Everything uses the defaults above.</p>
        )}
        <form className="guard-assignment-form" aria-label="Assign a protection level" onSubmit={(event) => { event.preventDefault(); assign(); }}>
          <label className="guard-assignment-field">
            <span>Target</span>
            <span className="cfg-select">
              <select ref={kindRef} className="cfg-enum" value={kind} onChange={(event) => { setKind(event.target.value as ProtectionTargetKind); setScope(""); setError(null); }}>
                {PROTECTION_TARGET_KINDS.map((item) => <option key={item} value={item}>{PROTECTION_TARGET_LABEL[item]}</option>)}
              </select>
            </span>
          </label>
          {kind === "cloud-profile" ? (
            <label className="guard-assignment-field">
              <span>Provider</span>
              <span className="cfg-select">
                <select className="cfg-enum" value={currentScope} onChange={(event) => setScope(event.target.value)}>
                  {CLOUD_PROVIDERS.map((item) => <option key={item} value={item}>{CLOUD_PROVIDER_LABEL[item]}</option>)}
                </select>
              </span>
            </label>
          ) : kind === "other" ? (
            <label className="guard-assignment-field">
              <span>Category</span>
              <span className="cfg-select">
                <select className="cfg-enum" value={currentScope} onChange={(event) => setScope(event.target.value)}>
                  {Object.entries(OTHER_TARGET_CATEGORIES).map(([item, label]) => <option key={item} value={item}>{label}</option>)}
                </select>
              </span>
            </label>
          ) : null}
          <label className="guard-assignment-field is-value">
            <span>{kind === "workspace" ? "Folder" : kind === "ssh-host" ? "Host" : "Name"}</span>
            <input className="cfg-text" value={value} placeholder={VALUE_HINT[kind]} spellCheck={false} autoComplete="off"
              aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined}
              onChange={(event) => { setValue(event.target.value); setError(null); }} />
          </label>
          <label className="guard-assignment-field">
            <span>Level</span>
            <span className="cfg-select">
              <select className="cfg-enum" value={level} onChange={(event) => setLevel(event.target.value as ProtectionLevel)}>
                <LevelOptions />
              </select>
            </span>
          </label>
          <button type="submit" className="cfg-act">Assign</button>
          {error ? <p id={`${id}-error`} className="settings-field-error guard-assignment-error" role="alert">{error}</p> : null}
        </form>
        <p className="guard-assignment-status" role="status" aria-live="polite">{status}</p>
      </div>
    </>
  );
}
