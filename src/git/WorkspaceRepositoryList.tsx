import { useEffect, useId, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { FolderGitTwoIcon } from "@hugeicons/core-free-icons";
import { useActiveRemoteTerminal, useActiveTerminalCwd } from "../ai/terminalContext";
import { displayEntryName } from "../explorer/entryNames";
import { getWorkspaceRoot } from "../workspace/store";
import { openRepository } from "./openedRepository";
import { FOLDER_LIMIT, REPOSITORY_LIMIT, repositoryAt, useRepositorySearch, type FoundRepository } from "./workspaceRepositories";

const folderName = (path: string) => path.replace(/\/+$/, "").split("/").pop() || path;
const inside = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

/** In place of "Not a Git working tree" when the workspace folder holds
 *  repositories: each is listed by its path from the workspace, and opening
 *  one shows it in Source Control (PHASE10B §11). */
export function WorkspaceRepositoryList({ workspace, again, onSearchAgain }: { workspace: string; again: number; onSearchAgain: () => void }) {
  const { search, error, refused, loading } = useRepositorySearch(workspace, again);
  const cwd = useActiveTerminalCwd();
  const remote = useActiveRemoteTerminal().isRemote;
  const [opening, setOpening] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const headingId = useId();
  const name = displayEntryName(folderName(workspace));

  const open = async (repository: FoundRepository) => {
    if (opening) return;
    setOpening(repository.path);
    setFailure(null);
    const label = displayEntryName(repository.relative);
    try {
      const root = await repositoryAt(repository.path);
      if (!alive.current || getWorkspaceRoot() !== workspace) return;
      if (!root) { setFailure(`Git doesn’t read ${label} as the top folder of a repository, so Glyph didn’t open it.`); return; }
      openRepository(workspace, { root, folder: repository.path, relative: repository.relative });
    } catch (cause) {
      if (alive.current) setFailure(`Could not open ${label}: ${errorText(cause)}`);
    } finally {
      if (alive.current) setOpening(null);
    }
  };

  const notSearched = (detail: string) => <div className="git-panel-empty">
    <strong>Not a Git working tree</strong>
    <p>Open a folder inside a local repository, or the folder that holds your repositories, to review changes. {detail}</p>
  </div>;
  if (refused === "home") return notSearched("Glyph doesn’t search your home folder or the folders above it.");
  if (refused === "drives") return notSearched("Glyph doesn’t search every mounted drive.");
  if (loading) return <div className="git-panel-empty" role="status">Looking for repositories in {name}…</div>;
  if (error || !search) return <div className="git-panel-empty" role="alert">
    <strong>Could not look for repositories</strong><p>{error}</p>
    <button type="button" className="git-button" onClick={onSearchAgain}>Search again</button>
  </div>;

  const unreadable = search.unreadable > 0
    ? `${search.unreadable} ${search.unreadable === 1 ? "folder" : "folders"} inside it could not be read.` : "";
  if (search.repositories.length === 0) return <div className="git-panel-empty">
    <strong>Not a Git working tree</strong>
    <p>No repositories in {name} or two folders down. Open a folder inside a local repository to review changes.{unreadable && ` ${unreadable}`}</p>
    <button type="button" className="git-button" onClick={onSearchAgain}>Search again</button>
  </div>;

  const terminal = !remote && cwd ? search.repositories.find((repository) => inside(cwd, repository.path))?.path : undefined;
  return <div className="git-files">
    <section className="git-file-group git-repositories" aria-labelledby={headingId}>
      <header><span id={headingId}>Repositories in {name} <span className="git-count">{search.repositories.length}</span></span><button type="button" className="git-text-button" disabled={opening !== null} onClick={onSearchAgain}>Search again</button></header>
      <ul>{search.repositories.map((repository) => {
        const label = displayEntryName(repository.relative);
        const cut = label.lastIndexOf("/");
        const here = repository.path === terminal;
        return <li key={repository.path} className="git-file-row">
          <button type="button" className="git-file-name" disabled={opening !== null} title={displayEntryName(repository.path)}
            aria-label={`Open ${label}${here ? ", where the terminal is" : ""}`} onClick={() => void open(repository)}>
            <HugeiconsIcon icon={FolderGitTwoIcon} size={16} strokeWidth={1.7} aria-hidden="true" focusable="false" />
            <span className="git-file-label">{cut >= 0 && <span className="git-repository-parent">{label.slice(0, cut + 1)}</span>}{label.slice(cut + 1)}</span>
          </button>
          {opening === repository.path ? <span className="git-repository-tag" role="status">Opening…</span>
            : here && <span className="git-repository-tag" title="The terminal’s folder is in this repository">Terminal</span>}
        </li>;
      })}</ul>
      {failure && <p className="git-warning" role="alert">{failure}</p>}
      <p className="git-repositories-note">Open one to see its branch and changes. Glyph runs Git only in the repository you open.</p>
      {search.stopped && <p className="git-repositories-note">{search.stopped === "repositories"
        ? `Showing the first ${REPOSITORY_LIMIT}. Open a folder closer to the rest to see them.`
        : `Glyph stopped after reading ${FOLDER_LIMIT} folders. Open a folder closer to your repositories to see them all.`}</p>}
      {unreadable && <p className="git-repositories-note">{unreadable}</p>}
    </section>
  </div>;
}
