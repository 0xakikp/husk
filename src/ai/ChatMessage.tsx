import { BRAND } from "../brand/brand";
import { GlyphMark } from "../brand/GlyphLogo";
import { memo, useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Copy01Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { parseComposerResponseParts } from "../terminal/composerResponseParts";
import { MarkdownText } from "./MarkdownText";
import type { ChatView } from "./popout";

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
      <span>{lang || "Code"}</span>
      <button type="button" onClick={copy} title="Copy code" aria-live="polite">
        <HugeiconsIcon icon={feedback === "Copied" ? Tick02Icon : Copy01Icon} size={13} />
        {feedback || "Copy"}
      </button>
    </div>
    <pre tabIndex={0}><code>{lang === "diff" ? code.split("\n").map((line, i) =>
      <span key={i} data-sign={line[0]}>{i > 0 && "\n"}{line}</span>) : code}</code></pre>
  </div>;
}

// Pass individual fields so unchanged messages skip parsing on each stream update.
export const ChatMessage = memo(function ChatMessage({
  role, content, streaming, notice,
}: ChatView["messages"][number]) {
  const user = role === "user";
  return <article data-user={user}>
    <div className="popout-author">
      {!user && <GlyphMark size={15} />}
      {user ? "You" : BRAND.name}
    </div>
    {user ? <div className="popout-question">{content}</div> :
      parseComposerResponseParts(content).map((part, index) => {
        if (part.kind === "code") return <Snippet key={index} lang={part.lang} code={part.code} />;
        if (part.kind === "workflow") return <aside key={index}>Dock to review this workflow in {BRAND.name}.</aside>;
        const text = part.text.trim();
        return text && <MarkdownText key={index} text={text} />;
      })}
    {streaming && !content && <span role="status">Thinking…</span>}
    {notice && <aside>{notice}</aside>}
  </article>;
});
