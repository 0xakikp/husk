import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import { runGitOutput } from "../git/client";
import { openSettingsTo } from "../settings/settingsNavigation";
import { getWorkspaceRoot } from "../workspace/store";
import { isWithin } from "./manager";
import { activeDocument, languageService, subscribeActiveDocument, type ActiveDocument, type LanguageService } from "./service";

type View =
  | { kind: "hidden" }
  | { kind: "untrusted"; name: string; suggest: string | null }
  | { kind: "missing"; name: string; commands: string }
  | { kind: "starting"; name: string; progress: string | null }
  | { kind: "running"; name: string; key: string; progress: string | null; errors: number; warnings: number; detail: string; notice: Notice | null }
  | { kind: "failed"; name: string; key: string; message: string }
  | { kind: "stopped"; name: string; key: string };

type Notice = { level: "error" | "warning"; text: string };

const suggestions = new Map<string, { at: number; value: string | null }>();

/** The folder to offer for trust: the workspace's Git top level when the file
    is inside it, else the workspace folder. Outside the workspace nothing is
    offered here (Settings can still trust any folder). */
async function suggestRoot(path: string): Promise<string | null> {
  const workspace = getWorkspaceRoot();
  if (!workspace || !isWithin(path, workspace)) return null;
  const cached = suggestions.get(workspace);
  if (cached && Date.now() - cached.at < 60_000) return cached.value && isWithin(path, cached.value) ? cached.value : workspace;
  let value: string | null = workspace;
  try {
    const top = (await runGitOutput(["rev-parse", "--show-toplevel"], workspace, { timeout: 5 })).stdout.trim();
    if (top && isWithin(path, top)) value = top;
  } catch { /* not a repository */ }
  suggestions.set(workspace, { at: Date.now(), value });
  return value;
}

async function compute(service: LanguageService, doc: ActiveDocument | null): Promise<View> {
  if (!doc || doc.remote || doc.model.isDisposed()) return { kind: "hidden" };
  const { manager, bridge } = service;
  const adapter = manager.adapterFor(doc.path);
  if (!adapter) return { kind: "hidden" };
  const name = adapter.name;
  const key = bridge.keyFor(doc.model);
  if (key) {
    const status = manager.statusFor(key);
    if (status?.state.kind === "running") {
      const problems = bridge.problems(doc.model) ?? { errors: 0, warnings: 0 };
      const detail = [status.version ? `${name} ${status.version}` : name, status.program ?? status.command, status.root].filter(Boolean).join("\n");
      return { kind: "running", name, key, progress: status.progress, ...problems, detail, notice: status.notice };
    }
  }
  if (bridge.isPending(doc.model)) {
    const placement = await manager.place(doc.path);
    const status = placement.trustedRoot ? manager.statusFor(manager.keyOf(placement.trustedRoot, adapter.id)) : null;
    return { kind: "starting", name, progress: status?.progress ?? null };
  }
  const { placement } = await manager.eligibility(doc.path, false);
  if (!placement?.trustedRoot) return { kind: "untrusted", name, suggest: await suggestRoot(doc.path) };
  const entryKey = manager.keyOf(placement.trustedRoot, adapter.id);
  const status = manager.statusFor(entryKey);
  if (status?.state.kind === "error") return { kind: "failed", name, key: entryKey, message: status.state.message };
  if (status?.state.kind === "unavailable" && status.command) return { kind: "failed", name, key: entryKey, message: status.state.message };
  const launch = await manager.detect(adapter, placement.trustedRoot);
  if (!launch) return { kind: "missing", name, commands: adapter.launch.map((candidate) => candidate.command).join(" or ") };
  if (status?.state.kind === "stopped") return { kind: "stopped", name, key: entryKey };
  return { kind: "starting", name, progress: null };
}

export default function LspStatusSegment() {
  const service = languageService();
  const doc = useSyncExternalStore(subscribeActiveDocument, activeDocument);
  const [view, setView] = useState<View>({ kind: "hidden" });
  const [tick, setTick] = useState(0);
  const run = useRef(0);
  useEffect(() => {
    let frame = 0;
    const bump = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; setTick((t) => t + 1); }); };
    const offManager = service.manager.subscribe(bump);
    const offBridge = service.bridge.subscribe(bump);
    return () => { offManager(); offBridge(); if (frame) cancelAnimationFrame(frame); };
  }, [service]);
  useEffect(() => {
    const id = ++run.current;
    void compute(service, doc).then((next) => { if (run.current === id) setView(next); }).catch(() => {});
  }, [service, doc, tick]);

  return <Segment view={view} service={service} />;
}

function Segment({ view, service }: { view: View; service: LanguageService }) {
  const settings = () => openSettingsTo("languageServers");
  switch (view.kind) {
    case "hidden":
      return null;
    case "untrusted":
      return view.suggest ? (
        <button
          type="button"
          className="workspace-status__lsp"
          title={`Language features for this file need ${view.name}, which runs in its folder. Glyph asks before trusting ${view.suggest}.`}
          onClick={() => { void service.trustFolder(view.suggest!); }}
        >
          <span className="workspace-status__lsp-dot" data-state="idle" aria-hidden="true" />
          Trust folder for {view.name}…
        </button>
      ) : (
        <button type="button" className="workspace-status__lsp" title="This folder is not trusted for language servers. Manage trusted folders in Settings." onClick={settings}>
          <span className="workspace-status__lsp-dot" data-state="idle" aria-hidden="true" />
          {view.name} · not trusted
        </button>
      );
    case "missing":
      return (
        <button type="button" className="workspace-status__lsp" title={`${view.commands} was not found on PATH. Glyph never installs servers; see Settings for how to install it.`} onClick={settings}>
          <span className="workspace-status__lsp-dot" data-state="idle" aria-hidden="true" />
          {view.name} not installed
        </button>
      );
    case "starting":
      return (
        <span className="workspace-status__lsp" role="status">
          <span className="workspace-status__lsp-dot" data-state="starting" aria-hidden="true" />
          {view.name} · {view.progress ?? "starting…"}
        </span>
      );
    case "stopped":
      return (
        <button type="button" className="workspace-status__lsp" title={`${view.name} is stopped. Start it again.`} onClick={() => { void service.manager.restart(view.key).then(() => service.bridge.retryAll()); }}>
          <span className="workspace-status__lsp-dot" data-state="idle" aria-hidden="true" />
          {view.name} stopped · Start
        </button>
      );
    case "failed":
    case "running":
      return (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="workspace-status__lsp"
              data-state={view.kind}
              title={view.kind === "failed" ? view.message : view.notice ? `${view.detail}\n\n${view.notice.text}` : view.detail}
              aria-label={view.kind === "failed" ? `${view.name} failed: ${view.message}` : `${view.name} language server`}
            >
              <span className="workspace-status__lsp-dot" data-state={view.kind} data-notice={view.kind === "running" ? view.notice?.level : undefined} aria-hidden="true" />
              {view.kind === "failed" ? `${view.name} failed` : view.name}
              {view.kind === "running" && view.progress ? <span className="workspace-status__lsp-progress">{view.progress}</span> : null}
              {view.kind === "running" && (view.errors || view.warnings) ? (
                <span className="workspace-status__lsp-problems">
                  {view.errors ? <span data-kind="error">{view.errors} error{view.errors === 1 ? "" : "s"}</span> : null}
                  {view.warnings ? <span data-kind="warning">{view.warnings} warning{view.warnings === 1 ? "" : "s"}</span> : null}
                </span>
              ) : null}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end" collisionPadding={8} className="husk-context-menu">
            <DropdownMenuLabel>{view.kind === "failed" ? view.message.slice(0, 160) : view.name}</DropdownMenuLabel>
            {view.kind === "running" && view.notice ? (
              <>
                <p className="workspace-status__lsp-notice" data-level={view.notice.level}>{view.notice.text}</p>
                <DropdownMenuItem className="husk-context-menu-item" onSelect={() => service.manager.dismissNotice(view.key)}>Dismiss message</DropdownMenuItem>
                <DropdownMenuSeparator />
              </>
            ) : null}
            <DropdownMenuItem className="husk-context-menu-item" onSelect={() => { void service.manager.restart(view.key).then(() => service.bridge.retryAll()); }}>
              Restart {view.name}
            </DropdownMenuItem>
            {view.kind === "running" ? (
              <DropdownMenuItem className="husk-context-menu-item" onSelect={() => { void service.manager.stop(view.key, "user"); }}>
                Stop {view.name}
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem className="husk-context-menu-item" onSelect={settings}>Language server settings…</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      );
  }
}
