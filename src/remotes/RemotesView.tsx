import { useEffect, useId, useState, type KeyboardEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { runInActiveTerminal, readActiveTerminalCommand, getActiveRemoteTerminal, useActiveRemoteTerminal } from "../ai/terminalContext";
import { toast } from "../toast";
import { shq } from "../lib/shellQuote";
import { Modal } from "../components/Modal";
import { Button } from "../components/ui/button";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  DatabaseIcon,
  Refresh01Icon,
  Search01Icon,
  PlayIcon,
  FolderCloudIcon,
  Add01Icon,
  PencilEdit02Icon,
  ClockIcon,
  Tag01Icon,
  FileImportIcon,
  ArrowDown01Icon,
  Copy01Icon,
  Delete02Icon,
  RepeatIcon,
  AlertCircleIcon,
  ServerStack02Icon,
  ComputerTerminal01Icon,
  MoreHorizontalIcon,
} from "@hugeicons/core-free-icons";
import { decodeSftpTarget, encodeSftpTarget, parseSshFileTarget, sftpTargetFromConnection, sftpTargetLabel, type SftpTarget } from "./sftpTarget";
import { useConnectedHosts } from "../remote/connectionStore";
import {
  useConnections,
  getRecentConnections,
  recordConnection,
  addConnection,
  deleteConnection,
  removeRecentConnection,
  connectionInheritsSshConfig,
  type SshConnection,
} from "../remote/connectionManager";
import { ConnectionDialog } from "./ConnectionDialog";
import { PortForwardDialog } from "./PortForwardDialog";
import { sshCommandForConnection, sshConnectionAddress } from "./sshCommand";
import { useSftpTargetPreview } from "./useSftpTargetPreview";
import "./RemotesView.css";
import {
  HuskContextMenu,
  HuskContextMenuContent,
  HuskContextMenuItem,
  HuskContextMenuSeparator,
  HuskContextMenuTrigger,
} from "../components/HuskContextMenu";
import { commandCenterShortcut, useOpenCommandCenter } from "../shell/menuShortcuts";

type RowGlyph = Parameters<typeof HugeiconsIcon>[0]["icon"];

/** A row's 16px glyph in the Connections hue (RemotesView.css). A connection's
 *  own colour replaces the hue (it used to be an edge stripe); the dot is drawn
 *  only for an SFTP session that the SFTP view itself reports open
 *  (connectionStore), never from a saved profile. */
function RowIcon({ icon, color, open = false }: { icon: RowGlyph; color?: string; open?: boolean }) {
  return <span className="remote-row-icon" style={color ? { color } : undefined} aria-hidden="true">
    <HugeiconsIcon icon={icon} size={16} strokeWidth={1.6} />
    {open ? <span className="remote-row-open" /> : null}
  </span>;
}

/** Opens a row's own context menu below an element, as the tab bar does from
 *  the keyboard, so the overflow button and Shift+F10 reach the same menu as a
 *  right-click and no action lives anywhere else. */
function openMenuBelow(element: HTMLElement) {
  const bounds = element.getBoundingClientRect();
  element.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: bounds.left, clientY: bounds.bottom + 2 }));
}

function openMenuFromKeyboard(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
  event.preventDefault();
  openMenuBelow(event.currentTarget);
}

function MoreButton({ label, className }: { label: string; className: string }) {
  return <button type="button" title="More actions" aria-label={`More actions for ${label}`} aria-haspopup="menu"
    onClick={(event) => openMenuBelow(event.currentTarget)} className={className}>
    <HugeiconsIcon icon={MoreHorizontalIcon} size={16} strokeWidth={1.7} />
  </button>;
}

function ConnectionSummary({ connection, descriptionId, open = false }: { connection: SshConnection; descriptionId: string; open?: boolean }) {
  const inherited = connectionInheritsSshConfig(connection);
  const { preview, error } = useSftpTargetPreview(inherited ? { host: connection.host } : null);
  const address = inherited
    ? preview ? `${preview.username}@${preview.hostname}:${preview.port}` : connection.host
    : `${connection.user ? `${connection.user}@` : ""}${connection.host}:${connection.port}`;
  const details = [address, inherited ? `SSH config · Alias: ${connection.host}` : "",
    !inherited && connection.jumpHost ? `Via ${connection.jumpHost}` : "", error ? `Preview unavailable: ${error}` : "",
    open ? "SFTP session open" : ""].filter(Boolean).join("\n");
  return <span className="remote-connection-summary">
    <span className="remote-connection-heading">
      <span className="remote-connection-name" title={connection.name}>{connection.name}</span>
      {inherited && <span className="remote-connection-source" title={error ? `Preview unavailable: ${error}` : "Settings inherited from SSH config"}>
        SSH config
        {error && <HugeiconsIcon icon={AlertCircleIcon} size={11} role="img" aria-label="Preview unavailable" />}
      </span>}
    </span>
    <span className="remote-connection-address" title={details}>{address}</span>
    <span id={descriptionId} className="sr-only">{details}</span>
  </span>;
}

async function readSshHosts(): Promise<string[]> {
  try {
    const home = await invoke<string>("home_dir");
    const content = await invoke<string>("read_file", {
      path: `${home}/.ssh/config`,
    }).catch(() => "");
    const hosts: string[] = [];
    for (const line of content.split("\n")) {
      const m = line.match(/^\s*Host\s+(.+)$/i);
      if (m) {
        for (const h of m[1].split(/\s+/)) {
          if (h && !h.includes("*")) hosts.push(h);
        }
      }
    }
    return [...new Set(hosts)];
  } catch {
    return [];
  }
}

export function RemotesView({
  onClose,
  inline,
  onSftp,
}: {
  onClose?: () => void;
  inline?: boolean;
  onSftp?: (host: string) => void;
}) {
  const descriptionPrefix = useId();
  const [sshConfigHosts, setSshConfigHosts] = useState<string[] | "loading">("loading");
  const connected = useConnectedHosts();
  const connectedSet = new Set(connected);
  const activeRemote = useActiveRemoteTerminal();
  const savedConnections = useConnections();
  const [showConnDialog, setShowConnDialog] = useState(false);
  const openCommandCenter = useOpenCommandCenter();
  /* Last in each menu here, after the row's or the view's own actions. */
  const commandCenterEntry = openCommandCenter ? <>
    <HuskContextMenuSeparator />
    <HuskContextMenuItem icon={Search01Icon} shortcut={commandCenterShortcut()} onSelect={() => openCommandCenter()}>Command Center…</HuskContextMenuItem>
  </> : null;
  const [editingConn, setEditingConn] = useState<string | undefined>();
  const [showPfDialog, setShowPfDialog] = useState<string | undefined>();
  const [importingHost, setImportingHost] = useState<string | undefined>();
  const [showSshConfig, setShowSshConfig] = useState(false);
  const [previewVersion, setPreviewVersion] = useState(0);

  const load = () => {
    setPreviewVersion((version) => version + 1);
    void readSshHosts().then(setSshConfigHosts);
  };

  useEffect(() => {
    void readSshHosts().then(setSshConfigHosts);
  }, []);

  const importHost = (host: string) => {
    if (savedConnections.some((c) => c.host === host)) {
      toast({ title: `${host} already saved`, variant: "info" });
      return;
    }
    setImportingHost(host);
  };

  const confirmImport = (host: string) => {
    addConnection({
      name: host,
      host,
      port: 22,
      user: "",
      authType: "agent",
      inheritSshConfig: true,
      tags: ["ssh-config"],
    });
    toast({ title: `Imported ${host}`, variant: "success" });
    setImportingHost(undefined);
    // Refresh SSH config list so imported host disappears
    load();
  };

  const connect = (h: string) => {
    if (runInActiveTerminal(`ssh ${shq(h)}`)) {
      toast({ title: `ssh ${h}`, variant: "info" });
      onClose?.();
    } else {
      toast({ title: "No active terminal", variant: "error" });
    }
  };

  const connectSaved = (conn: SshConnection) => {
    if (runInActiveTerminal(sshCommandForConnection(conn))) {
      recordConnection(conn.id);
      toast({ title: `ssh ${conn.name}`, variant: "info" });
      onClose?.();
    } else {
      toast({ title: "No active terminal", variant: "error" });
    }
  };

  const openSftp = (host: string | SftpTarget) => {
    if (!onSftp) return;
    // SFTP must not silently retarget the separate Files/SSH backend.
    onSftp(typeof host === "string" ? host : encodeSftpTarget(host));
  };

  const openSavedSftp = (connection: SshConnection) => {
    try { openSftp(sftpTargetFromConnection(connection)); }
    catch (error) { toast({ title: "Check this SSH connection", message: String(error), variant: "error" }); }
  };

  const browseActiveSsh = () => {
    const target = getActiveRemoteTerminal().isRemote ? parseSshFileTarget(readActiveTerminalCommand()) : null;
    if (!target) {
      toast({ title: "SSH connection could not be identified safely", message: "Use a saved connection. Custom SSH options, wrappers, nested sessions and non-SSH shells are not inferred.", variant: "info" });
      return;
    }
    openSftp(target);
  };

  const editConnection = (id: string) => {
    setEditingConn(id);
    setShowConnDialog(true);
  };

  const duplicateSavedConnection = (connection: SshConnection) => {
    const base = `${connection.name} copy`;
    const names = new Set(savedConnections.map((item) => item.name.toLocaleLowerCase()));
    let name = base;
    let copyNumber = 2;
    while (names.has(name.toLocaleLowerCase())) name = `${base} ${copyNumber++}`;
    addConnection({
      name,
      host: connection.host,
      port: connection.port,
      user: connection.user,
      authType: connection.authType,
      inheritSshConfig: connection.inheritSshConfig,
      privateKeyPath: connection.privateKeyPath,
      jumpHost: connection.jumpHost,
      tags: [...connection.tags],
      color: connection.color,
    });
    toast({ title: `Duplicated ${connection.name}`, message: `Saved as ${name}.`, variant: "success" });
  };

  const copyConnectionText = async (text: string, label: string) => {
    try {
      await writeText(text);
      toast({ title: `${label} copied`, variant: "success" });
    } catch (error) {
      toast({ title: `Could not copy ${label.toLocaleLowerCase()}`, message: String(error), variant: "error" });
    }
  };

  const removeSavedConnection = (connection: SshConnection) => {
    if (!confirm(`Delete saved connection “${connection.name}”?`)) return;
    deleteConnection(connection.id);
    toast({ title: `Deleted ${connection.name}`, variant: "success" });
  };

  const forgetRecentConnection = (connection: SshConnection) => {
    if (!removeRecentConnection(connection.id)) return;
    toast({ title: `Removed ${connection.name} from Recent`, variant: "success" });
  };

  const headerActions = (
    <div className="flex gap-1">
      <button
        type="button"
        aria-label="New connection"
        title="New connection"
        onClick={() => {
          setEditingConn(undefined);
          setShowConnDialog(true);
        }}
        className="panel-header-action text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <HugeiconsIcon icon={Add01Icon} size={16} strokeWidth={1.5} />
      </button>
      <button
        type="button"
        aria-label="Refresh SSH config"
        title="Refresh SSH config"
        onClick={load}
        className="panel-header-action text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <HugeiconsIcon icon={Refresh01Icon} size={16} strokeWidth={1.5} />
      </button>
    </div>
  );

  const recentConns = getRecentConnections(3);

  // SSH Config hosts that are NOT already saved
  const savedHosts = new Set(savedConnections.map((c) => c.host));
  const sshConfigOnly = sshConfigHosts === "loading" ? [] : sshConfigHosts.filter((h) => !savedHosts.has(h));

  // Verified state only: an SFTP view reports its session open under the same
  // reference it was opened with (an alias, or a saved connection's encoded
  // target). A saved profile alone never marks a row.
  const savedReference = (connection: SshConnection) => {
    try { return encodeSftpTarget(sftpTargetFromConnection(connection)); } catch { return null; }
  };
  const savedReferences = new Map(savedConnections.map((connection) => [connection.id, savedReference(connection)]));
  const isSavedOpen = (connection: SshConnection) => {
    const reference = savedReferences.has(connection.id) ? savedReferences.get(connection.id) : savedReference(connection);
    return typeof reference === "string" && connectedSet.has(reference);
  };
  const rowReferences = new Set<string>([...savedReferences.values()].filter((reference): reference is string => reference !== null));
  for (const host of sshConfigOnly) rowReferences.add(host);
  const otherOpenSessions = connected.filter((reference) => !rowReferences.has(reference)).map((reference) => {
    try { return { reference, label: sftpTargetLabel(decodeSftpTarget(reference)) }; } catch { return { reference, label: reference }; }
  });
  const activeTarget = activeRemote.isRemote ? activeRemote.host ?? "" : "";
  const sshConfigListId = `${descriptionPrefix}-ssh-config`;
  const rowActions = (...shown: boolean[]) => shown.filter(Boolean).length;

  return (
    <>
      <Modal title="Remotes" icon={DatabaseIcon} hue="connect" context={`${savedConnections.length} saved`} onClose={onClose} inline={inline} headerActions={headerActions}>
        <HuskContextMenu>
          <HuskContextMenuTrigger asChild>
            <div className="remote-view min-h-full min-w-0">
        {/* Inside the min-h-full area: as a sibling it made the panel overflow by its own height. */}
        {/* Active: the active terminal's ssh, described as the command it is
            (detected from what was typed, not a verified connection), and any
            SFTP session the SFTP view reports open without a row below. */}
        {onSftp && (
          <section className="remote-connection-section" aria-label="Active">
            <div className="remote-section-heading">Active</div>
            <div className="remote-connection-list">
              <button
                type="button"
                onClick={browseActiveSsh}
                className="remote-connection-row remote-connection-trigger"
                data-section="active"
                aria-label="Browse active SSH files"
                aria-describedby={`${descriptionPrefix}-active`}
                title="Open the files of the ssh session in the active terminal over SFTP"
              >
                <RowIcon icon={FolderCloudIcon} />
                <span className="remote-connection-summary">
                  <span className="remote-connection-heading">
                    <span className="remote-connection-name">Browse active SSH files</span>
                  </span>
                  <span id={`${descriptionPrefix}-active`} className="remote-connection-detail">
                    {activeRemote.isRemote
                      ? activeTarget ? `ssh ${activeTarget} · in the active terminal` : "ssh in the active terminal"
                      : "No ssh command in the active terminal"}
                  </span>
                </span>
              </button>
              {otherOpenSessions.map(({ reference, label }) => (
                <p key={reference} className="remote-open-session" title={`SFTP session open: ${label}`}>
                  <span className="remote-row-open" aria-hidden="true" />
                  <span className="remote-open-session-label">SFTP open · {label}</span>
                </p>
              ))}
            </div>
          </section>
        )}
        {/* Recent: quick connect, one line each; the full row is under Saved. */}
        {recentConns.length > 0 && (
          <section className="remote-connection-section" aria-label="Recent connections">
            <div className="remote-section-heading">Recent</div>
            <div className="remote-connection-list">
              {recentConns.map((conn) => {
                const open = isSavedOpen(conn);
                return (
                <HuskContextMenu key={conn.id}>
                  <HuskContextMenuTrigger asChild>
                    <button
                      type="button"
                      onContextMenu={(event) => event.stopPropagation()}
                      onKeyDown={openMenuFromKeyboard}
                      onClick={() => connectSaved(conn)}
                      aria-label={`Connect to ${conn.name}`}
                      aria-describedby={`${descriptionPrefix}-recent-${conn.id}`}
                      aria-current={open || undefined}
                      className="remote-connection-row remote-connection-trigger"
                      data-section="recent"
                      data-current={open || undefined}
                    >
                      <RowIcon icon={ServerStack02Icon} color={conn.color} open={open} />
                      <ConnectionSummary key={previewVersion} connection={conn} descriptionId={`${descriptionPrefix}-recent-${conn.id}`} open={open} />
                    </button>
                  </HuskContextMenuTrigger>
                  <HuskContextMenuContent title={conn.name}>
                    <HuskContextMenuItem icon={PlayIcon} onSelect={() => connectSaved(conn)}>Connect in active terminal</HuskContextMenuItem>
                    {onSftp ? <HuskContextMenuItem icon={FolderCloudIcon} onSelect={() => openSavedSftp(conn)}>Open SFTP</HuskContextMenuItem> : null}
                    <HuskContextMenuItem icon={PencilEdit02Icon} onSelect={() => editConnection(conn.id)}>Edit connection…</HuskContextMenuItem>
                    <HuskContextMenuItem icon={RepeatIcon} onSelect={() => duplicateSavedConnection(conn)}>Duplicate</HuskContextMenuItem>
                    <HuskContextMenuItem icon={Tag01Icon} onSelect={() => setShowPfDialog(conn.id)}>Port forwards…</HuskContextMenuItem>
                    <HuskContextMenuSeparator />
                    <HuskContextMenuItem icon={Copy01Icon} onSelect={() => void copyConnectionText(sshCommandForConnection(conn), "SSH command")}>Copy SSH command</HuskContextMenuItem>
                    <HuskContextMenuItem icon={Copy01Icon} onSelect={() => void copyConnectionText(sshConnectionAddress(conn), "Address")}>Copy address</HuskContextMenuItem>
                    <HuskContextMenuSeparator />
                    <HuskContextMenuItem icon={ClockIcon} onSelect={() => forgetRecentConnection(conn)}>Remove from Recent</HuskContextMenuItem>
                    {commandCenterEntry}
                  </HuskContextMenuContent>
                </HuskContextMenu>
                );
              })}
            </div>
          </section>
        )}

        {/* Saved connections: the full two-line rows. */}
        {savedConnections.length === 0 && sshConfigOnly.length === 0 ? (
          <div className="remote-empty">
            <span className="remote-empty-icon" aria-hidden="true">
              <HugeiconsIcon icon={ServerStack02Icon} size={20} strokeWidth={1.6} />
            </span>
            <p className="remote-empty-title">No connections yet</p>
            <p className="remote-empty-text">Save a connection, or add hosts to ~/.ssh/config and refresh.</p>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setEditingConn(undefined);
                setShowConnDialog(true);
              }}
            >
              <HugeiconsIcon icon={Add01Icon} size={14} className="mr-1" />
              Add connection
            </Button>
          </div>
        ) : (
          <section className="remote-connection-section">
          <div className="remote-section-heading">Saved</div>
          {savedConnections.length === 0 ? <p className="remote-empty-note">No saved connections yet. Import a host from SSH config, or add one.</p> : null}
          <div className="remote-connection-list" role="group" aria-label="Saved connections">
            {savedConnections.map((conn) => {
              const open = isSavedOpen(conn);
              return (
              <HuskContextMenu key={conn.id}>
                <HuskContextMenuTrigger asChild>
                  <div
                    className="remote-connection-row"
                    data-section="saved"
                    data-actions={rowActions(!!onSftp, true, true)}
                    data-current={open || undefined}
                    onContextMenu={(event) => event.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => connectSaved(conn)}
                      onKeyDown={openMenuFromKeyboard}
                      aria-label={`Connect to ${conn.name}`}
                      aria-describedby={`${descriptionPrefix}-saved-${conn.id}`}
                      aria-current={open || undefined}
                      className="remote-connection-trigger"
                    >
                      <RowIcon icon={ServerStack02Icon} color={conn.color} open={open} />
                      <ConnectionSummary key={previewVersion} connection={conn} descriptionId={`${descriptionPrefix}-saved-${conn.id}`} open={open} />
                    </button>
                    <div className="remote-connection-actions">
                      {onSftp && (
                        <button
                          type="button"
                          onClick={() => openSavedSftp(conn)}
                          className="remote-connection-action"
                          aria-label={`Open SFTP for ${conn.name}`}
                          title="Open SFTP"
                        >
                          <HugeiconsIcon icon={FolderCloudIcon} size={16} strokeWidth={1.7} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => editConnection(conn.id)}
                        className="remote-connection-action"
                        data-optional=""
                        aria-label={`Edit ${conn.name}`}
                        title="Edit"
                      >
                        <HugeiconsIcon icon={PencilEdit02Icon} size={16} strokeWidth={1.7} />
                      </button>
                      <MoreButton label={conn.name} className="remote-connection-action" />
                    </div>
                  </div>
                </HuskContextMenuTrigger>
                <HuskContextMenuContent title={conn.name}>
                  <HuskContextMenuItem icon={PlayIcon} onSelect={() => connectSaved(conn)}>Connect in active terminal</HuskContextMenuItem>
                  {onSftp ? <HuskContextMenuItem icon={FolderCloudIcon} onSelect={() => openSavedSftp(conn)}>Open SFTP</HuskContextMenuItem> : null}
                  <HuskContextMenuItem icon={PencilEdit02Icon} onSelect={() => editConnection(conn.id)}>Edit connection…</HuskContextMenuItem>
                  <HuskContextMenuItem icon={RepeatIcon} onSelect={() => duplicateSavedConnection(conn)}>Duplicate</HuskContextMenuItem>
                  <HuskContextMenuItem icon={Tag01Icon} onSelect={() => setShowPfDialog(conn.id)}>Port forwards…</HuskContextMenuItem>
                  <HuskContextMenuSeparator />
                  <HuskContextMenuItem icon={Copy01Icon} onSelect={() => void copyConnectionText(sshCommandForConnection(conn), "SSH command")}>Copy SSH command</HuskContextMenuItem>
                  <HuskContextMenuItem icon={Copy01Icon} onSelect={() => void copyConnectionText(sshConnectionAddress(conn), "Address")}>Copy address</HuskContextMenuItem>
                  <HuskContextMenuSeparator />
                  <HuskContextMenuItem icon={Delete02Icon} danger onSelect={() => removeSavedConnection(conn)}>Delete saved connection…</HuskContextMenuItem>
                  {commandCenterEntry}
                </HuskContextMenuContent>
              </HuskContextMenu>
              );
            })}
          </div>
          </section>
        )}

        {/* SSH config aliases not saved yet: a disclosure of one-line rows.
            Clicking a row connects, as before; Import saves it. */}
        {sshConfigOnly.length > 0 && (
          <section className="remote-connection-section">
            <button
              type="button"
              onClick={() => setShowSshConfig((v) => !v)}
              aria-expanded={showSshConfig}
              aria-controls={showSshConfig ? sshConfigListId : undefined}
              className="remote-section-heading remote-section-toggle"
            >
              <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={1.7} aria-hidden="true" />
              <span className="remote-section-toggle-label">From ~/.ssh/config</span>
              <span className="remote-section-count">{sshConfigOnly.length}</span>
            </button>

            {showSshConfig && (
              <div id={sshConfigListId} className="remote-connection-list" role="group" aria-label="SSH config hosts">
                {sshConfigOnly.map((h) => {
                  const open = connectedSet.has(h);
                  return (
                  <HuskContextMenu key={h}>
                    <HuskContextMenuTrigger asChild>
                      <div
                        className="remote-connection-row"
                        data-section="config"
                        data-actions={rowActions(true, !!onSftp, true)}
                        data-current={open || undefined}
                        onContextMenu={(event) => event.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => connect(h)}
                          onKeyDown={openMenuFromKeyboard}
                          aria-label={`Connect to ${h}`}
                          aria-describedby={open ? `${sshConfigListId}-${h}` : undefined}
                          aria-current={open || undefined}
                          title={`Connect to ${h} in the active terminal`}
                          className="remote-connection-trigger"
                        >
                          <RowIcon icon={ComputerTerminal01Icon} open={open} />
                          <span className="remote-connection-summary">
                            <span className="remote-connection-heading">
                              <span className="remote-connection-name">{h}</span>
                            </span>
                            {open ? <span id={`${sshConfigListId}-${h}`} className="sr-only">SFTP session open</span> : null}
                          </span>
                        </button>
                        <div className="remote-connection-actions">
                          <button
                            type="button"
                            title="Import to Saved"
                            aria-label={`Import ${h} to Saved`}
                            onClick={() => importHost(h)}
                            className="remote-host-action"
                            data-optional=""
                          >
                            <HugeiconsIcon icon={FileImportIcon} size={16} strokeWidth={1.7} />
                          </button>
                          {onSftp ? (
                            <button
                              type="button"
                              title="Open SFTP"
                              aria-label={`Open SFTP for ${h}`}
                              onClick={() => openSftp(h)}
                              className="remote-host-action"
                            >
                              <HugeiconsIcon icon={FolderCloudIcon} size={16} strokeWidth={1.7} />
                            </button>
                          ) : null}
                          <MoreButton label={h} className="remote-host-action" />
                        </div>
                      </div>
                    </HuskContextMenuTrigger>
                    <HuskContextMenuContent title={h}>
                      <HuskContextMenuItem icon={PlayIcon} onSelect={() => connect(h)}>Connect in active terminal</HuskContextMenuItem>
                      {onSftp ? <HuskContextMenuItem icon={FolderCloudIcon} onSelect={() => openSftp(h)}>Open SFTP</HuskContextMenuItem> : null}
                      <HuskContextMenuItem icon={FileImportIcon} onSelect={() => importHost(h)}>Import to Saved…</HuskContextMenuItem>
                      <HuskContextMenuSeparator />
                      <HuskContextMenuItem icon={Copy01Icon} onSelect={() => void copyConnectionText(`ssh ${shq(h)}`, "SSH command")}>Copy SSH command</HuskContextMenuItem>
                      <HuskContextMenuItem icon={Copy01Icon} onSelect={() => void copyConnectionText(h, "Host")}>Copy host</HuskContextMenuItem>
                      {commandCenterEntry}
                    </HuskContextMenuContent>
                  </HuskContextMenu>
                  );
                })}
              </div>
            )}
          </section>
        )}
            </div>
          </HuskContextMenuTrigger>
          <HuskContextMenuContent title="Remotes">
            <HuskContextMenuItem
              icon={Add01Icon}
              onSelect={() => {
                setEditingConn(undefined);
                setShowConnDialog(true);
              }}
            >
              New connection…
            </HuskContextMenuItem>
            <HuskContextMenuItem icon={Refresh01Icon} onSelect={load}>Refresh SSH config</HuskContextMenuItem>
            {commandCenterEntry}
          </HuskContextMenuContent>
        </HuskContextMenu>
      </Modal>

      {/* Dialogs */}
      {showConnDialog && (
        <ConnectionDialog
          connectionId={editingConn}
          onClose={() => setShowConnDialog(false)}
          onSave={() => setShowConnDialog(false)}
        />
      )}
      {showPfDialog && (
        <PortForwardDialog
          connectionId={showPfDialog}
          onClose={() => setShowPfDialog(undefined)}
        />
      )}
      {importingHost && (
        <Modal
          title="Import Connection"
          onClose={() => setImportingHost(undefined)}
        >
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Import <strong>{importingHost}</strong> from SSH config to Saved connections?
            </p>
            <p className="text-xs text-muted-foreground">
              The saved connection will follow this alias's SSH config, including its port, username and authentication. You can switch to manual settings later.
            </p>
            <div className="flex gap-2 justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setImportingHost(undefined)}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={() => confirmImport(importingHost)}
              >
                <HugeiconsIcon icon={FileImportIcon} size={14} className="mr-1" />
                Import
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
