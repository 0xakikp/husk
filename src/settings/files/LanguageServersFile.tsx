import { Fragment, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { CfgAct, CfgBool, CfgComment, CfgEnum, CfgRow, CfgSection, CfgText, ConfigEditor, SettingsFieldContext } from "../config/controls";
import { getPrefs, setPrefs, usePrefs } from "../preferences";
import {
  BUILTIN_ADAPTERS, adapterVerification, allAdapters, serverEnabled, validateLanguageServerSettings, verificationRecord,
  type CustomServer, type LanguageServerSettings, type ServerAdapter,
} from "../../lsp/registry";
import { nativeSessions, resolveCommands, revokeCommand, trustList, type ApprovedCommand, type NativeSession } from "../../lsp/native";
import type { ServerStatus } from "../../lsp/manager";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { SettingsFacts, SettingsPanel, SettingsSplit, type SettingsFact } from "../config/layout";
import "./LanguageServersFile.css";

/* Language servers (Phase 10A §17). Glyph never installs a server: this page
   shows what is installed, which folders are trusted and what is running, and
   lets people switch servers off, point at their own executable or add a
   custom server. Trust and executable approval happen in native dialogs. */

const VERIFICATION_LABEL = { verified: "Verified", experimental: "Experimental", unverified: "Not yet verified" } as const;
const VERIFICATION_HINT = {
  verified: "Diagnostics, hover, completion, navigation, references, symbols and rename all worked against the real server.",
  experimental: "Ran against the real server, but some features did not work. See Details.",
  unverified: "Set up from the server's documentation. Not yet tested against the real server.",
} as const;

/** The standalone Settings window shows state; only the main window starts,
    stops or trusts (the native side enforces the same). */
const standalone = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "settings";

type Service = typeof import("../../lsp/service");

function useService(): Service | null {
  const [service, setService] = useState<Service | null>(null);
  useEffect(() => {
    if (standalone || !("__TAURI_INTERNALS__" in window)) return;
    let alive = true;
    void import("../../lsp/service").then((module) => { if (alive) setService(module); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  return service;
}

function useStatuses(service: Service | null): ServerStatus[] {
  const subscribe = useCallback((listener: () => void) => (service ? service.languageService().manager.subscribe(listener) : () => {}), [service]);
  const snapshot = useMemo(() => {
    let cached: ServerStatus[] = [];
    let key = "";
    return () => {
      if (!service) return cached;
      const next = service.languageService().manager.statuses();
      const nextKey = JSON.stringify(next.map((s) => [s.key, s.state, s.progress, s.documents, s.version, s.restarts]));
      if (nextKey !== key) { key = nextKey; cached = next; }
      return cached;
    };
  }, [service]);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

function saveSettings(update: (current: LanguageServerSettings) => LanguageServerSettings) {
  const current = validateLanguageServerSettings(getPrefs().languageServers);
  setPrefs({ languageServers: validateLanguageServerSettings(update(current)) });
}

function copy(text: string) { void navigator.clipboard?.writeText(text).catch(() => {}); }

function uptime(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  return minutes < 1 ? "just started" : minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

function megabytes(bytes: number | null) { return bytes == null ? null : `${Math.round(bytes / (1024 * 1024))} MB`; }

const IDLE_LABEL: Record<number, string> = { 0: "Never", 5: "After 5 min", 10: "After 10 min", 30: "After 30 min", 60: "After 1 hour" };

/** The page's own state, summarised: what is running, installed, switched on
 *  and trusted. Nothing here is read separately or guessed. */
function LanguageServersGlance({ statuses, adapters, settings, found, trust }: {
  statuses: ServerStatus[]; adapters: ServerAdapter[]; settings: LanguageServerSettings;
  found: Map<string, string | null>; trust: { roots: string[]; approved: ApprovedCommand[] } | null;
}) {
  const running = statuses.filter((status) => status.state.kind === "running" || status.state.kind === "starting").length;
  const failing = statuses.filter((status) => status.state.kind === "error" || status.state.kind === "unavailable").length;
  const detected = found.size > 0;
  const installed = adapters.filter((adapter) => adapter.launch.some((candidate) => found.get(candidate.command))).length;
  const enabled = adapters.filter((adapter) => serverEnabled(adapter, settings)).length;
  const facts: SettingsFact[] = [
    {
      label: "Running",
      value: running ? `${running} server${running === 1 ? "" : "s"}` : "None",
      tone: failing ? "attention" : running ? "ok" : "off",
      detail: failing ? `${failing} need${failing === 1 ? "s" : ""} attention` : running ? undefined : "One starts when you open a file it serves.",
    },
    { label: "Installed", value: detected ? `${installed} of ${adapters.length} found` : "Checking…", detail: detected ? "On your login PATH." : undefined },
    { label: "Switched on", value: `${enabled} of ${adapters.length}` },
    { label: "Trusted folders", value: trust ? String(trust.roots.length) : "…", detail: trust && !trust.roots.length ? "Servers run only inside trusted folders." : undefined },
    { label: "Approved executables", value: trust ? String(trust.approved.length) : "…" },
    { label: "Idle stop", value: IDLE_LABEL[settings.idleMinutes] ?? `After ${settings.idleMinutes} min` },
  ];
  return (
    <SettingsPanel title="At a glance" caption={standalone ? "Open Settings in the main window to trust folders or start and stop servers." : undefined}>
      <SettingsFacts label="Language servers" facts={facts} />
    </SettingsPanel>
  );
}

export function LanguageServersFile() {
  const prefs = usePrefs();
  const settings = useMemo(() => validateLanguageServerSettings(prefs.languageServers), [prefs.languageServers]);
  const adapters = useMemo(() => allAdapters(settings), [settings]);
  const service = useService();
  const statuses = useStatuses(service);
  const [found, setFound] = useState<Map<string, string | null>>(new Map());
  const [trust, setTrustState] = useState<{ roots: string[]; approved: ApprovedCommand[] } | null>(null);
  const [sessions, setSessions] = useState<NativeSession[]>([]);
  const [error, setError] = useState<string | null>(null);

  const refreshTrust = useCallback(() => { void trustList().then(setTrustState).catch((e) => setError(String(e))); }, []);
  useEffect(() => { refreshTrust(); }, [refreshTrust]);

  // Detection: which executables are on the login PATH (never run here).
  useEffect(() => {
    const commands = [...new Set(adapters.flatMap((adapter) => adapter.launch.map((candidate) => candidate.command)))];
    let alive = true;
    void resolveCommands(commands, null).then((results) => {
      if (alive) setFound(new Map(results.map((result) => [result.command, result.path])));
    }).catch(() => {});
    return () => { alive = false; };
  }, [adapters]);

  // Memory and CPU of running servers, refreshed while the page is open.
  useEffect(() => {
    let alive = true;
    const load = () => { void nativeSessions().then((list) => { if (alive) setSessions(list); }).catch(() => {}); };
    load();
    const timer = setInterval(load, 4_000);
    return () => { alive = false; clearInterval(timer); };
  }, []);

  const toggle = (adapter: ServerAdapter, enabled: boolean) => saveSettings((current) => ({
    ...current, overrides: { ...current.overrides, [adapter.id]: { ...current.overrides[adapter.id], enabled } },
  }));

  return (
    <TooltipProvider delayDuration={300}>
    <ConfigEditor>
      <SettingsSplit asideLabel="Language servers at a glance" aside={<LanguageServersGlance statuses={statuses} adapters={adapters} settings={settings} found={found} trust={trust} />}>
      <aside className="settings-integration-notice" role="note">
        <span className="settings-integration-notice-mark" aria-hidden="true">i</span>
        <p>
          <strong>Glyph never installs language servers.</strong>{" "}
          It starts a server you installed when you open a matching local file in a folder you trusted, and asks before running any other executable. Remote files, notes and diffs never reach a local server. Without one, the editor's own highlighting, completion and symbol search stay as they are.
        </p>
      </aside>
      {standalone ? <CfgComment>Open Settings in the main window to trust folders or start and stop servers.</CfgComment> : null}
      {error ? <p className="settings-field-error" role="alert">{error}</p> : null}

      <CfgSection name="running" />
      {statuses.filter((status) => status.state.kind !== "stopped" || status.restarts > 0).length === 0 ? (
        <CfgComment>No language server is running. One starts when you open a file it serves.</CfgComment>
      ) : statuses.map((status) => <RunningRow key={status.key} status={status} sessions={sessions} service={service} />)}

      <CfgSection name="servers" />
      {adapters.map((adapter) => (
        <ServerRow
          key={adapter.id}
          adapter={adapter}
          settings={settings}
          path={adapter.launch.map((candidate) => found.get(candidate.command)).find(Boolean) ?? null}
          detected={found.size > 0}
          onToggle={(value) => toggle(adapter, value)}
        />
      ))}

      <CfgSection name="trustedFolders" />
      <CfgComment>Servers run only inside these folders. They can run code from the project (build scripts, compiler plugins, configuration), and some fetch the project's declared dependencies while indexing.</CfgComment>
      {trust?.roots.length ? trust.roots.map((root) => (
        <div className="cfg-setting lsp-settings-row" key={root}>
          <div className="cfg-setting-copy"><span className="cfg-key lsp-settings-path">{root}</span></div>
          <div className="cfg-line cfg-kv"><span className="cfg-val">
            <CfgAct danger disabled={!service} onClick={() => {
              void service?.languageService().untrustFolder(root).then(refreshTrust).catch((e) => setError(String(e)));
            }}>Stop trusting</CfgAct>
          </span></div>
        </div>
      )) : <CfgComment>No folder is trusted yet.</CfgComment>}
      <CfgRow comment="Trust another folder (Glyph asks again in a native dialog)">
        <CfgAct disabled={!service} onClick={() => {
          void open({ directory: true, multiple: false }).then((picked) => {
            if (typeof picked === "string") void service?.languageService().trustFolder(picked).then(refreshTrust);
          });
        }}>Trust a folder…</CfgAct>
      </CfgRow>

      {trust?.approved.length ? <>
        <CfgSection name="approvedExecutables" />
        <CfgComment>Executables you allowed in a native dialog, with the exact arguments. Changing either asks again.</CfgComment>
        {trust.approved.map((entry) => (
          <div className="cfg-setting lsp-settings-row" key={`${entry.serverId}\0${entry.path}\0${entry.args.join("\0")}`}>
            <div className="cfg-setting-copy">
              <span className="cfg-key">{adapters.find((a) => a.id === entry.serverId)?.name ?? entry.serverId}</span>
              <span className="cfg-help lsp-settings-path">{[entry.path, ...entry.args].join(" ")}</span>
            </div>
            <div className="cfg-line cfg-kv"><span className="cfg-val">
              <CfgAct danger disabled={!service} onClick={() => { void revokeCommand(entry).then(refreshTrust).catch((e) => setError(String(e))); }}>Revoke</CfgAct>
            </span></div>
          </div>
        ))}
      </> : null}

      <CfgSection name="behavior" />
      <CfgRow name="idleStop" comment="Stop a server this long after its last open file closes. It starts again when you open one.">
        <CfgEnum<number>
          value={settings.idleMinutes}
          onChange={(idleMinutes) => saveSettings((current) => ({ ...current, idleMinutes }))}
          options={[{ value: 0, label: "Never" }, { value: 5, label: "5 min" }, { value: 10, label: "10 min" }, { value: 30, label: "30 min" }, { value: 60, label: "1 hour" }]}
          variant="select"
        />
      </CfgRow>

      <CfgSection name="customServers" />
      <CfgComment>Any server that speaks the Language Server Protocol over stdio. It is unverified, and Glyph asks before running it the first time.</CfgComment>
      {settings.custom.map((server) => (
        <div className="cfg-setting lsp-settings-row" key={server.id}>
          <div className="cfg-setting-copy">
            <span className="cfg-key">{server.name}</span>
            <span className="cfg-help lsp-settings-path">.{server.extensions.join(", .")} · {[server.command, ...server.args].join(" ")}</span>
          </div>
          <div className="cfg-line cfg-kv"><span className="cfg-val">
            <CfgAct danger onClick={() => saveSettings((current) => ({ ...current, custom: current.custom.filter((c) => c.id !== server.id) }))}>Remove</CfgAct>
          </span></div>
        </div>
      ))}
      <CustomServerForm existing={settings.custom} />
      </SettingsSplit>
    </ConfigEditor>
    </TooltipProvider>
  );
}

function RunningRow({ status, sessions, service }: { status: ServerStatus; sessions: NativeSession[]; service: Service | null }) {
  const session = sessions.find((s) => s.root === status.root && s.serverId === status.adapter.id);
  const state = status.state;
  const label = state.kind === "running" ? (status.progress ?? "Running")
    : state.kind === "error" || state.kind === "unavailable" ? state.message
    : state.kind === "starting" ? "Starting…" : state.kind === "stopping" ? "Stopping…" : "Stopped";
  const facts = [
    status.version,
    status.documents ? `${status.documents} open file${status.documents === 1 ? "" : "s"}` : null,
    session ? uptime(session.uptimeMs) : null,
    megabytes(session?.memoryBytes ?? null),
    session?.cpuPercent != null ? `${Math.round(session.cpuPercent)}% CPU` : null,
    status.restarts ? `${status.restarts} restart${status.restarts === 1 ? "" : "s"}` : null,
  ].filter(Boolean);
  const manager = service?.languageService().manager;
  return (
    <div className="cfg-setting lsp-settings-row" data-state={state.kind}>
      <div className="cfg-setting-copy">
        <span className="cfg-key-line"><span className="cfg-key">{status.adapter.name}</span><span className="lsp-settings-state" data-state={state.kind}>{label}</span></span>
        <span className="cfg-help lsp-settings-path">{status.root}</span>
        {/* Facts break after a separator, never inside one ("0% CPU"). */}
        {facts.length ? <span className="cfg-help lsp-settings-facts">{facts.map((fact, index) => <Fragment key={index}>{index ? "\u00a0· " : ""}<span className="lsp-settings-fact">{fact}</span></Fragment>)}</span> : null}
        {status.notice ? <span className="cfg-help lsp-settings-notice" data-level={status.notice.level}>{status.notice.text}</span> : null}
        {session?.stderr.length ? (
          <details className="lsp-settings-details">
            <summary>Server output</summary>
            <pre>{session.stderr.slice(-40).join("\n")}</pre>
          </details>
        ) : null}
      </div>
      <div className="cfg-line cfg-kv lsp-settings-actions"><span className="cfg-val">
        <CfgAct disabled={!manager} onClick={() => { void manager?.restart(status.key).then(() => service?.languageService().bridge.retryAll()); }}>Restart</CfgAct>
        {state.kind === "running" || state.kind === "starting" ? <CfgAct disabled={!manager} onClick={() => { void manager?.stop(status.key, "user"); }}>Stop</CfgAct> : null}
      </span></div>
    </div>
  );
}

function ServerRow({ adapter, settings, path, detected, onToggle }: {
  adapter: ServerAdapter; settings: LanguageServerSettings; path: string | null; detected: boolean; onToggle: (value: boolean) => void;
}) {
  const enabled = serverEnabled(adapter, settings);
  const verification = adapterVerification(adapter);
  const record = verificationRecord(adapter);
  const override = settings.overrides[adapter.id];
  const builtin = BUILTIN_ADAPTERS.find((a) => a.id === adapter.id);
  const [command, setCommand] = useState(override?.command ?? "");
  const [args, setArgs] = useState(override?.args?.join(" ") ?? "");
  useEffect(() => { setCommand(override?.command ?? ""); setArgs(override?.args?.join(" ") ?? ""); }, [override?.command, override?.args]);
  const extensions = [...adapter.extensions.map((e) => `.${e}`), ...(adapter.fileNames ?? [])].join(" ");
  const saveOverride = () => saveSettings((current) => {
    const next = { ...current.overrides[adapter.id] };
    if (command.trim()) next.command = command.trim(); else delete next.command;
    const parts = args.trim() ? args.trim().split(/\s+/) : [];
    if (command.trim() || parts.length) next.args = parts; else delete next.args;
    const overrides = { ...current.overrides, [adapter.id]: next };
    if (!Object.keys(next).length) delete overrides[adapter.id];
    return { ...current, overrides };
  });
  return (
    <div className="cfg-setting lsp-settings-row" data-setting-key={`lsp.${adapter.id}`}>
      <div className="cfg-setting-copy">
        <span className="cfg-key-line">
          <span className="cfg-key" id={`lsp-${adapter.id}-label`}>{adapter.name}</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="lsp-settings-badge" data-level={verification}>{VERIFICATION_LABEL[verification]}<span className="sr-only">. {VERIFICATION_HINT[verification]}</span></span>
            </TooltipTrigger>
            <TooltipContent side="top" sideOffset={6} className="max-w-[280px]">{VERIFICATION_HINT[verification]}</TooltipContent>
          </Tooltip>
        </span>
        <span className="cfg-help">{extensions}{adapter.note ? ` · ${adapter.note}` : ""}</span>
        <span className="cfg-help lsp-settings-path">
          {!detected ? "Checking…" : path ? `Found ${path}` : `Not installed: ${adapter.launch.map((c) => c.command).join(" or ")}`}
        </span>
        <details className="lsp-settings-details">
          <summary>Details</summary>
          <div className="lsp-settings-grid">
            <span>Install</span>
            <span><code>{adapter.install}</code> <button type="button" className="lsp-settings-link" onClick={() => copy(adapter.install)}>Copy</button></span>
            <span>Starts</span>
            <span><code>{adapter.launch.map((c) => [c.command, ...c.args].join(" ")).join("  or  ")}</code></span>
            {adapter.homepage ? <><span>Project</span><span><button type="button" className="lsp-settings-link" onClick={() => void openUrl(adapter.homepage)}>{adapter.homepage.replace(/^https?:\/\//, "")}</button></span></> : null}
            {adapter.license ? <><span>License</span><span>{adapter.license}</span></> : null}
            <span>Tested</span>
            <span>{record ? `${record.server}, ${record.date}${record.gaps ? `. ${record.gaps}` : ""}` : "Not yet tested against the real server."}</span>
            {builtin ? <>
              <span>Executable</span>
              <span className="lsp-settings-override">
                <CfgText value={command} onChange={setCommand} placeholder={builtin.launch[0].command} widthCh={30} />
                <CfgText value={args} onChange={setArgs} placeholder={builtin.launch[0].args.join(" ") || "arguments"} widthCh={16} />
                <CfgAct onClick={saveOverride}>Save</CfgAct>
              </span>
              <span />
              <span className="cfg-help">An absolute path or another name. Glyph asks in a native dialog before running anything that is not this server's own executable.</span>
            </> : null}
          </div>
        </details>
      </div>
      <div className="cfg-line cfg-kv"><span className="cfg-val">
        <SettingsFieldContext.Provider value={{ label: adapter.name, labelId: `lsp-${adapter.id}-label` }}>
          <CfgBool value={enabled} onChange={onToggle} />
        </SettingsFieldContext.Provider>
      </span></div>
    </div>
  );
}

function CustomServerForm({ existing }: { existing: CustomServer[] }) {
  const [name, setName] = useState("");
  const [extensions, setExtensions] = useState("");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const add = () => {
    const id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
    const server: CustomServer = {
      id, name: name.trim(),
      extensions: extensions.split(/[\s,]+/).map((e) => e.replace(/^\./, "").toLowerCase()).filter(Boolean),
      command: command.trim(),
      args: args.trim() ? args.trim().split(/\s+/) : [],
    };
    const next = validateLanguageServerSettings({ ...getPrefs().languageServers, custom: [...existing, server] });
    if (!next.custom.some((c) => c.id === id)) {
      setProblem("Give it a unique name, at least one extension (letters and digits) and a command.");
      return;
    }
    setProblem(null);
    setPrefs({ languageServers: next });
    setName(""); setExtensions(""); setCommand(""); setArgs("");
  };
  return (
    <CfgRow comment="Add a custom server" error={problem ?? undefined}>
      <span className="lsp-settings-override">
        <CfgText value={name} onChange={setName} placeholder="Name" widthCh={14} />
        <CfgText value={extensions} onChange={setExtensions} placeholder="Extensions (nim, nims)" widthCh={18} />
        <CfgText value={command} onChange={setCommand} placeholder="Command" widthCh={16} />
        <CfgText value={args} onChange={setArgs} placeholder="Arguments" widthCh={12} />
        <CfgAct onClick={add}>Add</CfgAct>
      </span>
    </CfgRow>
  );
}
