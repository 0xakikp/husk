import { useEffect, useRef, useState } from "react";
import type * as MonacoApi from "monaco-editor";
import type { Prefs } from "../preferences";
import { FONT_FAMILIES, fontStack } from "../../styles/fonts";
import { SettingsPanel } from "../config/layout";

/* Settings → Editor & Files: a real Monaco editor over a short synthetic
   sample, read-only and never attached to a file. It is created only while
   this page is open and disposed with its model when the page closes. */

// Tab-indented, so the tab size and whitespace settings change what is drawn;
// the last line is long enough to show wrapping. An ES module, so none of its
// names reach other TypeScript models in the shared worker.
export const EDITOR_SAMPLE = [
  "// A read-only sample with your editor settings.",
  "export type Session = { title: string; live: boolean };",
  "",
  "export function summarize(sessions: Session[], limit = 3): string {",
  "\tconst live = sessions.filter((session) => session.live);",
  "\tif (live.length === 0) {",
  "\t\treturn \"No live sessions\";",
  "\t}",
  "\tconst names = live.slice(0, limit).map(({ title }) => title);",
  "\treturn names.join(\", \");",
  "}",
  "",
  "export const welcome = (name: string) => name !== \"\" ? `Welcome back, ${name}. Pick up where you left off or open a folder to start something new.` : \"Welcome\";",
].join("\n");

/** The editor's preference-driven options (EditorArea's editorOptions), plus
 *  what keeps a preview inert: read-only, no context menu or hovers, Tab moves
 *  focus on, and the page keeps scrolling over it. */
export function editorPreviewOptions(p: Prefs): MonacoApi.editor.IStandaloneEditorConstructionOptions {
  return {
    fontSize: p.editorFontSize,
    fontFamily: fontStack(p.fontFamily),
    fontLigatures: p.editorLigatures,
    minimap: { enabled: p.editorMinimap },
    wordWrap: p.editorWordWrap,
    wrappingStrategy: "advanced",
    scrollBeyondLastColumn: 0,
    lineNumbers: p.editorLineNumbers,
    cursorStyle: p.editorCursorStyle,
    cursorBlinking: p.editorCursorBlink ? "blink" : "solid",
    renderWhitespace: p.editorWhitespace,
    bracketPairColorization: { enabled: p.editorBracketColors },
    smoothScrolling: p.editorSmoothScroll,
    stickyScroll: { enabled: p.editorStickyScroll },
    renderLineHighlight: p.editorLineHighlight,
    scrollBeyondLastLine: false,
    readOnly: true,
    domReadOnly: true,
    readOnlyMessage: { value: "This is a preview. Open a file to edit." },
    tabFocusMode: true,
    contextmenu: false,
    hover: { enabled: false },
    links: false,
    folding: false,
    glyphMargin: false,
    occurrencesHighlight: "off",
    quickSuggestions: false,
    overviewRulerLanes: 0,
    automaticLayout: false,
    padding: { top: 10, bottom: 10 },
    ariaLabel: "Editor preview, a read-only sample",
    scrollbar: {
      vertical: "auto",
      horizontal: "hidden",
      useShadows: false,
      verticalHasArrows: false,
      horizontalHasArrows: false,
      verticalScrollbarSize: 6,
      horizontalScrollbarSize: 6,
      alwaysConsumeMouseWheel: false,
    },
  };
}

type Env = typeof import("../../editor/monacoEnv");
type Live = { editor: MonacoApi.editor.IStandaloneCodeEditor; model: MonacoApi.editor.ITextModel; env: Env };

const WRAP_LABEL = { off: "no wrapping", on: "wraps at the edge", bounded: "wraps at 80 columns" } as const;

export function EditorPreview({ prefs }: { prefs: Prefs }) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef<Live | null>(null);
  const latest = useRef(prefs);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  useEffect(() => { latest.current = prefs; }, [prefs]);

  useEffect(() => {
    let alive = true;
    let observer: ResizeObserver | null = null;
    import("../../editor/monacoEnv").then((env) => {
      const { monaco, huskEditorTheme } = env;
      const node = host.current;
      if (!alive || !node) return;
      const current = latest.current;
      const model = monaco.editor.createModel(EDITOR_SAMPLE, "typescript");
      let editor: MonacoApi.editor.IStandaloneCodeEditor;
      try {
        model.updateOptions({ tabSize: current.editorTabSize, insertSpaces: true });
        editor = monaco.editor.create(node, { ...editorPreviewOptions(current), model, theme: huskEditorTheme(current) });
      } catch (error) {
        model.dispose();
        throw error;
      }
      editor.setPosition({ lineNumber: 5, column: 2 });
      live.current = { editor, model, env };
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(() => editor.layout());
        observer.observe(node);
      }
      setState("ready");
    }).catch(() => { if (alive) setState("failed"); });
    return () => {
      alive = false;
      observer?.disconnect();
      live.current?.editor.dispose();
      live.current?.model.dispose();
      live.current = null;
    };
  }, []);

  useEffect(() => {
    const current = live.current;
    if (!current) return;
    current.editor.updateOptions(editorPreviewOptions(prefs));
    current.model.updateOptions({ tabSize: prefs.editorTabSize, insertSpaces: true });
    // The theme is shared by every editor; this is the call EditorArea and
    // the diff view make when the appearance changes.
    current.env.monaco.editor.setTheme(current.env.huskEditorTheme(prefs));
  }, [prefs, state]);

  const font = FONT_FAMILIES[prefs.fontFamily]?.name ?? prefs.fontFamily;
  return (
    <SettingsPanel
      title="Live preview"
      detail={`${font} · ${prefs.editorFontSize}px · tab ${prefs.editorTabSize} · ${WRAP_LABEL[prefs.editorWordWrap] ?? prefs.editorWordWrap}`}
      caption={state === "failed" ? <span role="status">The editor preview could not load. Your settings still apply to open files.</span> : "A read-only sample, never a file. Click into it to see the cursor."}
    >
      <div className="settings-stage settings-editor-stage" data-state={state}>
        <div ref={host} className="settings-editor-host" />
      </div>
    </SettingsPanel>
  );
}
