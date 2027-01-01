import { useState, useEffect, useCallback, useRef } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  CloudIcon,
  RefreshIcon,
  ArrowRight01Icon,
  Settings01Icon,
  ArrowLeft01Icon,
  BotIcon,
  ComputerIcon,
  Search01Icon,
} from "@hugeicons/core-free-icons";
import { listDevices, type TailscaleDevice } from "./api";
import { TailscaleSettingsDialog } from "./TailscaleSettingsDialog";
import { cn } from "@/lib/utils";
import { toast } from "@/toast";
import { PanelHeader } from "../shell/PanelHeader";
import { LoadingRow } from "../components/Spinner";
import "./tailscale.css";

function DeviceRow({
  device,
  onSelect,
}: {
  device: TailscaleDevice;
  onSelect: (device: TailscaleDevice) => void;
}) {
  return (
    <button
      type="button"
      className="tailscale-device-row"
      onClick={() => onSelect(device)}
      aria-label={`${device.name}, ${device.online ? "online" : "offline"}. View details`}
    >
      <HugeiconsIcon icon={ComputerIcon} size={17} strokeWidth={1.5} className="shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="tailscale-device-name">{device.name}</span>
          {device.ssh_enabled && device.online && (
            <span className="tailscale-badge">
              SSH
            </span>
          )}
        </span>
        <span className="tailscale-meta tailscale-identifier">
          {device.ipv4}
          {device.tags.length > 0 && ` · ${device.tags.join(", ")}`}
        </span>
        <span className="tailscale-meta">{device.os} · {device.online ? "Online" : "Offline"}</span>
      </span>
      <HugeiconsIcon
        icon={ArrowRight01Icon}
        size={14}
        strokeWidth={1.5}
        className="shrink-0 text-muted-foreground"
      />
      <span
        className={cn(
          "size-2 shrink-0 rounded-full",
          device.online ? "bg-emerald-500" : "bg-muted-foreground/30",
        )}
      />
    </button>
  );
}

export function TailscaleView({
  inline,
  onBack,
  onConnect,
}: {
  inline?: boolean;
  /** Present when this built-in panel was opened from Tools. */
  onBack?: () => void;
  onConnect?: (device: TailscaleDevice) => void;
}) {
  const [devices, setDevices] = useState<TailscaleDevice[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const notConfigured = !!error && error.startsWith("Tailscale not configured");
  const [search, setSearch] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedDevice, setSelectedDevice] = useState<TailscaleDevice | null>(null);
  const generation = useRef(0);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const request = generation.current;
    setLoading(true);
    setError(null);
    try {
      const devs = await listDevices();
      if (request !== generation.current) return;
      setDevices(devs);
      setSelectedDevice((current) => current ? devs.find((device) => device.id === current.id) ?? null : null);
    } catch (e) {
      if (request !== generation.current) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (request === generation.current) { inFlight.current = false; setLoading(false); }
    }
  }, []);

  useEffect(() => {
    void load();
    return () => { generation.current += 1; inFlight.current = false; };
  }, [load]);

  const handleConnect = (device: TailscaleDevice) => {
    if (!device.ssh_enabled) {
      toast({ title: "SSH not enabled for this device", variant: "warning" });
      return;
    }
    try {
      if (!onConnect) throw new Error("Open Tailscale from the Tools sidebar to stage this command.");
      // Capture the terminal in the click's turn, before any asynchronous work.
      onConnect(device);
    } catch (reason) {
      toast({ title: "Could not prepare SSH command", message: String(reason), variant: "error" });
    }
  };

  const query = search.trim().toLowerCase();
  const filtered = devices.filter(
    (d) =>
      d.name.toLowerCase().includes(query) ||
      d.ipv4.includes(query) ||
      d.os.toLowerCase().includes(query) ||
      d.tags.some((t) => t.toLowerCase().includes(query)),
  );

  const onlineCount = devices.filter((d) => d.online).length;

  return (
    <div className={cn("tailscale-surface flex h-full min-h-0 flex-col", !inline && "p-3")}>
      <PanelHeader icon={CloudIcon} title="Tailscale" context={onlineCount + "/" + devices.length + " online · API"} actions={<>
        {onBack && <button type="button" onClick={onBack} aria-label="Back to tools" title="Back to tools" className="panel-header-action text-muted-foreground hover:bg-muted hover:text-foreground"><HugeiconsIcon icon={ArrowLeft01Icon} size={16} /></button>}
        <button type="button" onClick={load} disabled={loading} aria-label="Refresh Tailscale" title="Refresh" className="panel-header-action text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"><HugeiconsIcon icon={RefreshIcon} size={16} className={loading ? "animate-spin" : ""} /></button>
        <button type="button" onClick={() => setSettingsOpen(true)} aria-label="Tailscale settings" title="Settings" className="panel-header-action text-muted-foreground hover:bg-muted hover:text-foreground"><HugeiconsIcon icon={Settings01Icon} size={16} /></button>
      </>} />

      <div className="tailscale-body">
      <details className="tailscale-source">
        <summary className="cursor-pointer rounded outline-none focus-visible:ring-1 focus-visible:ring-ring">Configured Tailscale API</summary>
        <p className="mt-1">Devices come from the tailnet and API credentials in Tailscale settings, not the active terminal’s Tailscale CLI. SSH commands are staged for your review.</p>
      </details>

      {/* The backend reports a missing API key with this fixed message (tailscale.rs);
          that is a setup step, not a failure, so it is not styled as an alert. */}
      {notConfigured ? <div className="tailscale-setup" role="status">
        <p className="tailscale-setup-title">Tailscale is not set up</p>
        <p>Add an API key in Tailscale settings to list your tailnet’s devices here.</p>
        <button type="button" onClick={() => setSettingsOpen(true)} className="tailscale-text-action">Set up Tailscale</button>
      </div> : error && <div className="tailscale-error" role="alert">
        <p>{error}</p>
        <button type="button" onClick={() => setSettingsOpen(true)} className="tailscale-text-action">Configure Tailscale</button>
      </div>}

      {selectedDevice ? (
        <DeviceDetailPanel
          device={selectedDevice}
          onBack={() => setSelectedDevice(null)}
          onConnect={() => handleConnect(selectedDevice)}
        />
      ) : (
        <>
          {/* Search: the shared inline field with its glyph (glyph.css "Search"). */}
          {!notConfigured && <div className="glyph-search mb-3">
            <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.8} className="glyph-search-icon" aria-hidden="true" />
            <input
              value={search}
              aria-label="Search Tailscale devices"
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search devices…"
              className="tailscale-search glyph-search-input"
            />
          </div>}

          {/* Device list */}
          <div className="tailscale-device-list" aria-busy={loading}>
            {loading && !devices.length ? <LoadingRow label="Loading devices" /> : error && !devices.length ? null : filtered.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                {devices.length === 0 ? "No devices found" : "No matching devices"}
              </p>
            ) : (
              <div className="flex flex-col gap-1">
                {filtered.map((device) => (
                  <DeviceRow key={device.id} device={device} onSelect={setSelectedDevice} />
                ))}
              </div>
            )}
          </div>
        </>
      )}
      </div>

      {settingsOpen && (
        <TailscaleSettingsDialog onClose={() => setSettingsOpen(false)} onSaved={() => void load()} />
      )}
    </div>
  );
}

function DeviceDetailPanel({
  device,
  onBack,
  onConnect,
}: {
  device: TailscaleDevice;
  onBack: () => void;
  onConnect: () => void;
}) {
  const rows = [
    { label: "Name", value: device.name },
    { label: "IPv4", value: device.ipv4 },
    { label: "IPv6", value: device.ipv6 || "-" },
    { label: "OS", value: device.os },
    { label: "User", value: device.user || "-" },
    { label: "Last seen", value: device.last_seen || "-" },
    { label: "Tags", value: device.tags.length ? device.tags.join(", ") : "-" },
  ];

  return (
    <div className="tailscale-detail">
      <div className="flex items-center gap-2 border-b border-border/40 pb-2">
        <button
          type="button"
          onClick={onBack}
          className="panel-header-action text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title="Back"
          aria-label="Back to devices"
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} size={16} strokeWidth={1.75} />
        </button>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <HugeiconsIcon icon={ComputerIcon} size={18} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <div className="tailscale-device-name">{device.name}</div>
            <div className="flex items-center gap-1.5 tailscale-meta">
              <span className={cn(
                "size-1.5 rounded-full",
                device.online ? "bg-emerald-500" : "bg-muted-foreground/30",
              )} />
              {device.online ? "Online" : "Offline"}
              {device.ssh_enabled && (
                <span className="tailscale-badge">SSH</span>
              )}
            </div>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onConnect}
        disabled={!device.online || !device.ssh_enabled}
        className="tailscale-stage"
      >
        <HugeiconsIcon icon={BotIcon} size={13} strokeWidth={1.75} />
        Stage SSH command
      </button>

      {!device.ssh_enabled && (
        <p className="tailscale-meta">
          SSH is not enabled for this device. Enable it in the Tailscale admin console.
        </p>
      )}

      <dl className="tailscale-facts">
        {rows.map((r) => (
          <div
            key={r.label}
            className="tailscale-fact"
          >
            <dt>{r.label}</dt>
            <dd data-code={["Name", "IPv4", "IPv6", "Tags"].includes(r.label)}>{r.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
