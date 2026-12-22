import { BRAND } from "../brand/brand";
import { useWorkspaceRoot } from "../workspace/store";

/** First letter or digit of a workspace name, for the CORE identity mark. */
export function workspaceInitial(name: string): string {
  const match = name.match(/[\p{L}\p{N}]/u);
  return match ? match[0].toUpperCase() : "·";
}

/* CORE sidebar identity: which workspace this sidebar belongs to and where it
   runs. Shown above every sidebar view, like the study's aside. */
export function WorkspaceIdentity({ remoteHost }: { remoteHost: string | null }) {
  const workspace = useWorkspaceRoot();
  const name = workspace.split(/[\\/]/).filter(Boolean).pop() || workspace || BRAND.name;
  return (
    <div className="workspace-identity" title={workspace || undefined}>
      <span className="workspace-identity-mark" aria-hidden="true">{workspaceInitial(name)}</span>
      <div className="workspace-identity-text">
        <strong>{name}</strong>
        <small>{remoteHost ? `SSH · ${remoteHost}` : "Local workspace"}</small>
      </div>
    </div>
  );
}
