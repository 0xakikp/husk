import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowLeft01Icon,
  Cancel01Icon,
  ComputerTerminal02Icon,
  Copy01Icon,
  LinkSquare01Icon,
  RefreshIcon,
} from "@hugeicons/core-free-icons";
import { cn } from "@/lib/utils";
import { toast } from "../toast";
import { listPorts, stopPortProcess, type PortListener } from "./api";
import { PanelHeader } from "../shell/PanelHeader";
import "../tools-hub/UtilityPanel.css";

function listenerUrl(listener: PortListener): string {
  // The utility is for development listeners. `localhost` is the least
  // surprising browser target for wildcard, IPv4, and IPv6 binds alike.
  return `http://localhost:${listener.port}`;
}

export function PortsView({
  onBack,
  onTypeCommand,
  onOpenBrowser,
}: {
  onBack: () => void;
  onTypeCommand: (command: string) => void;
  onOpenBrowser: (url: string) => void;
}) {
  const [listeners, setListeners] = useState<PortListener[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState<PortListener | null>(null);
  const [stopping, setStopping] = useState<number | null>(null);
  const confirmTitle = useId();
  const refreshTimer = useRef<number | null>(null);
  const stopButton = useRef<HTMLButtonElement | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setListeners(await listPorts());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => { if (refreshTimer.current !== null) window.clearTimeout(refreshTimer.current); };
  }, [refresh]);

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return listeners;
    return listeners.filter((listener) =>
      `${listener.port} ${listener.pid} ${listener.command} ${listener.address}`.toLowerCase().includes(term),
    );
  }, [listeners, query]);

  const copyUrl = async (listener: PortListener) => {
    const url = listenerUrl(listener);
    try {
      await writeText(url);
      toast({ title: "Local URL copied", message: url, variant: "success" });
    } catch (reason) {
      toast({ title: "Could not copy local URL", message: String(reason), variant: "error" });
    }
  };

  const stop = async () => {
    if (!confirmStop) return;
    const listener = confirmStop;
    setStopping(listener.pid);
    try {
      await stopPortProcess(listener.pid, listener.port);
      toast({ title: `Stopped ${listener.command}`, message: `Port ${listener.port} is closing.`, variant: "success" });
      setConfirmStop(null);
      setExpanded(null);
      refreshTimer.current = window.setTimeout(() => void refresh(), 350);
    } catch (reason) {
      toast({ title: "Could not stop process", message: String(reason), variant: "error" });
    } finally {
      setStopping(null);
    }
  };

  return (
    <div className="utility-panel">
      <PanelHeader icon={ComputerTerminal02Icon} hue="connect" title="Ports" context={`Local · ${listeners.length} listening`} actions={<>
        <button type="button" onClick={onBack} aria-label="Back to tools" title="Back to tools" className="utility-icon-button panel-header-action">
          <HugeiconsIcon icon={ArrowLeft01Icon} size={16} strokeWidth={2} />
        </button>
        <button type="button" disabled={loading} onClick={() => void refresh()} aria-label="Refresh ports" title="Refresh ports" className="utility-icon-button panel-header-action">
          <HugeiconsIcon icon={RefreshIcon} className={cn(loading && "animate-spin")} size={16} strokeWidth={2} />
        </button>
      </>} />

      <div className="utility-toolbar">
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter port, process, or PID"
          aria-label="Filter local ports"
          className="utility-input"
        />
        <p className="utility-help">Local TCP listeners only. Stop sends a graceful SIGTERM to the selected process.</p>
      </div>

      <div className="utility-body" aria-busy={loading}>
        {error ? (
          <div className="utility-error" role="alert">
            <p>Could not inspect local ports</p>
            <p className="utility-help">{error}</p>
            <button type="button" onClick={() => void refresh()} className="utility-action">Try again</button>
          </div>
        ) : loading && listeners.length === 0 ? (
          <p role="status" className="utility-empty">Inspecting local listeners…</p>
        ) : visible.length === 0 ? (
          <p role="status" className="utility-empty">{listeners.length ? "No ports match this filter." : "No local TCP listeners found."}</p>
        ) : (
          <div className="ports-list">
            {visible.map((listener) => {
              const id = `${listener.pid}:${listener.port}:${listener.address}`;
              const isExpanded = expanded === id;
              return (
                <div key={id} className="ports-listener" data-expanded={isExpanded}>
                  <button type="button" aria-expanded={isExpanded} onClick={() => setExpanded(isExpanded ? null : id)} className="ports-listener-toggle">
                    <span className="ports-number">:{listener.port}</span>
                    <span className="ports-process">
                      <span>{listener.command}</span>
                      <span>{listener.address || "local"} · PID {listener.pid}</span>
                    </span>
                    <span className="ports-listening" role="img" aria-label="Listening" />
                  </button>
                  {isExpanded ? (
                    <div className="utility-actions ports-listener-actions">
                      <button type="button" onClick={() => onOpenBrowser(listenerUrl(listener))} className="utility-action"><HugeiconsIcon icon={LinkSquare01Icon} size={12} />Open</button>
                      <button type="button" onClick={() => void copyUrl(listener)} className="utility-action"><HugeiconsIcon icon={Copy01Icon} size={12} />Copy URL</button>
                      <button type="button" title={`Stage without running: curl -I ${listenerUrl(listener)}`} onClick={() => onTypeCommand(`curl -I ${listenerUrl(listener)}`)} className="utility-action"><HugeiconsIcon icon={ComputerTerminal02Icon} size={12} />Stage curl</button>
                      <button type="button" onClick={(event) => { stopButton.current = event.currentTarget; setConfirmStop(listener); }} className="utility-action utility-action-danger ports-stop"><HugeiconsIcon icon={Cancel01Icon} size={12} />Stop</button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {confirmStop ? (
        <section className="ports-confirm" aria-labelledby={confirmTitle} onKeyDown={(event) => {
          if (event.key === "Escape" && stopping === null) { event.preventDefault(); event.stopPropagation(); setConfirmStop(null); stopButton.current?.focus(); }
        }}>
          <p id={confirmTitle}>Stop {confirmStop.command} on port {confirmStop.port}?</p>
          <p className="utility-help">This asks the local process to exit gracefully. Any active work in it may stop.</p>
          <div className="utility-actions">
            <button type="button" autoFocus disabled={stopping !== null} onClick={() => { setConfirmStop(null); stopButton.current?.focus(); }} className="utility-action">Cancel</button>
            <button type="button" disabled={stopping !== null} onClick={() => void stop()} className="utility-action utility-action-danger">{stopping ? "Stopping…" : "Stop process"}</button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
