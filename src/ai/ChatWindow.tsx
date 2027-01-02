import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, Folder01Icon, PinIcon, SecurityCheckIcon, SidebarLeftIcon, StopIcon } from "@hugeicons/core-free-icons";
import { ChatMessage } from "./ChatMessage";
import { applyWindowChrome } from "../settings/windowChrome";
import { getPrefs } from "../settings/preferences";
import { CHAT_VIEW, CHAT_INPUT, type ChatInput, type ChatView } from "./popout";
import { ComposerTip } from "../terminal/composerTip";
import { GlyphActivity } from "../brand/GlyphActivity";
import "./ChatWindow.css";

export function ChatWindow() {
  const [view, setView] = useState<ChatView>();
  const [draft, setDraft] = useState("");
  const [top, setTop] = useState(false);
  const [error, setError] = useState("");
  const [modelsOpen, setModelsOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ providerId: string; providerLabel: string; model: string } | null>(null);
  const revision = useRef(0);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const follow = useRef(true);
  const win = getCurrentWindow();
  const send = (action: ChatInput) => win.emitTo("main", CHAT_INPUT, action)
    .catch(() => setError("Could not reach Glyph. Keep the main window open."));

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void win.isAlwaysOnTop().then(setTop).catch(() => {});
    void win.listen<ChatView>(CHAT_VIEW, ({ payload }) => {
      if (disposed || payload.revision < revision.current) return;
      setDraft(payload.input);
      setView(payload);
    }).then(stop => {
      if (disposed) return stop();
      unlisten = stop;
      void send({ type: "ready" });
    }).catch(() => setError("Could not connect to Glyph."));
    return () => { disposed = true; unlisten?.(); };
  }, []);
  const chrome = view?.chrome;
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }, [draft]);
  useLayoutEffect(() => {
    if (chrome) applyWindowChrome({ ...getPrefs(), ...chrome });
  }, [chrome?.theme, chrome?.darkTheme, chrome?.fontFamily, chrome?.accentColor, chrome?.animationsEnabled]);
  useLayoutEffect(() => {
    if (list.current && follow.current) list.current.scrollTop = list.current.scrollHeight;
  }, [view?.messages]);

  function choose(providerId: string, providerLabel: string, model: string) {
    if (!view) return;
    // Same rule as the main window: a different provider receives this
    // conversation's history, so it is confirmed first.
    if (providerId !== view.model.providerId && view.model.messages > 0) { setConfirm({ providerId, providerLabel, model }); return; }
    void send({ type: "model", providerId, model, confirmed: false });
    setModelsOpen(false);
  }

  function submit() {
    if (!view || view.blocked || view.busy || !draft.trim()) return;
    follow.current = true;
    void send({ type: "send", text: draft, revision: ++revision.current });
  }
  return <main className="chat-popout">
    <header>
      <div className="popout-title" title={view?.workspace}>
        <HugeiconsIcon icon={Folder01Icon} size={16} />
        <strong>{view?.name || "Ask Glyph"}</strong>
        {view?.scope ? <span className="popout-scope">{view.scope}</span> : null}
      </div>
      {/* Icon-only here (Privacy too, once the window is narrow): the shared
          tooltip shows each label; the accessible names are unchanged. */}
      <ComposerTip label="Always on top" side="bottom">
        <button aria-pressed={top} aria-label="Always on top" onClick={() => {
          void win.setAlwaysOnTop(!top).then(() => setTop(!top)).catch(() => setError("Could not change window priority."));
        }}><HugeiconsIcon icon={PinIcon} size={16} aria-hidden="true" /></button>
      </ComposerTip>
      <ComposerTip label="Privacy mode · Hide chat in the main window" side="bottom">
        <button aria-pressed={view?.privacy} aria-label="Privacy mode" onClick={() => void send({ type: "privacy" })}>
          <HugeiconsIcon icon={SecurityCheckIcon} size={16} aria-hidden="true" /><span>Privacy</span>
        </button>
      </ComposerTip>
      <button className="popout-dock" title="Return chat to Glyph" onClick={() => void send({ type: "attach" })}>
        <HugeiconsIcon icon={SidebarLeftIcon} size={15} />Dock
      </button>
    </header>
    {view?.privacy && <aside>Chat hidden in Glyph. Share only the main window, not this display.</aside>}
    <div className="popout-thread" ref={list} onScroll={e => {
      const el = e.currentTarget;
      follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    }}>
      {/* The docked chat's empty state: the mark, one question and a hint.
          While it connects, the mark shows the wait (static without motion). */}
      {!view || !view.messages.length ? <div className="popout-empty" role={view ? undefined : "status"}>
        <GlyphActivity state={view ? "idle" : "reading"} size={22} />
        <p className="popout-empty-title">{view ? "What are you working on?" : "Connecting to Glyph…"}</p>
        {view && <p className="popout-empty-sub">Ask about a command, its output or your project. Dock to attach files or change the workspace.</p>}
      </div> : null}
      {view?.messages.map((m, i) => {
        if (m.role !== "assistant") return <ChatMessage key={i} {...m} />;
        // Ask again resends the question this reply answered, through the
        // same checked send path as the composer below.
        let question = "";
        for (let j = i - 1; j >= 0; j -= 1) if (view.messages[j].role === "user") { question = view.messages[j].content; break; }
        const canAsk = !!question.trim() && !view.blocked && !view.busy;
        return <ChatMessage key={i} {...m}
          onSaveNote={() => void send({ type: "save-note", index: i })}
          onAskAgain={canAsk ? () => { follow.current = true; void send({ type: "send", text: question, revision: ++revision.current }); } : undefined} />;
      })}
    </div>
    <footer>
      {view && (view.task || view.review.length > 0) && <div className="popout-work" role="region" aria-label="Task and review" tabIndex={0}>
        {view.task ? (
          <div className="popout-task" role="status">
            <span className="popout-task-objective" title={view.task.objective}>{view.task.objective}</span>
            <span>{view.task.status === "running" ? (view.task.stage || "Working") : view.task.status.charAt(0).toUpperCase() + view.task.status.slice(1)}</span>
            <span className="popout-task-bar" aria-hidden="true"><span style={{ width: `${view.task.progress}%` }} /></span>
          </div>
        ) : null}
        {view.review.length ? (
          <div className="popout-review" role="alert">
            <strong>{view.review.length} waiting for your review</strong>
            <ul>{view.review.slice(0, 4).map((item, i) => <li key={i}>{item}</li>)}</ul>
            <button type="button" onClick={() => void send({ type: "review" })}>Review in Glyph</button>
          </div>
        ) : null}
      </div>}
      {(error || (view?.blocked && !view.review.length)) && <aside role="status">{error || view?.blocked}</aside>}
      <details>
        <summary>
          <HugeiconsIcon icon={ArrowDown01Icon} size={13} />
          <span title={view?.workspace}>{view?.workspace || "General chat"}</span>
          <span>Context · {view?.context.length ?? 0}</span>
        </summary>
        {view?.context.map((label, i) => <div key={i}>{label}</div>)}
        Dock to manage attachments.
      </details>
      {view ? (
        <div className="popout-model">
          <button type="button" aria-expanded={modelsOpen} disabled={view.busy}
            title={`${view.model.providerLabel} · ${view.model.model} — ${view.model.source === "default" ? "follows the default until the first message" : "kept for this conversation"}. Change for this conversation.`}
            onClick={() => { setModelsOpen((value) => !value); setConfirm(null); }}>
            {view.model.providerLabel} · {view.model.model}
          </button>
          {modelsOpen ? (
            <div className="popout-model-menu" role="dialog" aria-label="Model for this conversation">
              {confirm ? (
                <div role="alertdialog" aria-label={`Switch this conversation to ${confirm.providerLabel}`}>
                  <p><strong>Continue with {confirm.providerLabel}?</strong></p>
                  <p>From the next message, this conversation’s {view.model.messages} earlier message{view.model.messages === 1 ? "" : "s"} go to {confirm.providerLabel} instead of {view.model.providerLabel}.</p>
                  <div className="popout-model-actions">
                    <button type="button" autoFocus onClick={() => setConfirm(null)}>Cancel</button>
                    <button type="button" className="is-primary" onClick={() => {
                      void send({ type: "model", providerId: confirm.providerId, model: confirm.model, confirmed: true });
                      setConfirm(null); setModelsOpen(false);
                    }}>Switch</button>
                  </div>
                </div>
              ) : view.models.length ? view.models.map((option) => {
                const active = option.providerId === view.model.providerId && option.model === view.model.model;
                return (
                  <button key={`${option.providerId}:${option.model}`} type="button" aria-current={active || undefined}
                    className={active ? "is-active" : undefined}
                    onClick={() => choose(option.providerId, option.providerLabel, option.model)}>
                    <span>{option.label}</span>
                    <small>{option.providerLabel}{option.billing === "subscription" ? " · subscription" : option.billing === "api" ? " · API" : ""}</small>
                  </button>
                );
              }) : <p>No provider is ready. Set one up in Settings → Connections.</p>}
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="popout-input" data-keep-clear="" data-field="">
        <textarea ref={input} autoFocus rows={1} aria-label="Ask Glyph" placeholder="Ask Glyph…" value={draft}
          readOnly={!view || view.busy || !!view.blocked} onChange={e => {
            setDraft(e.target.value);
            void send({ type: "draft", text: e.target.value, revision: ++revision.current });
          }} onKeyDown={e => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }} />
        <ComposerTip label={view?.busy ? "Stop generating" : "Send · Enter (Shift+Enter for a new line)"}>
          <button disabled={!view || (!view.busy && (!!view.blocked || !draft.trim()))}
            className={view?.busy ? "is-stop" : undefined}
            aria-label={view?.busy ? "Stop" : "Send"}
            onClick={() => view?.busy ? void send({ type: "stop" }) : submit()}>
            {view?.busy ? <HugeiconsIcon icon={StopIcon} size={16} aria-hidden="true" /> :
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 13V3m-5 5 5-5 5 5" /></svg>}
          </button>
        </ComposerTip>
      </div>
    </footer>
  </main>;
}
