import { sshFileProperties } from "../remote/remoteFileProperties";
import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { ExplorerEntryIcon } from "./ExplorerEntryIcon";
import { displayEntryName } from "./entryNames";
import "./FileMenuInfo.css";

type Metadata = {
  size?: number | null;
  modified?: number | null;
  created?: number | null;
  mode?: string | null;
  readonly?: boolean | null;
  link_target?: string | null;
};

export type FileMenuEntry = {
  name: string;
  path: string;
  directory?: boolean;
  symlink?: boolean;
  remoteHost?: string | null;
  git?: string;
  unsaved?: boolean;
  // SFTP already supplies metadata. Never start a second SSH connection for it.
  metadata?: Metadata;
};

function sizeLabel(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const unit = Math.min(4, Math.floor(Math.log2(bytes) / 10));
  return `${(bytes / 1024 ** unit).toFixed(1)} ${["B", "KiB", "MiB", "GiB", "TiB"][unit]}`;
}

const gitStatus: Record<string, string> = {
  M: "Modified", "?": "Untracked", A: "Added", R: "Renamed", D: "Deleted", U: "Unmerged", C: "Copied",
};

export function FileMenuInfo({ entry }: { entry: FileMenuEntry }) {
  const { name, path, directory, symlink, remoteHost, metadata } = entry;
  const [expanded, setExpanded] = useState(false);
  const [loaded, setLoaded] = useState<Metadata | null>();
  useEffect(() => {
    if (metadata) return;
    let current = true;
    const request = remoteHost
      ? sshFileProperties(remoteHost, path) as Promise<Metadata>
      : invoke<Metadata>("file_properties", { path });
    void request.then(result => { if (current) setLoaded(result); }, () => { if (current) setLoaded(null); });
    return () => { current = false; };
  }, [path, remoteHost, metadata]);

  const info = metadata ?? loaded;
  const bytes = directory || symlink ? null : info?.size;
  const suffix = name.lastIndexOf(".") > 0 ? name.slice(name.lastIndexOf(".") + 1) : "";
  const type = symlink ? "Symbolic link" : directory ? "Folder"
    : /^[a-z0-9]{1,9}$/i.test(suffix) ? `${suffix.toUpperCase()} file` : "File";
  const status = [type, bytes != null && sizeLabel(bytes), entry.unsaved && "Unsaved", remoteHost && "Remote"].filter(Boolean);
  return <div className="file-menu-info">
    <div className="file-menu-summary">
      <ExplorerEntryIcon name={name} directory={directory} />
      <div>
        <strong title={displayEntryName(name)}>{displayEntryName(name)}</strong>
        <small>{status.join(" · ")}</small>
      </div>
      <button type="button" role="menuitem" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>Properties</button>
    </div>
    {expanded && <dl>
      <dt>Path</dt><dd>{displayEntryName(path)}</dd>
      {remoteHost && <><dt>Host</dt><dd>{displayEntryName(remoteHost)}</dd></>}
      {info?.link_target && <><dt>Target</dt><dd>{displayEntryName(info.link_target)}</dd></>}
      {bytes != null && <><dt>Size</dt><dd>{bytes.toLocaleString()} bytes</dd></>}
      {info?.modified != null && <><dt>Modified</dt><dd>{new Date(info.modified * 1000).toLocaleString()}</dd></>}
      {info?.created != null && <><dt>Created</dt><dd>{new Date(info.created * 1000).toLocaleString()}</dd></>}
      {info?.mode && <><dt>Mode</dt><dd>{info.mode}</dd></>}
      {info?.readonly != null && <><dt>Read-only</dt><dd>{info.readonly ? "Yes" : "No"}</dd></>}
      {entry.git && <><dt>Git</dt><dd>{gitStatus[entry.git] ?? entry.git}</dd></>}
      {!info && <><dt>Details</dt><dd>{info === null ? "Unavailable" : "Loading…"}</dd></>}
    </dl>}
  </div>;
}
