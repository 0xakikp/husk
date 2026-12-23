import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HugeiconsIcon } from "@hugeicons/react";
import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { huskEditorTheme, monaco } from "../editor/monacoEnv";
import { languageFor } from "../editor/languages";
import { getPrefs, usePrefs } from "../settings/preferences";
import { fontStack } from "../styles/fonts";
import { aliasFor, ensureAlias } from "./aliases";
import { applyPendingChangeset, dismissChangeset, lineDelta, usePendingChangeset, type ChangesetDeps, type PendingChangeset } from "./changeset";
import "./ChangesetReview.css";

const TARGET_LABEL = { disk: "", saved: "open", draft: "unsaved" } as const;
const TARGET_TITLE = {
  disk: "Not open: written to disk.",
  saved: "Open without unsaved changes: written to disk and updated in the editor.",
  draft: "Open with unsaved changes: updated in the editor only. Save it yourself.",
} as const;

export function ChangesetReview({ deps }: { deps: ChangesetDeps }) {
  const pending = usePendingChangeset();
  return pending ? <ReviewDialog key={pending.id} pending={pending} deps={deps} /> : null;
}

function relative(path: string, root: string) {
  const base = root.replace(/\/+$/, "");
  return path.startsWith(`${base}/`) ? path.slice(base.length + 1) : path;
}

function ReviewDialog({ pending, deps }: { pending: PendingChangeset; deps: ChangesetDeps }) {
  const prefs = usePrefs();
  const hostRef = useRef<HTMLDivElement>(null);
  const applyRef = useRef<HTMLButtonElement>(null);
  const editorRef = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const [selected, setSelected] = useState(0);
  const applying = pending.state === "applying";
  const rows = useMemo(() => pending.files.map((file) => {
    const rel = relative(file.path, pending.editorRoot);
    const slash = rel.lastIndexOf("/");
    return { file, rel, name: slash >= 0 ? rel.slice(slash + 1) : rel, dir: slash >= 0 ? rel.slice(0, slash) : "", ...lineDelta(file.before, file.after) };
  }), [pending]);
  const totals = rows.reduce((sum, row) => ({ added: sum.added + row.added, removed: sum.removed + row.removed }), { added: 0, removed: 0 });
  const drafts = pending.files.filter((file) => file.target === "draft").length;

  useEffect(() => {
    if (!hostRef.current) return;
    const p = getPrefs();
    const editor = monaco.editor.createDiffEditor(hostRef.current, {
      theme: huskEditorTheme(p),
      automaticLayout: true,
      originalEditable: false,
      readOnly: true,
      renderSideBySide: true,
      enableSplitViewResizing: true,
      renderOverviewRuler: false,
      fontSize: 12,
      fontFamily: fontStack(p.fontFamily),
      lineNumbers: "on",
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      padding: { top: 8, bottom: 8 },
    });
    editorRef.current = editor;
    applyRef.current?.focus();
    return () => {
      const model = editor.getModel();
      editor.dispose();
      model?.original.dispose();
      model?.modified.dispose();
      editorRef.current = null;
    };
  }, []);

  // Show the selected file. Worker-backed languages use their alias so the
  // diff panes do not start TypeScript or CSS diagnostics of their own.
  useEffect(() => {
    const file = pending.files[selected];
    const editor = editorRef.current;
    if (!file || !editor) return;
    let cancelled = false;
    let subscription: monaco.IDisposable | null = null;
    const language = languageFor(file.path);
    void (aliasFor(language) ? ensureAlias(language) : Promise.resolve(null)).then((alias) => {
      if (cancelled || editorRef.current !== editor) return;
      const previous = editor.getModel();
      const original = monaco.editor.createModel(file.before, alias ?? language);
      const modified = monaco.editor.createModel(file.after, alias ?? language);
      const revealed = editor.onDidUpdateDiff(() => {
        revealed.dispose();
        const first = editor.getLineChanges()?.[0];
        if (first) editor.getModifiedEditor().revealLineInCenter(Math.max(1, first.modifiedStartLineNumber));
      });
      editor.setModel({ original, modified });
      previous?.original.dispose();
      previous?.modified.dispose();
      subscription = revealed;
    });
    return () => { cancelled = true; subscription?.dispose(); };
  }, [pending.files, selected]);

  useEffect(() => { monaco.editor.setTheme(huskEditorTheme(prefs)); }, [prefs.theme, prefs.darkTheme, prefs.editorWallpaperOpacity]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !applying) { event.preventDefault(); dismissChangeset(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [applying]);

  const count = pending.files.length;
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center">
      <section
        role="dialog"
        aria-modal="false"
        aria-label={`Review changes: ${pending.title}`}
        className="lsp-review pointer-events-auto flex h-[min(760px,calc(100vh-48px))] w-[min(1180px,calc(100vw-48px))] flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-[var(--elev-3)]"
      >
        <header className="flex h-11 shrink-0 items-center border-b border-border px-4">
          <div className="min-w-0">
            <h2 className="truncate font-sans text-[13px] font-semibold">{pending.title}</h2>
            <p className="truncate font-sans text-[11px] text-muted-foreground">
              {pending.serverName} · {count} file{count === 1 ? "" : "s"} · <span className="lsp-review-counts"><span>+{totals.added}</span><span>−{totals.removed}</span></span> lines
            </p>
          </div>
          <button
            type="button"
            disabled={applying}
            className="ml-auto inline-flex size-7 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-40"
            onClick={dismissChangeset}
            aria-label="Close review"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={16} aria-hidden="true" />
          </button>
        </header>
        {pending.note ? <p role="note" className="lsp-review-note shrink-0 border-b border-border px-4 py-2 font-sans text-[11px]">{pending.note}</p> : null}
        <div className="flex min-h-0 flex-1">
          <nav aria-label="Changed files" className="lsp-review-files w-[280px] shrink-0 overflow-y-auto border-r border-border py-1">
            {rows.map((row, index) => (
              <button
                key={row.file.path}
                type="button"
                className="lsp-review-file font-sans"
                aria-current={index === selected}
                title={`${row.rel}\n${TARGET_TITLE[row.file.target]}`}
                onClick={() => setSelected(index)}
              >
                <span className="lsp-review-name">{row.name}{row.dir ? <span className="lsp-review-dir">{row.dir}</span> : null}</span>
                {TARGET_LABEL[row.file.target] ? <span className="lsp-review-tag">{TARGET_LABEL[row.file.target]}</span> : null}
                <span className="lsp-review-counts"><span>+{row.added}</span><span>−{row.removed}</span></span>
              </button>
            ))}
          </nav>
          <div ref={hostRef} className="min-h-0 min-w-0 flex-1" />
        </div>
        {pending.error ? <p role="alert" className="lsp-review-error shrink-0 border-t border-border px-4 py-2 font-sans text-[11px]">{pending.error}</p> : null}
        <footer className="flex h-12 shrink-0 items-center gap-2 border-t border-border px-4">
          <span className="mr-auto max-w-[62%] font-sans text-[11px] text-muted-foreground">
            {drafts
              ? `All or nothing. ${drafts} open file${drafts === 1 ? " has" : "s have"} unsaved changes and will be updated in the editor, not saved.`
              : "All or nothing: if any file changed since this review, nothing is written."}
          </span>
          <button
            type="button"
            disabled={applying}
            className="h-7 rounded-md px-3 font-sans text-[11px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
            onClick={dismissChangeset}
          >
            Cancel
          </button>
          <button
            ref={applyRef}
            type="button"
            disabled={applying}
            className="h-7 rounded-md border border-primary/55 bg-primary/10 px-3 font-sans text-[11px] text-primary transition-colors hover:bg-primary/20 disabled:opacity-40"
            onClick={() => { void applyPendingChangeset(deps); }}
          >
            {applying ? "Applying…" : `Apply to ${count} file${count === 1 ? "" : "s"}`}
          </button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
