import { lazy, Suspense, useCallback, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon, GitForkIcon, Refresh01Icon } from "@hugeicons/core-free-icons";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { isRepo, structuredLog } from "./client";
import { useGitRoot } from "./openedRepository";
import { useGitWorkspaceQuery } from "./useGitWorkspaceQuery";
import "./GitAuxPanels.css";
import { EXACT_INPUT } from "./exactInput";

const PAGE_SIZE = 30;
const MAX_COMMITS = 300;
const GitCommitChanges = lazy(() => import("./GitCommitChanges").then((module) => ({ default: module.GitCommitChanges })));

export function GitGraphPanel({ onClose }: { onClose: () => void }) {
  const root = useGitRoot();
  const [page, setPage] = useState({ root, limit: PAGE_SIZE });
  const limit = page.root === root ? page.limit : PAGE_SIZE;
  // Null for a folder that is not a repository, such as a workspace folder
  // that holds several while Source Control lists them.
  const load = useCallback(async (cwd: string) => (await isRepo(cwd)) ? structuredLog(limit, cwd) : null, [limit]);
  const { data, loading, error, refresh } = useGitWorkspaceQuery(root, load);
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<{ root: string; hash: string } | null>(null);
  const [copy, setCopy] = useState<{ root: string; hash: string; failed: boolean } | null>(null);
  const entries = data ?? [];
  const needle = search.trim().toLocaleLowerCase();
  const filtered = entries.filter((entry) => [entry.subject, entry.authorName, entry.hash].some((value) => value.toLocaleLowerCase().includes(needle)));

  const copyHash = async (hash: string) => {
    try {
      await writeText(hash);
      setCopy({ root, hash, failed: false });
    } catch {
      setCopy({ root, hash, failed: true });
    }
  };

  return (
    <section className="git-aux flex h-full min-w-0 flex-col bg-background text-foreground" aria-label="Commit history">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="inline-flex min-w-0 items-center gap-2">
          <HugeiconsIcon icon={GitForkIcon} size={15} className="shrink-0 text-primary" />
          <h2 className="text-xs font-semibold">Commit history</h2>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Refresh commit history" title="Refresh commit history" disabled={loading} onClick={refresh} className="panel-header-action">
            <HugeiconsIcon icon={Refresh01Icon} size={16} />
          </button>
          <button type="button" onClick={onClose} className="panel-header-action" aria-label="Close commit history"><HugeiconsIcon icon={Cancel01Icon} size={16} /></button>
        </div>
        <p className="basis-full truncate text-[11px] text-muted-foreground" title={root}>{root || "No project selected"}</p>
        <input {...EXACT_INPUT} type="search" aria-label="Search loaded commits" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search loaded commits…" className="h-8 w-full rounded-md border border-border bg-muted/20 px-2 text-xs outline-none focus:border-primary/60" />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3" aria-busy={loading}>
        {loading ? <p className="p-3 text-xs text-muted-foreground" role="status">Loading commits…</p> : error ? (
          <div className="space-y-3 p-3">
            <p role="alert" className="break-words text-xs text-destructive">Could not load commit history: {error}</p>
            {root && <button type="button" onClick={refresh} className="text-xs text-primary hover:underline">Retry</button>}
          </div>
        ) : data === null ? <p className="p-3 text-xs text-muted-foreground">Not a Git working tree. Open a repository in Source Control to see its history.</p> : (
          <>
            <p className="px-2 pb-3 text-[11px] text-muted-foreground">{needle ? `${filtered.length} ${filtered.length === 1 ? "match" : "matches"} · ` : ""}{entries.length} {entries.length === 1 ? "commit" : "commits"} loaded from the current branch</p>
            {filtered.length === 0 ? <p className="p-3 text-xs text-muted-foreground">{needle ? "No matching commits in the loaded history." : "No commits yet."}</p> : (
              <ol className="space-y-1">
                {filtered.map((entry) => {
                  const open = expanded?.root === root && expanded.hash === entry.hash;
                  const copyState = copy?.root === root && copy.hash === entry.hash ? copy : null;
                  return <li key={entry.hash} className="min-w-0 rounded-md border border-border/50">
                    <button type="button" aria-expanded={open} onClick={() => { setExpanded(open ? null : { root, hash: entry.hash }); setCopy(null); }} className="flex w-full min-w-0 flex-col gap-1.5 rounded-md p-3 text-left hover:bg-muted/40 focus-visible:outline focus-visible:outline-primary">
                      <span className="break-words text-xs font-medium">{entry.subject || "(No subject)"}</span>
                      <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground"><span className="font-mono text-primary">{entry.shortHash}</span><span className="min-w-0 break-words">{entry.authorName}</span><time>{entry.date}</time></span>
                    </button>
                    {open && <div className="space-y-2 border-t border-border/50 p-3 text-[11px]">
                      <p className="break-all font-mono text-muted-foreground">{entry.hash}</p>
                      <p>{entry.filesChanged} files changed · <span className="text-primary">+{entry.insertions}</span> · <span className="text-destructive">−{entry.deletions}</span></p>
                      <button type="button" onClick={() => void copyHash(entry.hash)} className="git-aux-action">{copyState && !copyState.failed ? "Copied hash" : "Copy commit hash"}</button>
                      {copyState?.failed && <p role="alert" className="text-destructive">Could not copy the hash. Try again.</p>}
                      <p className="text-muted-foreground">Changes are compared with the first parent for merge commits.</p>
                      <Suspense fallback={<p role="status">Loading commit viewer…</p>}><GitCommitChanges hash={entry.hash} cwd={root} /></Suspense>
                    </div>}
                  </li>;
                })}
              </ol>
            )}
            {entries.length >= limit ? <div className="py-4 text-center text-[11px] text-muted-foreground">
              {limit < MAX_COMMITS ? <button type="button" onClick={() => setPage({ root, limit: Math.min(MAX_COMMITS, limit + PAGE_SIZE) })} className="git-aux-action">Load {PAGE_SIZE} more commits</button> : <p>Showing the newest {MAX_COMMITS} commits. Older history remains in Git.</p>}
            </div> : entries.length > 0 ? <p className="py-4 text-center text-[11px] text-muted-foreground">End of current branch history</p> : null}
          </>
        )}
      </div>
    </section>
  );
}
