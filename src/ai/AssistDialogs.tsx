import { useEffect, useMemo, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { PlayIcon } from "@hugeicons/core-free-icons";
import { suggestCommand, explainError, secretsInOutput } from "./assist";
import {
  getActiveTerminalCwd,
  readActiveTerminal,
  runInActiveTerminal,
  stageCommandInActiveTerminal,
} from "./terminalContext";
import { toast } from "../toast";

/** Describe a task → AI suggests a single command you can insert, run, or copy. */
export function SuggestDialog({ onClose }: { onClose: () => void }) {
  const [intent, setIntent] = useState("");
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  /* Why the terminal's recent output was left out of the last request. */
  const [withheld, setWithheld] = useState<string[]>([]);

  const go = async () => {
    const q = intent.trim();
    if (!q || busy) return;
    setBusy(true);
    setErr("");
    setResult("");
    const tail = readActiveTerminal();
    setWithheld(secretsInOutput(tail));
    try {
      setResult(await suggestCommand(q, getActiveTerminalCwd(), tail));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Suggest command" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>Suggest a command</span>
          <button type="button" className="ai-icon" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="modal-body">
          <div className="jobs-new">
            <input
              autoFocus
              value={intent}
              placeholder="Describe what you want to do…"
              onChange={(e) => setIntent(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void go();
                }
              }}
            />
            <button type="button" className="rb-run" onClick={() => void go()} disabled={busy} title="Suggest" aria-label="Suggest command">
              <HugeiconsIcon icon={PlayIcon} size={12} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
          {withheld.length ? (
            <p className="assist-note">
              The terminal's recent output was left out of this request because it may contain a secret ({withheld.join(", ")}).
            </p>
          ) : null}
          {busy ? <p className="rb-empty">Thinking…</p> : null}
          {err ? <p className="assist-err">{err}</p> : null}
          {result ? (
            <>
              <pre className="assist-cmd">{result}</pre>
              <div className="assist-actions">
                <button type="button" onClick={() => { stageCommandInActiveTerminal(result); onClose(); }}>
                  Insert
                </button>
                <button type="button" onClick={() => { runInActiveTerminal(result); onClose(); }}>
                  Run
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(result);
                    toast({ title: "Copied command", variant: "info" });
                  }}
                >
                  Copy
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Explain a failed command + suggest a fix. */
export function ExplainDialog({
  command,
  output,
  exitCode,
  sensitive = false,
  onClose,
}: {
  command: string;
  output: string;
  exitCode: number | null;
  /** A caller that knows the output is sensitive says so; the dialog also
   *  scans it, so output that may hold a secret always waits for review. */
  sensitive?: boolean;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const secrets = useMemo(() => secretsInOutput(output), [output]);
  const flagged = sensitive || secrets.length > 0;
  /* "Analyze anyway" approves this output only, never the next one. */
  const [approvedOutput, setApprovedOutput] = useState<string | null>(null);
  const approved = !flagged || approvedOutput === output;
  const [busy, setBusy] = useState(approved);

  useEffect(() => {
    if (!approved) return;
    let alive = true;
    setText("");
    setErr("");
    setBusy(true);
    void explainError(command, output, exitCode)
      .then((t) => alive && setText(t))
      .catch((e) => alive && setErr(e instanceof Error ? e.message : String(e)))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [command, output, exitCode, approved]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Explain error" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>Explain error{exitCode != null ? ` (exit ${exitCode})` : ""}</span>
          <button type="button" className="ai-icon" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="modal-body">
          {!approved ? (
            <div className="flex flex-col gap-3">
              <p className="m-0 text-[12px] leading-relaxed text-amber-300/90">
                This output may contain a token, password, or another secret{secrets.length ? ` (${secrets.join(", ")})` : ""}. Glyph has not sent it to the AI provider.
              </p>
              <div className="assist-actions">
                <button type="button" onClick={() => setApprovedOutput(output)}>Analyze anyway</button>
              </div>
            </div>
          ) : (
            <>
              {busy ? <p className="rb-empty">Analyzing…</p> : null}
              {err ? <p className="assist-err">{err}</p> : null}
              {text ? <div className="assist-explain">{text}</div> : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
