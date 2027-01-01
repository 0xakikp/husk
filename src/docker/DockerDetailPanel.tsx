import { useCallback, useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  PauseIcon,
  PlayIcon,
  Delete02Icon,
  ArrowRight01Icon,
  File01Icon,
  AiNetworkIcon,
  Database01Icon,
  Mining01Icon,
  BotIcon,
  Cancel01Icon,
  Refresh01Icon,
  Copy01Icon,
} from "@hugeicons/core-free-icons";
import {
  runContainerAction,
  describeContainer,
  describeImage,
  getContainerStats,
  isLocalEngine,
  stagedDockerCommand,
  type ContainerAction,
  type DockerTarget,
  type DockerContainerDetail,
  type DockerImageDetail,
  type DockerContainerStats,
} from "./client";
import { stageLocalToolCommandWithNotice } from "../tools-hub/stageLocalToolCommand";
import { shq } from "../lib/shellQuote";
import { cn } from "@/lib/utils";
import { toast } from "../toast";
import { useProtectionAssignments } from "../guard/assignments";
import { resolveProtection, type ProtectionAssignment, type ProtectionLevel } from "../guard/policy";
import { ProtectionLevelBadge } from "../guard/ProtectionLevelBadge";
import "./docker.css";

/** A resource as listed, with the daemon it was listed from. The detail
 *  panel reads and acts only there. */
export type DockerResourceSelection =
  | { kind: "container"; id: string; name?: string; target: DockerTarget }
  | { kind: "image"; id: string; repo?: string; tag?: string; target: DockerTarget };

export function DockerDetailPanel({
  selection,
  onClose,
  onAction,
}: {
  selection: DockerResourceSelection;
  onClose: () => void;
  onAction?: (fn: () => Promise<unknown>, label: string) => Promise<void>;
}) {
  // Another daemon's resource is another resource, even with the same ID.
  const key = `${selection.target.context}\n${selection.target.host}\n${selection.id}`;
  if (selection.kind === "container") {
    return <ContainerDetailPanel key={key} selection={selection} onClose={onClose} onAction={onAction} />;
  }
  return <ImageDetailPanel key={key} selection={selection} onClose={onClose} />;
}

/** The Production Guard level of a Docker daemon: this computer's own engine
 *  is trusted development; an assigned context has its level; anything else,
 *  including the default context pointed elsewhere, is unknown infrastructure. */
export function dockerTargetLevel(target: DockerTarget, assignments: readonly ProtectionAssignment[]): ProtectionLevel {
  const components = isLocalEngine(target)
    ? []
    : [{ kind: "other" as const, scope: "docker-context", value: target.context === "default" ? null : target.context }];
  return resolveProtection({ location: { kind: "local", folder: null }, components }, assignments).level;
}

function DockerTargetLine({ target }: { target: DockerTarget }) {
  return (
    <span className="truncate docker-meta docker-target" title={`${target.context} · ${target.host}`}>
      Context {target.context} · {isLocalEngine(target) ? "this computer’s engine" : target.host}
    </span>
  );
}

const ACTION_VERB: Readonly<Record<ContainerAction, { ask: string; confirm: string; busy: string; done: string }>> = {
  start: { ask: "Start", confirm: "Start container", busy: "Starting…", done: "Started" },
  stop: { ask: "Stop", confirm: "Stop container", busy: "Stopping…", done: "Stopped" },
  remove: { ask: "Remove", confirm: "Remove container", busy: "Removing…", done: "Removed" },
};

const ACTION_EFFECT: Readonly<Record<ContainerAction, string>> = {
  start: "",
  stop: " Its processes get SIGTERM, then SIGKILL after Docker’s timeout.",
  remove: " The container’s writable data will be lost. Images and named volumes are kept.",
};

function ContainerDetailPanel({
  selection,
  onClose,
  onAction,
}: {
  selection: DockerResourceSelection & { kind: "container" };
  onClose: () => void;
  onAction?: (fn: () => Promise<unknown>, label: string) => Promise<void>;
}) {
  const [detail, setDetail] = useState<DockerContainerDetail | null>(null);
  const [stats, setStats] = useState<DockerContainerStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"overview" | "logs" | "network" | "volumes" | "inspect" | "stats">("overview");
  const [pending, setPending] = useState<ContainerAction | null>(null);
  const [acting, setActing] = useState(false);
  const requestId = useRef(0);
  const actionInFlight = useRef(false);
  const mounted = useRef(true);
  const { target } = selection;
  const level = dockerTargetLevel(target, useProtectionAssignments());

  const load = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const [d, s] = await Promise.all([
        describeContainer(target, selection.id),
        getContainerStats(target, selection.id).catch(() => null),
      ]);
      if (request !== requestId.current) return;
      setDetail(d);
      setStats(s);
    } catch (e) {
      if (request !== requestId.current) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [target, selection.id]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => { mounted.current = false; requestId.current += 1; };
  }, [load]);

  const sendToTerminal = (cmd: string) => {
    void stageLocalToolCommandWithNotice(stagedDockerCommand(target.context, cmd));
  };

  const name = detail?.name || selection.name || selection.id;
  const state = detail?.state || "";
  const toggle: ContainerAction = state === "running" ? "stop" : "start";

  /* Runs only after its confirmation, on the inspected container's full ID;
     runContainerAction checks the daemon and the container again first. */
  const runAction = async (action: ContainerAction) => {
    if (actionInFlight.current || loading || !detail || error) return;
    actionInFlight.current = true;
    setActing(true);
    let succeeded = false;
    const label = `${ACTION_VERB[action].done} ${name}`;
    const id = detail.id;
    const execute = async () => { await runContainerAction(target, id, action); succeeded = true; };
    try {
      if (onAction) await onAction(execute, label);
      else { await execute(); toast({ title: label, variant: "success" }); }
      if (!mounted.current) return;
      if (succeeded && action === "remove") onClose();
      else await load();
    } catch (reason) {
      toast({ title: "Docker action failed", message: reason instanceof Error ? reason.message : String(reason), variant: "error" });
      // What the panel shows may be why it was refused.
      if (mounted.current) await load();
    } finally {
      actionInFlight.current = false;
      if (mounted.current) { setActing(false); setPending(null); }
    }
  };
  const actionsDisabled = loading || acting || !detail || Boolean(error);

  return (
    <div className="docker-surface flex h-full flex-col bg-background text-foreground">
      <div className="docker-header">
        <div className="flex min-w-0 items-center gap-2">
          <HugeiconsIcon icon={Database01Icon} size={14} strokeWidth={1.75} className="text-primary" />
          <div className="flex min-w-0 flex-col">
            <span className="truncate docker-title" title={name}>{name}</span>
            <span className="truncate docker-meta" title={detail?.image}>
              {detail?.image || "…"} · {state || "…"}
            </span>
            <DockerTargetLine target={target} />
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Copy name"
            title="Copy name"
            onClick={() => void navigator.clipboard.writeText(name).catch(() => toast({ title: "Could not copy container name", variant: "error" }))}
            className="docker-icon-action"
          >
            <HugeiconsIcon icon={Copy01Icon} size={16} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            aria-label="Refresh"
            title="Refresh"
            disabled={loading || acting}
            onClick={() => void load()}
            className="docker-icon-action disabled:opacity-40"
          >
            <HugeiconsIcon icon={Refresh01Icon} size={16} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            aria-label="Close"
            title="Close"
            onClick={onClose}
            className="docker-icon-action"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="docker-actions">
        <ActionButton
          icon={toggle === "stop" ? PauseIcon : PlayIcon}
          label={ACTION_VERB[toggle].ask}
          disabled={actionsDisabled}
          onClick={() => setPending(toggle)}
        />
        <ActionButton
          icon={Delete02Icon}
          label="Remove"
          disabled={actionsDisabled}
          danger
          onClick={() => setPending("remove")}
        />
        <ActionButton
          icon={ArrowRight01Icon}
          label="Stage logs"
          onClick={() => sendToTerminal(`logs --tail 500 -f ${shq(name)}`)}
        />
        <ActionButton
          icon={File01Icon}
          label="Stage inspect"
          onClick={() => sendToTerminal(`inspect ${shq(name)}`)}
        />
        <ActionButton
          icon={BotIcon}
          label="Stage shell"
          onClick={() => sendToTerminal(`exec -it ${shq(name)} sh`)}
        />
      </div>

      {/* Every action is confirmed here with the daemon it reaches; the
          Guard's level for that daemon is shown when it is not this
          computer's trusted engine. */}
      {pending && <div className="docker-confirm" role="group" aria-label={`Confirm ${ACTION_VERB[pending].ask.toLowerCase()}`}>
        <p>
          {ACTION_VERB[pending].ask} <strong>{name}</strong> on Docker context <strong>{target.context}</strong>
          {isLocalEngine(target) ? " (this computer’s engine)" : <> at <span className="docker-identifier">{target.host}</span></>}?
          {ACTION_EFFECT[pending]}
          {level !== "trusted" && <> <ProtectionLevelBadge level={level} /></>}
        </p>
        <button type="button" className="docker-action" autoFocus disabled={acting} onClick={() => setPending(null)}>Cancel</button>
        <button type="button" className="docker-action" data-danger={pending === "start" ? undefined : "true"} disabled={actionsDisabled} onClick={() => void runAction(pending)}>{acting ? ACTION_VERB[pending].busy : ACTION_VERB[pending].confirm}</button>
      </div>}

      <div className="docker-tabs" aria-label="Container details">
        {(
          [
            { id: "overview", label: "Overview", icon: File01Icon },
            { id: "logs", label: "Logs", icon: ArrowRight01Icon },
            { id: "network", label: "Network", icon: AiNetworkIcon },
            { id: "volumes", label: "Volumes", icon: Database01Icon },
            { id: "stats", label: "Stats", icon: Mining01Icon },
            { id: "inspect", label: "Inspect", icon: BotIcon },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-pressed={tab === t.id}
          >
            <HugeiconsIcon icon={t.icon} size={12} strokeWidth={1.75} />
            {t.label}
          </button>
        ))}
      </div>

      <div className="docker-body">
        {loading && !detail ? (
          <div className="flex flex-col gap-3 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-4 animate-pulse rounded bg-muted" />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-md border border-rose-500/20 bg-rose-500/10 px-3 py-2">
            <p className="text-[12px] text-rose-400">{error}</p>
          </div>
        ) : !detail ? (
          <p className="text-center text-[12px] text-muted-foreground">No data</p>
        ) : (
          <div className="docker-stack">
            {tab === "overview" && (
              <>
                <Section title="Container Info">
                  <KVGrid
                    rows={[
                      { label: "ID", value: detail.id.slice(0, 12) },
                      { label: "Name", value: detail.name },
                      { label: "Image", value: detail.image },
                      { label: "State", value: detail.state },
                      { label: "IP", value: detail.ip },
                      { label: "Restart", value: detail.restartPolicy },
                      { label: "Command", value: detail.command },
                      { label: "Entrypoint", value: detail.entrypoint },
                    ]}
                  />
                </Section>
                <Section title="Health">
                  <div
                    className={cn(
                      "rounded-md px-2.5 py-1.5 text-[11px] font-medium",
                      detail.health === "healthy"
                        ? "bg-emerald-500/15 text-emerald-400"
                        : detail.health === "unhealthy"
                          ? "bg-rose-500/15 text-rose-400"
                          : "bg-muted/20 text-muted-foreground",
                    )}
                  >
                    {detail.health || "No healthcheck configured"}
                  </div>
                </Section>
                <Section title="Labels">
                  <Labels labels={detail.labels} />
                </Section>
              </>
            )}

            {tab === "logs" && (
              <pre className="docker-code" tabIndex={0} aria-label="Container logs">
                {detail.logs || "(no logs)"}
              </pre>
            )}

            {tab === "network" && (
              <Section title="Network">
                <KVGrid
                  rows={[
                    { label: "IP Address", value: detail.ip },
                    { label: "Networks", value: detail.networks.join(", ") || "-" },
                  ]}
                />
                <ResourceList items={detail.ports.map((p) => ({ label: p }))} empty="No ports" />
              </Section>
            )}

            {tab === "volumes" && (
              <Section title="Mounts">
                <ResourceList items={detail.mounts.map((m) => ({ label: m }))} empty="No mounts" />
              </Section>
            )}

            {tab === "stats" && (
              <Section title="Stats snapshot">
                {stats ? (
                  <KVGrid
                    rows={[
                      { label: "CPU", value: stats.cpuPercent },
                      { label: "Memory", value: stats.memUsage },
                      { label: "Memory %", value: stats.memPercent },
                      { label: "Network I/O", value: stats.netIo },
                      { label: "Block I/O", value: stats.blockIo },
                      { label: "PIDs", value: stats.pids },
                    ]}
                  />
                ) : (
                  <p className="text-[11px] text-muted-foreground">No stats available.</p>
                )}
              </Section>
            )}

            {tab === "inspect" && (
              <pre className="docker-code" tabIndex={0} aria-label="Container inspect output">
                {detail.inspect}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ImageDetailPanel({
  selection,
  onClose,
}: {
  selection: DockerResourceSelection & { kind: "image" };
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<DockerImageDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"overview" | "history" | "layers" | "inspect">("overview");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    describeImage(selection.target, selection.id)
      .then((value) => { if (!cancelled) setDetail(value); })
      .catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [selection.target, selection.id]);

  const title = detail ? `${detail.repo}:${detail.tag}` : `${selection.repo || "image"}:${selection.tag || ""}`;

  return (
    <div className="docker-surface flex h-full flex-col bg-background text-foreground">
      <div className="docker-header">
        <div className="flex min-w-0 items-center gap-2">
          <HugeiconsIcon icon={Database01Icon} size={14} strokeWidth={1.75} className="text-primary" />
          <div className="flex min-w-0 flex-col">
            <span className="truncate docker-title" title={title}>{title}</span>
            <span className="truncate docker-meta">
              {detail?.size || "…"} · {detail?.architecture || "…"}
            </span>
            <DockerTargetLine target={selection.target} />
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-label="Close"
            title="Close"
            onClick={onClose}
            className="docker-icon-action"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="docker-tabs" aria-label="Image details">
        {(
          [
            { id: "overview", label: "Overview", icon: File01Icon },
            { id: "history", label: "History", icon: ArrowRight01Icon },
            { id: "layers", label: "Layers", icon: Database01Icon },
            { id: "inspect", label: "Inspect", icon: BotIcon },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            aria-pressed={tab === t.id}
          >
            <HugeiconsIcon icon={t.icon} size={12} strokeWidth={1.75} />
            {t.label}
          </button>
        ))}
      </div>

      <div className="docker-body">
        {loading && !detail ? (
          <div className="flex flex-col gap-3 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-4 animate-pulse rounded bg-muted" />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-md border border-rose-500/20 bg-rose-500/10 px-3 py-2">
            <p className="text-[12px] text-rose-400">{error}</p>
          </div>
        ) : !detail ? (
          <p className="text-center text-[12px] text-muted-foreground">No data</p>
        ) : (
          <div className="docker-stack">
            {tab === "overview" && (
              <>
                <Section title="Image Info">
                  <KVGrid
                    rows={[
                      { label: "ID", value: detail.id.slice(0, 12) },
                      { label: "Repository", value: detail.repo },
                      { label: "Tag", value: detail.tag },
                      { label: "Size", value: detail.size },
                      { label: "Digest", value: detail.digest },
                      { label: "Architecture", value: detail.architecture },
                      { label: "OS", value: detail.os },
                      { label: "Command", value: detail.command },
                      { label: "Entrypoint", value: detail.entrypoint },
                    ]}
                  />
                </Section>
                <Section title="Labels">
                  <Labels labels={detail.labels} />
                </Section>
              </>
            )}

            {tab === "history" && (
              <Section title="Build History">
                <div className="flex flex-col gap-1">
                  {detail.history.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">No history.</p>
                  ) : (
                    detail.history.map((h, i) => (
                      <div
                        key={i}
                        className="docker-list-item"
                      >
                        <div className="docker-identifier">{h.command}</div>
                        <div className="docker-meta">
                          {h.size} · {h.created}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </Section>
            )}

            {tab === "layers" && (
              <Section title="Layers">
                <ResourceList items={detail.layers.map((l) => ({ label: l }))} empty="No layers" />
              </Section>
            )}

            {tab === "inspect" && (
              <pre className="docker-code" tabIndex={0} aria-label="Image inspect output">
                {detail.inspect}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ActionButton({
  icon,
  label,
  onClick,
  disabled = false,
  danger = false,
}: {
  icon: typeof PlayIcon;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-danger={danger}
      className="docker-action"
    >
      <HugeiconsIcon icon={icon} size={11} strokeWidth={1.75} />
      {label}
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="docker-section">
      <h3>
        {title}
      </h3>
      {children}
    </section>
  );
}

function KVGrid({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <dl className="docker-facts">
      {rows.map((r) => (
        <div key={r.label}>
          <dt>{r.label}</dt>
          <dd data-code={/^(ID|Name|Image|Repository|Tag|Digest|IP|IP Address|Networks|Command|Entrypoint)$/.test(r.label)}>{r.value || "-"}</dd>
        </div>
      ))}
    </dl>
  );
}

function Labels({ labels }: { labels: Record<string, string> }) {
  return (
    <div className="docker-labels">
      {Object.entries(labels).length === 0 ? (
        <span className="docker-meta">No labels</span>
      ) : (
        Object.entries(labels).map(([k, v]) => (
          <span
            key={k}
            className="docker-label"
          >
            {k}: {v}
          </span>
        ))
      )}
    </div>
  );
}

function ResourceList({ items, empty }: { items: { label: string }[]; empty: string }) {
  return (
    <div className="docker-list">
      {items.length === 0 ? (
        <span className="docker-meta">{empty}</span>
      ) : (
        items.map((item, i) => (
          <div
            key={i}
            className="docker-list-item docker-identifier"
          >
            {item.label}
          </div>
        ))
      )}
    </div>
  );
}
