import { useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon, Cancel01Icon, Copy01Icon, CodeIcon } from "@hugeicons/core-free-icons";
import { PanelHeader } from "../shell/PanelHeader";
import { toast } from "../toast";
import { DEV_TOOL_MODES, transformDevValue, type DevToolMode, type JsonOperation } from "./transforms";
import "../tools-hub/UtilityPanel.css";

const placeholders: Record<DevToolMode, string> = {
  json: '{ "project": "glyph" }',
  jwt: "eyJhbGciOi...",
  base64: "Text to encode, or Base64 to decode",
  url: "Text or URL component to encode",
  uuid: "No input needed",
  timestamp: "1723276800 or 2026-08-10T00:00:00Z",
};

export function DevToolsView({ onBack }: { onBack: () => void }) {
  const [mode, setMode] = useState<DevToolMode>("json");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [jsonOperation, setJsonOperation] = useState<JsonOperation>("format");
  const [decode, setDecode] = useState(false);

  const selectMode = (next: DevToolMode) => {
    setMode(next);
    setInput("");
    setOutput("");
    setNote(null);
    setError(null);
    setDecode(false);
  };

  const transform = () => {
    try {
      const result = transformDevValue(mode, input, { jsonOperation, decode });
      setOutput(result.output);
      setNote(result.note ?? null);
      setError(null);
    } catch (reason) {
      setOutput("");
      setNote(null);
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  };

  const copy = async () => {
    if (!output) return;
    try {
      await writeText(output);
      toast({ title: "Result copied", variant: "success" });
    } catch (reason) {
      toast({ title: "Could not copy result", message: String(reason), variant: "error" });
    }
  };

  const actionLabel = mode === "uuid" ? "Generate UUID" : mode === "jwt" ? "Decode JWT" : mode === "timestamp" ? "Convert time" : mode === "json" ? (jsonOperation === "minify" ? "Minify JSON" : "Format JSON") : decode ? "Decode" : "Encode";
  const expectsInput = mode !== "uuid";

  return (
    <div className="utility-panel">
      <PanelHeader icon={CodeIcon} title="Dev Tools" context="Local only" actions={
        <button type="button" onClick={onBack} aria-label="Back to tools" title="Back to tools" className="utility-icon-button panel-header-action">
          <HugeiconsIcon icon={ArrowLeft01Icon} size={16} strokeWidth={2} />
        </button>
      } />

      <div className="dev-tools-modes" role="group" aria-label="Developer tool">
        {DEV_TOOL_MODES.map((tool) => (
          <button
            key={tool.id}
            type="button"
            onClick={() => selectMode(tool.id)}
            aria-pressed={mode === tool.id}
          >
            <span className="dev-tools-mode-label">{tool.label}</span>
            <span className="dev-tools-mode-hint">{tool.hint}</span>
          </button>
        ))}
      </div>

      <div className="utility-body">
        <div className="dev-tools-options">
          {mode === "json" ? (
            <>
              <span>JSON mode</span>
              {(["format", "minify"] as JsonOperation[]).map((operation) => <button key={operation} type="button" aria-pressed={jsonOperation === operation} onClick={() => setJsonOperation(operation)} className="utility-action">{operation}</button>)}
            </>
          ) : mode === "base64" || mode === "url" ? (
            <>
              <span>Direction</span>
              <button type="button" aria-pressed={!decode} onClick={() => setDecode(false)} className="utility-action">encode</button>
              <button type="button" aria-pressed={decode} onClick={() => setDecode(true)} className="utility-action">decode</button>
            </>
          ) : mode === "jwt" ? <span>Decode only; no signature verification.</span> : <span>Nothing is sent outside Glyph.</span>}
        </div>

        {expectsInput ? (
          <label className="block">
            <span className="utility-label">Input</span>
            <textarea value={input} onChange={(event) => setInput(event.target.value)} placeholder={placeholders[mode]} spellCheck={false} className="utility-code" />
          </label>
        ) : (
          <p className="utility-help">Generate a standard UUID v4 locally. It is useful as an identifier, not as a secret.</p>
        )}

        <div className="utility-actions dev-tools-run">
          <button type="button" onClick={transform} className="utility-action utility-action-primary">{actionLabel}</button>
          {(input || output || error) ? <button type="button" onClick={() => { setInput(""); setOutput(""); setNote(null); setError(null); }} className="utility-action"><HugeiconsIcon icon={Cancel01Icon} size={12} />Clear</button> : null}
        </div>

        {error ? <p role="alert" className="utility-error">{error}</p> : null}
        {output ? (
          <div className="dev-tools-output">
            <div className="utility-label">Output <button type="button" onClick={() => void copy()} className="utility-action"><HugeiconsIcon icon={Copy01Icon} size={12} />Copy</button></div>
            <textarea aria-label="Output" readOnly value={output} spellCheck={false} className="utility-code" />
            {note ? <p className="utility-help">{note}</p> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
