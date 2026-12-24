import { GitForkIcon } from "@hugeicons/core-free-icons";
import { Modal } from "../components/Modal";
import { useGitRoot } from "./openedRepository";
import { isRepo, log } from "./client";
import { useGitWorkspaceQuery } from "./useGitWorkspaceQuery";

// `text` is null for a folder that is not a repository.
const loadHistory = async (cwd: string) => ({ text: (await isRepo(cwd)) ? await log(80, cwd) : null });

export function GitHistoryDialog({ onClose }: { onClose: () => void }) {
  const root = useGitRoot();
  const { data, loading, error, refresh } = useGitWorkspaceQuery(root, loadHistory);

  return <Modal title="Git history" icon={GitForkIcon} onClose={onClose} className="w-[760px]">
    <p className="mb-3 break-all text-[11px] text-muted-foreground">{root || "No project selected"}</p>
    {loading ? <p role="status" className="text-xs text-muted-foreground">Loading history…</p> : error ? <div className="space-y-3"><p role="alert" className="break-words text-xs text-destructive">Could not load history: {error}</p>{root && <button type="button" onClick={refresh} className="text-xs text-primary hover:underline">Retry</button>}</div> : data?.text === null ? <p className="text-xs text-muted-foreground">Not a Git working tree. Open a repository in Source Control to see its history.</p> : data?.text ? <>
      <pre className="max-h-[55vh] overflow-auto whitespace-pre font-mono text-[12px] leading-relaxed">{data.text}</pre>
      <p className="mt-3 text-[11px] text-muted-foreground">Current branch · up to 80 commits · read-only</p>
      <button type="button" onClick={refresh} className="mt-3 text-xs text-primary hover:underline">Refresh history</button>
    </> : <p className="text-xs text-muted-foreground">No commits yet.</p>}
  </Modal>;
}
