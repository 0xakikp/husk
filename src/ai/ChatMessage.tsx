import { BRAND } from "../brand/brand";
import { GlyphActivity } from "../brand/GlyphActivity";
import { memo, useEffect, useId, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Alert02Icon, ArrowDown01Icon, Copy01Icon, NotebookIcon, RepeatIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { parseComposerResponseParts } from "../terminal/composerResponseParts";
import { MarkdownText } from "./MarkdownText";
import type { ChatView } from "./popout";
import { ResponseDetails } from "./ResponseDetails";

function Snippet({ lang, code }: { lang: string; code: string }) {
  const [feedback, setFeedback] = useState("");
  const timeout = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timeout.current), []);
  async function copy() {
    try {
      await writeText(code);
      setFeedback("Copied");
    } catch {
      setFeedback("Copy failed");
    }
    window.clearTimeout(timeout.current);
    timeout.current = window.setTimeout(() => setFeedback(""), 1800);
  }
  return <div className="popout-snippet">
    <div className="popout-snippet-bar">
      <span>{lang || "code"}</span>
      <button type="button" onClick={copy} title="Copy code" aria-live="polite">
        <HugeiconsIcon icon={feedback === "Copied" ? Tick02Icon : Copy01Icon} size={13} />
        {feedback || "Copy"}
      </button>
    </div>
    <pre tabIndex={0}><code>{lang === "diff" ? code.split("\n").map((line, i) =>
      <span key={i} data-sign={line[0]}>{i > 0 && "\n"}{line}</span>) : code}</code></pre>
  </div>;
}

type ReplyActions = {
  /** Unavailable while busy or blocked; the main window checks again. */
  onAskAgain?: () => void;
  onSaveNote?: () => void;
};

/* The same action row and execution details as the docked composer: Copy,
   Save note (opens in Glyph, where Vault capture lives), Ask again, and the
   reply's saved provenance one click away. */
function ReplyFooter({ content, provenance, onAskAgain, onSaveNote }: Pick<ChatView["messages"][number], "content" | "provenance"> & ReplyActions) {
  const [copied, setCopied] = useState("");
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const timeout = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timeout.current), []);
  async function copy() {
    try { await writeText(content); setCopied("Copied"); } catch { setCopied("Copy failed"); }
    window.clearTimeout(timeout.current);
    timeout.current = window.setTimeout(() => setCopied(""), 1500);
  }
  return <div className="popout-reply-after">
    <div className="popout-reply-actions">
      {provenance && <button type="button" className="popout-reply-summary" aria-expanded={expanded}
        aria-controls={expanded ? detailsId : undefined} aria-label={provenance.label}
        title="Show the provider, access, workspace, context and tools for this answer"
        onClick={() => setExpanded((value) => !value)}>
        <span>{provenance.summary}</span>
        <HugeiconsIcon icon={ArrowDown01Icon} size={11} aria-hidden="true" style={{ transform: expanded ? "rotate(180deg)" : undefined }} />
      </button>}
      <span className="popout-reply-buttons">
        <button type="button" aria-label={copied || "Copy message"} title={copied || "Copy message"} aria-live="polite" onClick={copy}>
          <HugeiconsIcon icon={copied === "Copied" ? Tick02Icon : Copy01Icon} size={13} aria-hidden="true" />
        </button>
        {onSaveNote && <button type="button" aria-label="Save response to Vault" title="Save or append to a Vault note in Glyph" onClick={onSaveNote}>
          <HugeiconsIcon icon={NotebookIcon} size={13} aria-hidden="true" />
        </button>}
        {onAskAgain && <button type="button" aria-label="Ask again" title="Ask this question again using the current chat and context" onClick={onAskAgain}>
          <HugeiconsIcon icon={RepeatIcon} size={13} aria-hidden="true" />
        </button>}
      </span>
    </div>
    {expanded && provenance && <ResponseDetails provenance={provenance} id={detailsId} />}
  </div>;
}

// Pass individual fields so unchanged messages skip parsing on each stream update.
export const ChatMessage = memo(function ChatMessage({
  role, content, streaming, notice, provenance, onAskAgain, onSaveNote,
}: ChatView["messages"][number] & ReplyActions) {
  const user = role === "user";
  /* As docked: the question's own surface, at the column's end, says whose it
     is (the name stays for screen readers); replies carry Glyph's author line,
     whose mark shows the reply's activity (static when motion is off). */
  return <article data-user={user}>
    {user ? <span className="sr-only">You</span> : <div className="popout-author">
      <GlyphActivity state={streaming ? (content.trim() ? "streaming" : "reading") : "idle"} size={14} />
      {BRAND.name}
    </div>}
    {user ? <div className="popout-question">{content}</div> :
      parseComposerResponseParts(content).map((part, index) => {
        if (part.kind === "code") return <Snippet key={index} lang={part.lang} code={part.code} />;
        if (part.kind === "workflow") return <aside key={index}>Dock to review this workflow in {BRAND.name}.</aside>;
        const text = part.text.trim();
        return text && <MarkdownText key={index} text={text} />;
      })}
    {/* The docked chat's words for the same states: Reading until the first
        words arrive, and a stopped or failed reply's notice with its mark. */}
    {streaming && !content && <p className="popout-status" role="status">Reading</p>}
    {notice && <p className="popout-notice" role="status">
      <HugeiconsIcon icon={Alert02Icon} size={14} strokeWidth={1.8} aria-hidden="true" />
      <span>{notice}</span>
    </p>}
    {!user && !streaming && content.trim() && <ReplyFooter content={content} provenance={provenance} onAskAgain={onAskAgain} onSaveNote={onSaveNote} />}
  </article>;
});
