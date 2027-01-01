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
/** A thematic break: three or more of one of - * _, spaces allowed between. */
const RULE = /^([-*_])(?:[ \t]*\1){2,}$/;
/** A table's delimiter cell: dashes with an optional colon at either end. */
const DELIMITER_CELL = /^:?-+:?$/;

export type TableAlign = "left" | "center" | "right" | undefined;
export type MarkdownTable = { header: string[]; align: TableAlign[]; rows: string[][] };

/** The cells of a pipe table row. Outer pipes are optional; an escaped pipe
 *  (\|) stays in its cell as text. */
export function tableCells(line: string): string[] {
  let row = line.trim();
  if (row.startsWith("|")) row = row.slice(1);
  if (row.endsWith("|") && !row.endsWith("\\|")) row = row.slice(0, -1);
  const cells: string[] = [];
  let cell = "";
  for (let i = 0; i < row.length; i++) {
    if (row[i] === "\\" && row[i + 1] === "|") { cell += "|"; i++; continue; }
    if (row[i] === "|") { cells.push(cell.trim()); cell = ""; continue; }
    cell += row[i];
  }
  cells.push(cell.trim());
  return cells;
}

function delimiterAlign(line: string): TableAlign[] | null {
  if (!line.includes("|") && !line.includes("-")) return null;
  const cells = tableCells(line);
  if (!cells.length || !cells.every((cell) => DELIMITER_CELL.test(cell))) return null;
  return cells.map((cell) => cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "right" : cell.startsWith(":") ? "left" : undefined);
}

/** A GitHub-style table starting at `lines[start]`: a header row with a pipe,
 *  then a delimiter row with as many cells. Rows continue until a line without
 *  a pipe. Returns the table and the index after it, or null. Nothing is
 *  interpreted as markup; cells render through the escaped inline renderer. */
export function readMarkdownTable(lines: string[], start: number): { table: MarkdownTable; end: number } | null {
  const head = lines[start]?.trim() ?? "";
  if (!head.includes("|") || start + 1 >= lines.length) return null;
  const align = delimiterAlign(lines[start + 1].trim());
  const header = tableCells(head);
  if (!align || align.length !== header.length || (header.length < 2 && !lines[start + 1].includes("|"))) return null;
  const rows: string[][] = [];
  let end = start + 2;
  while (end < lines.length) {
    const line = lines[end].trim();
    if (!line || !line.includes("|")) break;
    const cells = tableCells(line);
    rows.push(header.map((_, column) => cells[column] ?? ""));
    end++;
  }
  return { table: { header, align, rows }, end };
}

/** Nesting from leading whitespace: two to four spaces (or a tab) per level,
 *  at most three levels, so a nested step reads as one. */
function listDepth(line: string): number {
  const indent = (line.match(/^[\t ]*/)?.[0] ?? "").replace(/\t/g, "    ").length;
  return Math.min(3, Math.ceil(indent / 4));
}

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

/* A wide table scrolls inside its own frame, never the reply, and the frame
   takes keyboard focus so it can be scrolled without a pointer. */
function Table({ table, workspaceRoot }: { table: MarkdownTable; workspaceRoot?: string }) {
  return (
    <div className="wb-md-table" role="region" aria-label="Table" tabIndex={0}>
      <table>
        <thead>
          <tr>{table.header.map((cell, column) => <th key={column} scope="col" data-align={table.align[column]}>{renderInline(cell, workspaceRoot)}</th>)}</tr>
        </thead>
        {table.rows.length > 0 && <tbody>
          {table.rows.map((row, index) => <tr key={index}>{row.map((cell, column) => <td key={column} data-align={table.align[column]}>{renderInline(cell, workspaceRoot)}</td>)}</tr>)}
        </tbody>}
      </table>
    </div>
  );
}

export function MarkdownText({ text, workspaceRoot }: { text: string; workspaceRoot?: string }) {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    const table = trimmed.includes("|") ? readMarkdownTable(lines, i) : null;
    if (table) {
      blocks.push(<Table key={i} table={table.table} workspaceRoot={workspaceRoot} />);
      i = table.end - 1;
      continue;
    }
    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      blocks.push(<div key={i} className="wb-md-heading" role="heading" aria-level={3} data-level={Math.min(3, heading[1].length)}><strong>{renderInline(heading[2], workspaceRoot)}</strong></div>);
      continue;
    }
    if (RULE.test(trimmed)) { blocks.push(<hr key={i} className="wb-md-rule" />); continue; }
    if (trimmed.startsWith("> ")) { blocks.push(<blockquote key={i}>{renderInline(trimmed.slice(2), workspaceRoot)}</blockquote>); continue; }
    const bullet = trimmed.match(/^[-*+]\s+(.*)$/);
    const numbered = trimmed.match(/^(\d+)[.)]\s+(.*)$/);
    const item = bullet ? bullet[1] : numbered?.[2];
    if (item !== undefined) {
      const task = item.match(TASK_ITEM);
      const done = Boolean(task && task[1] !== " ");
      const depth = listDepth(line);
      blocks.push(
        <div key={i} className={cn("wb-md-li", task && "wb-md-task", done && "is-done")} data-depth={depth || undefined}>
          {(numbered || !task) && <span className="wb-md-marker">{numbered ? `${numbered[1]}.` : depth ? "◦" : "•"}</span>}
          {task && (
            <span className="wb-md-task-mark" aria-hidden="true">
              <HugeiconsIcon icon={done ? Tick02Icon : CircleIcon} size={11} strokeWidth={1.8} />
            </span>
          )}
          <span className="wb-md-li-text">
            {renderInline(task ? task[2] : item, workspaceRoot)}
            {done ? <span className="sr-only"> (done)</span> : null}
          </span>
        </div>,
      );
      continue;
    }
    if (!trimmed) { blocks.push(<div key={i} className="wb-md-gap" />); continue; }
    blocks.push(
      <div key={i} className="wb-md-p">
        {renderInline(line, workspaceRoot)}
      </div>,
    );
  }
  return <div className="wb-md">{blocks}</div>;
}
