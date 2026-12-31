import type { ReactNode } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { CircleIcon, Tick02Icon } from "@hugeicons/core-free-icons";
import { parseWorkspaceFileReference } from "./fileReferences";
import { normalizeWorkspacePath } from "./workspaceScope";
import { cn } from "../lib/utils";
import "./MarkdownText.css";

/** "[ ] step" or "[x] step" at the start of a list item: a checklist, such as
 *  the plan Task Mode asks for. */
const TASK_ITEM = /^\[([ xX])\]\s+(.*)$/;

function renderInline(text: string, workspaceRoot?: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // _emphasis_ opens and closes only at a word's edge, as in CommonMark, so
  // snake_case, __init__ and file_names stay literal. Glyph's own status
  // line ("_Glyph status: …_", "_Husk status: …_" in saved chats) uses it.
  const regex = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`|(?<![\p{L}\p{N}_])_(?![\s_])[^_\n]*?(?<![\s_])_(?![\p{L}\p{N}_]))/gu;
  let last = 0;
  let key = 0;
  for (const m of text.matchAll(regex)) {
    const idx = m.index ?? 0;
    if (idx > last) nodes.push(text.slice(last, idx));
    const tok = m[0];
    if (tok.startsWith("**")) {
      nodes.push(<strong key={key++} className="wb-md-bold">{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith("`")) {
      const value = tok.slice(1, -1);
      const ref = workspaceRoot && parseWorkspaceFileReference(value);
      const root = normalizeWorkspacePath(workspaceRoot);
      if (ref && root) {
        const path = `${root}/${ref.relativePath}`;
        nodes.push(
          <button
            key={key++}
            type="button"
            className="wb-inline-code wb-file-ref"
            title={`Open ${ref.relativePath}${ref.line ? ` at line ${ref.line}` : ""}`}
            onClick={() => window.dispatchEvent(new CustomEvent("husk:open-ai-file", { detail: { path, line: ref.line } }))}
          >
            {value}
          </button>,
        );
      } else {
        nodes.push(<code key={key++} className="wb-inline-code">{value}</code>);
      }
    } else {
      nodes.push(<em key={key++}>{tok.slice(1, -1)}</em>);
    }
    last = idx + tok.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function MarkdownText({ text, workspaceRoot }: { text: string; workspaceRoot?: string }) {
  const lines = text.split("\n");
  return (
    <div className="wb-md">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        const heading = trimmed.match(/^#{1,6}\s+(.+)$/);
        if (heading) return <div key={i} className="wb-md-heading" role="heading" aria-level={3}><strong>{renderInline(heading[1], workspaceRoot)}</strong></div>;
        if (trimmed.startsWith("> ")) return <blockquote key={i}>{renderInline(trimmed.slice(2), workspaceRoot)}</blockquote>;
        const bullet = trimmed.match(/^[-*]\s+(.*)$/);
        const numbered = trimmed.match(/^(\d+)\.\s+(.*)$/);
        const item = bullet ? bullet[1] : numbered?.[2];
        if (item !== undefined) {
          const task = item.match(TASK_ITEM);
          const done = Boolean(task && task[1] !== " ");
          return (
            <div key={i} className={cn("wb-md-li", task && "wb-md-task", done && "is-done")}>
              {(numbered || !task) && <span className="wb-md-marker">{numbered ? `${numbered[1]}.` : "•"}</span>}
              {task && (
                <span className="wb-md-task-mark" aria-hidden="true">
                  <HugeiconsIcon icon={done ? Tick02Icon : CircleIcon} size={11} strokeWidth={1.8} />
                </span>
              )}
              <span className="wb-md-li-text">
                {renderInline(task ? task[2] : item, workspaceRoot)}
                {done ? <span className="sr-only"> (done)</span> : null}
              </span>
            </div>
          );
        }
        if (!trimmed) return <div key={i} className="wb-md-gap" />;
        return (
          <div key={i} className="wb-md-p">
            {renderInline(line, workspaceRoot)}
          </div>
        );
      })}
    </div>
  );
}
