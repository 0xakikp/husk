import { useCallback, useEffect, useRef, useState } from "react";
import {
  checkDocker,
  isLocalEngine,
  listContainers,
  listImages,
  resolveDockerTarget,
  sameDockerTarget,
  type DockerContainer,
  type DockerImage,
  type DockerTarget,
} from "./client";
import { toast } from "../toast";
import { Modal } from "../components/Modal";
import { HugeiconsIcon } from "@hugeicons/react";
import { LoadingRow } from "@/components/Spinner";
import { ArrowLeft01Icon, ContainerIcon, Refresh01Icon } from "@hugeicons/core-free-icons";
import { DockerDetailPanel, type DockerResourceSelection } from "./DockerDetailPanel";
import "./docker.css";

export type { DockerResourceSelection };

/* This computer's engine is cheap to ask. Any other endpoint may be another
   machine, where each docker command over ssh:// opens a new connection, so
   it is asked a quarter as often. Refresh always asks at once. */
const LOCAL_POLL_MS = 5_000;
const REMOTE_POLL_MS = 20_000;

/** A row as listed; the view adds the daemon it was listed from. */
type ListedResource =
  | { kind: "container"; id: string; name?: string }
  | { kind: "image"; id: string; repo?: string; tag?: string };

export function DockerView({
  onClose,
  onBack,
  inline,
  onInspectResource,
  /* Defaults true so the dialog/standalone use keeps polling as before; only the
     sidebar passes it. */
  active = true,
}: {
  onClose?: () => void;
  /** Present when this built-in panel was opened from Tools. */
  onBack?: () => void;
  inline?: boolean;
  onInspectResource?: (sel: DockerResourceSelection) => void;
  /** False while another sidebar view is showing. The panel stays mounted so its
   *  state survives, but polling `docker ps` in the background would not. */
  active?: boolean;
}) {
  const [available, setAvailable] = useState<boolean | null>(null);
  const [containers, setContainers] = useState<DockerContainer[]>([]);
  const [images, setImages] = useState<DockerImage[]>([]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<"containers" | "images">("containers");
  const [selectedResource, setSelectedResource] = useState<DockerResourceSelection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stale, setStale] = useState(true);
  const [visible, setVisible] = useState(() => document.visibilityState !== "hidden");
  /* The daemon the lists below came from. Rows carry it into the detail
     panel, which reads and acts only there. */
  const [target, setTarget] = useState<DockerTarget | null>(null);
  const targetRef = useRef<DockerTarget | null>(null);
  const lastRefresh = useRef(0);
  const inFlight = useRef(false);
  const generation = useRef(0);
  const canRefresh = useRef(active && visible); canRefresh.current = active && visible;
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  const refresh = useCallback(async () => {
    if (inFlight.current || !canRefresh.current) return;
    inFlight.current = true;
    lastRefresh.current = Date.now();
    const request = generation.current;
    setLoading(true);
    setError(null);
    try {
      const ok = await checkDocker();
      if (request !== generation.current || !canRefresh.current) return;
      if (ok) {
        const next = await resolveDockerTarget();
        if (request !== generation.current || !canRefresh.current) return;
        // Both lists come from this one daemon, whatever the current context
        // becomes while they load.
        // Hold the single-flight gate until both requests settle, even if one
        // fails early while the other native command is still running.
        const [nextContainers, nextImages] = await Promise.allSettled([listContainers(next), listImages(next)]);
        if (request !== generation.current || !canRefresh.current) return;
        if (!sameDockerTarget(targetRef.current, next)) {
          // Rows and a detail opened from another daemon's list no longer
          // belong here.
          setSelectedResource(null);
          setContainers([]); setImages([]);
          targetRef.current = next;
          setTarget(next);
        }
        if (nextContainers.status === "rejected") throw nextContainers.reason;
        if (nextImages.status === "rejected") throw nextImages.reason;
        setContainers(nextContainers.value);
        setImages(nextImages.value);
      } else {
        setContainers([]); setImages([]);
        targetRef.current = null; setTarget(null);
      }
      setAvailable(ok);
      setStale(false);
    } catch (reason) {
      if (request === generation.current && canRefresh.current) { setError(String(reason)); setStale(true); }
    } finally {
      inFlight.current = false;
      if (request === generation.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    /* Gated on visibility. This view is now kept mounted when you switch sidebar
       views, so an ungated interval would run `docker ps` every 5s forever while
       you were reading Notes. Becoming visible refreshes once, so what you see on
       return is current rather than however stale it was when you left. */
    generation.current += 1;
    setLoading(false);
    setStale(true);
    if (!active || !visible) return;
    void refresh();
    const timer = setInterval(() => {
      const remote = targetRef.current !== null && !isLocalEngine(targetRef.current);
      if (remote && Date.now() - lastRefresh.current < REMOTE_POLL_MS) return;
      void refresh();
    }, LOCAL_POLL_MS);
    return () => { clearInterval(timer); generation.current += 1; };
  }, [refresh, active, visible]);

  const runningCount = containers.filter((c) => c.state === "running").length;

  const headerActions = (
    <button
      type="button"
      aria-label="Refresh"
      title="Refresh"
      disabled={loading}
      onClick={() => void refresh()}
      className="panel-header-action text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      <HugeiconsIcon icon={Refresh01Icon} size={16} strokeWidth={1.5} />
    </button>
  );

  const leadingAction = onBack ? (
    <button
      type="button"
      aria-label="Back to tools"
      title="Back to tools"
      onClick={onBack}
      className="panel-header-action text-muted-foreground transition-colors hover:text-foreground"
    >
      <HugeiconsIcon icon={ArrowLeft01Icon} size={16} strokeWidth={2} />
    </button>
  ) : undefined;

  const handleSelect = (row: ListedResource) => {
    if (loading || stale || error || !active || !visible || !target) return;
    const selection: DockerResourceSelection = { ...row, target };
    if (onInspectResource) {
      onInspectResource(selection);
      return;
    }
    // Fallback for dialog mode: show inline detail panel.
    setSelectedResource(selection);
  };

  const handleBack = () => setSelectedResource(null);

  const handleAction = async (fn: () => Promise<unknown>, label: string) => {
    try {
      await fn();
      toast({ title: label, variant: "success" });
      await refresh();
    } catch (e) {
      toast({
        title: "Docker error",
        message: e instanceof Error ? e.message : String(e),
        variant: "error",
      });
    }
  };

  return (
    <Modal title="Docker" icon={ContainerIcon} context={target ? `Context ${target.context}` : "This computer’s Docker CLI"} onClose={onClose} inline={inline} headerActions={<>{leadingAction}{headerActions}</>}>
      <div className="docker-surface docker-browser">
      <details className="docker-source text-muted-foreground">
        <summary className="cursor-pointer rounded outline-none focus-visible:ring-1 focus-visible:ring-ring">{target ? `Docker context ${target.context}` : "Docker context"}</summary>
        {target ? (
          <p className="mt-1">
            Endpoint <span className="docker-identifier">{target.host}</span>{isLocalEngine(target) ? ", this computer’s engine" : ""}. Read with this computer’s Docker CLI, not the active SSH terminal. Actions name this context and check its endpoint and the container again before they run.
          </p>
        ) : (
          <p className="mt-1">Read with this computer’s Docker CLI, not the active SSH terminal. The daemon it uses may be remote.</p>
        )}
      </details>
      {error && (() => {
        const hadData = containers.length > 0 || images.length > 0;
        return (
          <div role="alert" className="docker-notice">
            <p className="docker-notice-title">{hadData ? "Could not refresh Docker" : "Docker is not responding"}</p>
            <p>{hadData ? "The list below may be out of date. Refresh before opening a resource." : "Start Docker or check its configured connection, then refresh."}</p>
            <details><summary>Details</summary><pre>{error}</pre></details>
          </div>
        );
      })()}
      {stale && !error && !loading && (containers.length > 0 || images.length > 0) && <p role="status" className="docker-meta">Waiting for a fresh Docker snapshot. Resource actions are paused.</p>}
      {available === false ? (
        <div className="flex flex-col items-center gap-3 py-10 text-center">
          <div className="flex size-10 items-center justify-center rounded-lg bg-muted">
            <HugeiconsIcon icon={ContainerIcon} size={20} className="text-muted-foreground" />
          </div>
          <p className="docker-title">Docker not found</p>
          <p className="max-w-[240px] docker-meta">
            Start Docker Desktop and refresh, or install Docker.
          </p>
        </div>
      ) : selectedResource ? (
        <DockerDetailPanel
          selection={selectedResource}
          onClose={handleBack}
          onAction={handleAction}
        />
      ) : error && containers.length === 0 && images.length === 0 ? null : (
        <div className="flex flex-col gap-3">
          <div className="docker-tabs" aria-label="Docker resources">
            {(["containers", "images"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                aria-pressed={tab === t}
                className="capitalize"
              >
                {t}
                {t === "containers" && (
                  <span className="ml-1 docker-meta">
                    {runningCount}/{containers.length}
                  </span>
                )}
              </button>
            ))}
          </div>

          {tab === "containers" ? (
            <div className="flex flex-col gap-1">
              {loading && containers.length === 0 ? (
                <LoadingRow label="Loading containers" />
              ) : containers.length === 0 ? (
                <p className="py-4 text-center docker-meta">No containers.</p>
              ) : (
                containers.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    disabled={loading || stale || Boolean(error)}
                    onClick={() =>
                      handleSelect({ kind: "container", id: c.id, name: c.name })
                    }
                    className="docker-resource-row"
                  >
                    <div className="flex items-start gap-2">
                      <span
                        className={`mt-1 size-1.5 shrink-0 rounded-full ${
                          c.state === "running" ? "bg-emerald-500" : "bg-muted-foreground/40"
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="docker-resource-name">
                          {c.name}
                        </div>
                        <div className="mt-0.5 docker-meta docker-identifier">{c.image}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1 docker-meta">
                          <span>{c.status}</span>
                          {c.ports && <span>· {c.ports}</span>}
                        </div>
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {loading && images.length === 0 ? (
                <LoadingRow label="Loading images" />
              ) : images.length === 0 ? (
                <p className="py-4 text-center docker-meta">No images.</p>
              ) : (
                images.map((im) => (
                  <button
                    key={`${im.id}-${im.tag}`}
                    type="button"
                    disabled={loading || stale || Boolean(error)}
                    onClick={() =>
                      handleSelect({
                        kind: "image",
                        id: im.id,
                        repo: im.repo,
                        tag: im.tag,
                      })
                    }
                    className="docker-resource-row"
                  >
                    <span className="docker-resource-name docker-identifier">
                      {im.repo}:{im.tag}
                    </span>
                    <span className="docker-meta">
                      {im.size} · {im.created}
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}
      </div>
    </Modal>
  );
}
