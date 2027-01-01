import { useEffect, useState } from "react";
import { BRAND } from "../brand/brand";
import { homeDir } from "../fs";
import { useWorkspaceRoot } from "../workspace/store";

/** First letter or digit of a workspace name, for the CORE identity mark. */
export function workspaceInitial(name: string): string {
  const match = name.match(/[\p{L}\p{N}]/u);
  return match ? match[0].toUpperCase() : "·";
}

const trimEnd = (path: string) => path.length > 1 ? path.replace(/[\\/]+$/, "") : path;

/** Where a workspace lives, home-relative when it is inside the home folder:
 *  the identity's second line, which tells same-named folders apart. */
export function workspacePlace(path: string, home: string): string {
  const full = trimEnd(path);
  const base = trimEnd(home);
  if (!base || base === "/" || base === "\\") return full;
  if (full === base) return "~";
  return full.startsWith(`${base}/`) || full.startsWith(`${base}\\`) ? `~${full.slice(base.length)}` : full;
}

/* The home folder is asked for once (an IPC read, not a Git poll) and shared
   by every identity after it. Until it is known the line stays blank rather
   than flashing the absolute path. */
let homeRequest: Promise<string> | null = null;
let knownHome: string | null = null;
function useHomeFolder(): string | null {
  const [home, setHome] = useState<string | null>(knownHome);
  useEffect(() => {
    if (knownHome !== null) return;
    let live = true;
    homeRequest ??= homeDir().then((path) => path || "", () => "");
    void homeRequest.then((path) => {
      knownHome = path;
      if (live) setHome(path);
    });
    return () => { live = false; };
  }, []);
  return home;
}

/* CORE sidebar identity: which workspace this sidebar belongs to and where it
   is, above every sidebar view. The execution scope is named in words (SSH
   and the host), never by colour alone; the full path is its tooltip. */
export function WorkspaceIdentity({ remoteHost }: { remoteHost: string | null }) {
  const workspace = useWorkspaceRoot();
  const home = useHomeFolder();
  const name = workspace.split(/[\\/]/).filter(Boolean).pop() || workspace || BRAND.name;
  const place = remoteHost ? `SSH · ${remoteHost}`
    : !workspace ? "Local workspace"
    : home === null ? "\u00a0" : workspacePlace(workspace, home);
  return (
    <div className="workspace-identity" title={workspace || undefined}>
      <span className="workspace-identity-mark" aria-hidden="true">{workspaceInitial(name)}</span>
      <div className="workspace-identity-text">
        <strong>{name}</strong>
        <small>{place}</small>
      </div>
    </div>
  );
}
