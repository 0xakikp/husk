import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Folder01Icon,
  FolderTreeIcon,
  NotebookIcon,
  ComputerTerminal02Icon,
  Search01Icon,
  Settings01Icon,
  ArrowRight01Icon,
  ArrowDown01Icon,
  TimelineListIcon,
} from "@hugeicons/core-free-icons";
import { Shell, shells, configure, profile, RunOutline } from "./terminal";
import { Chat, Fold, titles } from "./chat";
import { capture } from "./capture";
import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/inter/wght.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "../../src/styles/glyph.css";
import brand from "../glyph/master/dark.svg";
import "./style.css";

const docs = [
  ["src", 0],
  ["cache", 1],
  ["index.ts", 2],
  ["stale-while-revalidate.ts", 2],
  ["router.ts", 1],
  ["tests", 0],
  ["router.test.ts", 1],
  ["scripts", 0],
  ["test", 1],
  ["README.md", 0],
] as const;
const initial: Record<string, string> = {
  "router.ts":
    "export function route(key: string) {\n  const hit = lookup(key)\n  if (hit) return hit\n  return resolve(key)\n}",
  "README.md": "# Relay\nTemporary local workspace",
  "index.ts": "export const cache = new Map()",
};
const folders = [0, 1, 5, 7];
const symbols = {
  files: FolderTreeIcon,
  log: TimelineListIcon,
  note: NotebookIcon,
  term: ComputerTerminal02Icon,
  options: Settings01Icon,
  folder: Folder01Icon,
  open: ArrowDown01Icon,
  closed: ArrowRight01Icon,
  search: Search01Icon,
};
function Icon({ k }: { k: keyof typeof symbols }) {
  return <HugeiconsIcon icon={symbols[k]} size={17} strokeWidth={1.65} />;
}
type Tab = { id: number; panes: number[]; selected: number };
type View = "shell" | "chat" | "both";
function App() {
  const next = useRef(1);
  const [tabs, setTabs] = useState<Tab[]>([{ id: 0, panes: [0], selected: 0 }]);
  const [active, activate] = useState(0);
  const tab = tabs.find((t) => t.id === active)!;
  const [view, setView] = useState<View>("shell"),
    [side, sidebar] = useState(true),
    [info, inspect] = useState(false);
  const [solo, maximize] = useState(false),
    [compact, density] = useState(false),
    [inter, typeface] = useState(false);
  const [chat, choose] = useState(0),
    [file, edit] = useState(""),
    [drafts, save] = useState<Record<string, string>>({});
  const [closed, fold] = useState<number[]>([]),
    [width, measure] = useState(innerWidth);
  const dialog = useRef<HTMLDialogElement>(null),
    [query, filter] = useState(""),
    [pick, select] = useState(0);
  const [bookmarks, mark] = useState<
    { pane: number; marker?: import("@xterm/xterm").IMarker }[]
  >([]);
  const [focusKey, bump] = useState(0);
  const [ready, prepared] = useState(false);
  const both = view === "both" && width >= 960;
  const wide = view === "chat" || (view === "both" && !both);
  const split = tab.panes.length > 1 && !solo;
  const hasInspector = info && view === "shell" && !split && !file;
  const left =
    side &&
    (!solo || (side && width < 1120 && !info && tab.panes.length > 1)) &&
    (!both || width >= 1280) &&
    (!split || wide || width >= 1120) &&
    (!hasInspector || width >= 1080);
  function change(partial: Partial<Tab>) {
    setTabs((prev) =>
      prev.map((t) => (t.id === active ? { ...t, ...partial } : t)),
    );
  }
  function terminal(id = active) {
    activate(id);
    setView("shell");
    edit("");
    bump((x) => x + 1);
  }
  function newTab() {
    const id = next.current++;
    setTabs((prev) => [...prev, { id, panes: [id], selected: id }]);
    maximize(false);
    terminal(id);
  }
  function divide() {
    if (tab.panes.length === 1) {
      const id = next.current++;
      change({ panes: [...tab.panes, id], selected: id });
    }
    maximize(false);
    inspect(false);
    terminal();
  }
  function focus(id: number) {
    change({ selected: id });
    bump((x) => x + 1);
  }
  function ask(mode: View) {
    setView(mode);
    maximize(false);
    bump((x) => x + 1);
  }
  function toggleSidebar() {
    sidebar(!left);
    maximize(false);
    if (!left) {
      inspect(false);
      if (both && width < 1280) setView("shell");
      if (!wide && tab.panes.length > 1 && width < 1120) maximize(true);
    }
  }
  function toggleInspector() {
    inspect(!hasInspector);
    maximize(tab.panes.length > 1 && !hasInspector);
    terminal();
  }
  function showFile(name: string) {
    edit(name);
    setView("shell");
    maximize(false);
  }
  function command() {
    filter("");
    select(0);
    dialog.current?.showModal();
    dialog.current?.querySelector("input")?.focus();
  }
  const actions: [string, () => void][] = [
    ["Ask Glyph", () => ask("chat")],
    ["Dock Ask Glyph", () => ask("both")],
    ["New terminal", newTab],
    ["Split terminal", divide],
    [
      "Focus terminal",
      () => {
        maximize(!solo);
        terminal();
      },
    ],
    ["Session outline", toggleInspector],
    ["Toggle sidebar", toggleSidebar],
    ["Switch density", () => density(!compact)],
    ["Compare UI type", () => typeface(!inter)],
    ...docs
      .filter((_, i) => !folders.includes(i))
      .map(([f]): [string, () => void] => ["Open " + f, () => showFile(f)]),
  ];
  const matches = actions.filter(([text]) =>
    text.toLowerCase().includes(query.toLowerCase()),
  );
  function run(i: number) {
    if (!matches[i]) return;
    dialog.current?.close();
    matches[i][1]();
  }
  useEffect(() => {
    const resize = () => measure(innerWidth);
    const shortcuts = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape" && (view !== "shell" || file || solo || info)) {
        maximize(false);
        inspect(false);
        terminal();
        return;
      }
      if (!e.metaKey) return;
      const key = e.key.toLowerCase();
      if (key === "k") command();
      else if (key === "b") {
        toggleSidebar();
      } else if (key === "t") newTab();
      else if (key === "d") divide();
      else return;
      e.preventDefault();
    };
    window.addEventListener("resize", resize);
    window.addEventListener("keydown", shortcuts, true);
    return () => {
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", shortcuts, true);
    };
  });
  useLayoutEffect(() => {
    const handle = requestAnimationFrame(() => {
      if (dialog.current?.open) return;
      if (wide)
        document
          .querySelector<HTMLTextAreaElement>(".compose textarea")
          ?.focus({ preventScroll: true });
      else if (file)
        document
          .querySelector<HTMLTextAreaElement>(".editor textarea")
          ?.focus();
      else shells.get(tab.selected)?.term.focus();
    });
    return () => cancelAnimationFrame(handle);
  }, [tab.selected, focusKey, wide, file, left, solo, hasInspector]);
  useEffect(() => {
    invoke<boolean>("recording").then((flag) => {
      prepared(true);
      if (flag) void capture();
    });
  }, []);
  const style = [
    compact ? "compact" : "",
    inter ? "inter" : "",
    left ? "withSide" : "",
    both ? "paired" : "",
    wide ? "fullChat" : "",
  ].join(" ");
  return (
    <div
      data-glyph=""
      data-density={compact ? "compact" : "comfortable"}
      className={"app " + style}
    >
      <header data-tauri-drag-region="">
        <button className="brand" onClick={() => terminal()}>
          <img width="80" src={brand} alt="Glyph" />
        </button>
        <button
          data-id="side"
          aria-expanded={left}
          aria-label="Toggle sidebar"
          onClick={toggleSidebar}
        >
          <Icon k="files" />
        </button>
        <span className="crumb">
          relay <span>/</span>{" "}
          {wide ? "Conversations" : file || "Local workspace"}
        </span>
        <button className="search" data-id="palette" onClick={command}>
          <Icon k="search" /> Jump to… <kbd>⌘ K</kbd>
        </button>
        <button data-id="ask" onClick={() => (wide ? terminal() : ask("chat"))}>
          <Fold /> Ask Glyph
        </button>
        <button
          data-id="pair"
          disabled={width < 960}
          onClick={() => (both ? terminal() : ask("both"))}
          title="Side by side · needs 960px"
        >
          {both ? "Hide chat" : "Side by side"}
        </button>
      </header>
      <div className="field">
        <nav>
          {(
            [
              ["term", "Terminal", () => terminal()],
              [
                "files",
                "Files",
                () => {
                  terminal();
                  sidebar(true);
                  maximize(false);
                  inspect(false);
                },
              ],
              ["note", "Scratch note", () => showFile("Scratch note")],
              ["log", "Session outline", toggleInspector],
              ["options", "Density and type", command],
            ] as const
          ).map(([k, label, fn]) => (
            <button
              key={k}
              title={label}
              aria-label={label}
              className={
                (file && k === "note") ||
                (hasInspector && k === "log") ||
                (!wide && !file && !hasInspector && k === "term")
                  ? "selected"
                  : ""
              }
              onClick={fn}
            >
              <Icon k={k} />
            </button>
          ))}
        </nav>
        {left && (
          <aside>
            <div className="identity">
              <span>R</span>
              <div>
                <strong>relay</strong>
                <small>Local · temporary</small>
              </div>
            </div>
            {wide ? (
              <>
                <h3>Conversations</h3>
                {titles.map((t, i) => (
                  <React.Fragment key={i}>
                    {i === 2 && <h3>Earlier</h3>}
                    <button
                      className={i === chat ? "selected" : ""}
                      onClick={() => choose(i)}
                    >
                      {t}
                    </button>
                  </React.Fragment>
                ))}
              </>
            ) : (
              <>
                <h3>Files</h3>
                <div className="tree">
                  {docs.map(([name, level], i) => {
                    if (
                      closed.some(
                        (j) =>
                          j < i &&
                          docs
                            .slice(j + 1, i + 1)
                            .every(([, depth]) => depth > docs[j][1]),
                      )
                    )
                      return null;
                    const dir = folders.includes(i);
                    return (
                      <button
                        key={name}
                        className={file === name ? "selected" : ""}
                        title={name}
                        style={{ paddingLeft: 8 + level * 15 }}
                        onClick={() =>
                          dir
                            ? fold(
                                closed.includes(i)
                                  ? closed.filter((v) => v !== i)
                                  : [...closed, i],
                              )
                            : showFile(name)
                        }
                      >
                        {dir ? (
                          <>
                            <Icon k={closed.includes(i) ? "closed" : "open"} />
                            <Icon k="folder" />
                          </>
                        ) : (
                          <b>
                            {name.endsWith("ts")
                              ? "TS"
                              : name === "test"
                                ? "❯"
                                : "M↓"}
                          </b>
                        )}
                        <span>{name}</span>
                        {name in drafts && <i>•</i>}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
            <div className="bottom">
              <h3>Working set</h3>
              <button onClick={() => showFile("Scratch note")}>
                <Icon k="note" />
                Scratch note
              </button>
              <button
                onClick={() => {
                  choose(0);
                  ask("chat");
                }}
              >
                <Fold />
                Cache review
              </button>
            </div>
          </aside>
        )}
        <main>
          <section className="work" hidden={wide}>
            <div className="tabrow">
              <div className="tabs">
                {tabs.map((t, i) => (
                  <button
                    aria-current={active === t.id && !file ? "page" : undefined}
                    data-id={"tab" + i}
                    className={active === t.id && !file ? "current" : ""}
                    key={t.id}
                    onClick={() => {
                      maximize(false);
                      terminal(t.id);
                    }}
                  >
                    <Icon k="term" />
                    {i ? "Shell " + (i + 1) : "Local shell"}
                    {t.panes.length > 1 ? " · 2" : ""}
                  </button>
                ))}
                {file && (
                  <button className="current" onClick={() => terminal()}>
                    {file} ×
                  </button>
                )}
              </div>
              <button data-id="new" aria-label="New terminal" onClick={newTab}>
                ＋
              </button>
              <button
                data-id="split"
                onClick={() =>
                  split
                    ? focus(tab.panes.find((id) => id !== tab.selected)!)
                    : divide()
                }
              >
                {split
                  ? "Switch pane"
                  : tab.panes.length > 1
                    ? "Show both"
                    : "Split"}
              </button>
              <button
                data-id="focus"
                aria-pressed={solo}
                onClick={() => {
                  inspect(false);
                  maximize(!solo);
                  terminal();
                }}
              >
                {solo ? "Restore" : "Focus"}
              </button>
              <button
                data-id="inspect"
                onClick={toggleInspector}
                aria-label="Session outline"
                title="Session outline"
                aria-pressed={hasInspector}
              >
                <Icon k="log" />
              </button>
            </div>
            <section className="canvas" hidden={!!file}>
              {tabs.flatMap((t) =>
                t.panes.map((id, i) => {
                  const visible =
                    t.id === active &&
                    (!solo || id === t.selected) &&
                    !wide &&
                    !file;
                  return (
                    <div
                      className={
                        "leaf " +
                        (split && profile === "reference"
                          ? "pane-framed "
                          : "") +
                        (id === tab.selected ? "chosen" : "")
                      }
                      hidden={!visible}
                      key={id}
                    >
                      {split && (
                        <button
                          className="paneTitle"
                          data-id={"pane" + i}
                          onClick={() => focus(id)}
                        >
                          {i ? "Right" : "Left"} pane{" "}
                          {id === tab.selected ? "· focused" : ""}
                        </button>
                      )}
                      <Shell
                        index={id}
                        visible={visible}
                        focused={id === tab.selected && ready}
                        compact={compact}
                        focus={() => focus(id)}
                      />
                    </div>
                  );
                }),
              )}
              {hasInspector && (
                <section className="inspector">
                  <h2>Session outline</h2>
                  <p>Local shell · pane {tab.selected + 1}</p>
                  <button
                    onClick={() => shells.get(tab.selected)?.term.scrollToTop()}
                  >
                    ↑ Earliest output
                  </button>
                  <button
                    onClick={() =>
                      shells.get(tab.selected)?.term.scrollToBottom()
                    }
                  >
                    ↓ Latest output
                  </button>
                  <RunOutline pane={tab.selected} />
                  <h3>Saved positions</h3>
                  <button
                    data-id="bookmark"
                    onClick={() =>
                      mark([
                        ...bookmarks,
                        {
                          pane: tab.selected,
                          marker: shells
                            .get(tab.selected)
                            ?.term.registerMarker(),
                        },
                      ])
                    }
                  >
                    ＋ Mark prompt
                  </button>
                  {bookmarks.map(
                    ({ pane, marker }, i) =>
                      pane === tab.selected &&
                      marker && (
                        <button
                          key={i}
                          onClick={() => {
                            if (!marker.isDisposed)
                              shells.get(pane)?.term.scrollToLine(marker.line);
                          }}
                        >
                          Position {i + 1}
                        </button>
                      ),
                  )}
                  <p>Positions expire as scrollback clears.</p>
                  <button onClick={() => ask("chat")}>
                    <Fold />
                    Open Ask Glyph
                  </button>
                </section>
              )}
            </section>
            {file && (
              <div className="editor">
                <p>In-memory draft · not written to disk</p>
                <textarea
                  aria-label="Editor"
                  spellCheck={false}
                  value={drafts[file] ?? initial[file] ?? ""}
                  onChange={(e) => save({ ...drafts, [file]: e.target.value })}
                />
              </div>
            )}
          </section>
          <Chat
            index={chat}
            visible={wide || both}
            wide={wide}
            toggle={() => ask(wide ? "both" : "chat")}
            close={() => terminal()}
          />
        </main>
      </div>
      <footer>
        <span>CORE · Native study</span>
        <span>Real zsh · temporary cwd</span>
        <span>Ask Glyph offline</span>
        <button data-id="type" onClick={() => typeface(!inter)}>
          {inter ? "Inter" : "Geist"}
        </button>
        <button
          data-id="density"
          aria-pressed={compact}
          onClick={() => density(!compact)}
        >
          {compact ? "Compact" : "Comfortable"}
        </button>
      </footer>
      <dialog ref={dialog} className="palette" aria-label="Jump to">
        <label>
          <Icon k="search" />
          <input
            autoFocus
            placeholder="Find an action or file…"
            value={query}
            onChange={(e) => {
              filter(e.target.value);
              select(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") run(pick);
              if (e.key.startsWith("Arrow") && matches.length) {
                e.preventDefault();
                const i =
                  (pick + (e.key === "ArrowDown" ? 1 : -1) + matches.length) %
                  matches.length;
                select(i);
                dialog.current
                  ?.querySelectorAll("button")
                  [i]?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
          <kbd>esc</kbd>
        </label>
        {matches.map(([label], i) => (
          <button
            key={label}
            className={i === pick ? "selected" : ""}
            onClick={() => run(i)}
          >
            {label}
            <small>{i === pick ? "↵" : ""}</small>
          </button>
        ))}
        {!matches.length && <p>No matches</p>}
      </dialog>
    </div>
  );
}
configure()
  .then(() => createRoot(document.getElementById("root")!).render(<App />))
  .catch(() => {
    document.getElementById("root")!.textContent =
      "Unable to initialize terminal appearance.";
  });
