import type { ReactNode } from "react";
import { parseWorkspaceFileReference } from "./fileReferences";
import { normalizeWorkspacePath } from "./workspaceScope";

function renderInline(text: string, workspaceRoot?: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g;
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
        if (bullet) {
          return (
            <div key={i} className="wb-md-li">
              <span className="wb-md-marker">•</span>
              <span className="wb-md-li-text">{renderInline(bullet[1], workspaceRoot)}</span>
            </div>
          );
        }
        if (numbered) {
          return (
            <div key={i} className="wb-md-li">
              <span className="wb-md-marker">{numbered[1]}.</span>
              <span className="wb-md-li-text">{renderInline(numbered[2], workspaceRoot)}</span>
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
