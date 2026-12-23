import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import type { Suggestion } from "./suggestions/engine";
import "./AutocompleteBar.css";

interface Props {
  visible: boolean;
  suggestions: Suggestion[];
  selectedIndex: number;
  position: { x: number; y: number } | null;
  onSelect: (index: number) => void;
}

const EDGE = 8;
const GAP = 4;
/** Height of one terminal row, used when flipping above the cursor line. */
const ROW_ALLOWANCE = 22;

/**
 * The single terminal suggestion dropdown (one engine, several providers).
 * It never takes focus: Tab, arrows and Escape stay with the terminal.
 */
export function AutocompleteBar({ visible, suggestions, selectedIndex, position, onSelect }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!visible || !position || !ref.current) { setPlaced(null); return; }
    const { width, height } = ref.current.getBoundingClientRect();
    const left = Math.max(EDGE, Math.min(position.x, window.innerWidth - width - EDGE));
    const below = position.y + GAP;
    const top = below + height > window.innerHeight - EDGE
      ? Math.max(EDGE, position.y - ROW_ALLOWANCE - GAP - height)
      : below;
    setPlaced((prev) => prev && prev.left === left && prev.top === top ? prev : { left, top });
  }, [visible, position, suggestions]);

  if (!visible || !position || suggestions.length === 0) return null;

  return (
    <div
      ref={ref}
      className="term-suggest"
      role="listbox"
      aria-label="Command suggestions"
      style={{ left: placed?.left ?? position.x, top: placed?.top ?? position.y + GAP, visibility: placed ? "visible" : "hidden" }}
    >
      {suggestions.map((s, i) => (
        <button
          key={`${s.source}:${s.command}`}
          type="button"
          role="option"
          aria-selected={i === selectedIndex}
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onSelect(i)}
          className={cn("term-suggest__row", i === selectedIndex && "is-selected")}
        >
          <span className="term-suggest__command"><span className="term-suggest__typed">{s.highlight}</span>{s.rest}</span>
          {s.source === "saved"
            ? <span className="term-suggest__detail"><span className="term-suggest__tag">Saved</span>{s.detail}</span>
            : s.detail ? <span className="term-suggest__detail">{s.detail}</span> : null}
        </button>
      ))}
      <div className="term-suggest__hint">Tab to insert · ↑↓ to choose · Esc to dismiss</div>
    </div>
  );
}
