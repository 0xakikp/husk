import { useWorkspaceRoot } from "../workspace/store";

export function fileBreadcrumb(path: string, workspace: string): { parent: string; name: string } {
  const file = path.replace(/\\/g, "/");
  const root = workspace.replace(/\\/g, "/").replace(/\/$/, "");
  const relative = root && file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file;
  const separator = relative.lastIndexOf("/");
  return { parent: separator >= 0 ? relative.slice(0, separator + 1) : "", name: relative.slice(separator + 1) };
}

export function PathBar({ activeFile }: { activeFile?: string | null }) {
  const root = useWorkspaceRoot();
  if (!activeFile) return null;
  const { parent, name } = fileBreadcrumb(activeFile, root);
  return (
    <div className="precision-breadcrumb" title={activeFile} aria-label={`File: ${activeFile}`}>
      {parent && <span className="precision-breadcrumb-parent">{parent}</span>}
      <span className="precision-breadcrumb-name">{name}</span>
    </div>
  );
}
