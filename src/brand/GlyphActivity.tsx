import { GLYPH_SYMBOL_PATHS } from "./GlyphLogo";
import type { AskActivityState } from "@/ai/askActivity";
import "./GlyphActivity.css";

/**
 * The Direction F mark as Ask Glyph's activity notation (CORE native `Fold`).
 * Decorative: the accompanying text label is always the accessible state.
 * Motion runs only for live lifecycle states and stops with them; reduced
 * motion and the app motion preference leave a static mark.
 */
export function GlyphActivity({ state = "idle", size = 17, className }: { state?: AskActivityState; size?: number; className?: string }) {
  return (
    <span className={className ? `glyph-activity ${className}` : "glyph-activity"} data-state={state} aria-hidden="true">
      <svg viewBox="0 0 100 100" width={size} height={size} fill="currentColor" focusable="false">
        {GLYPH_SYMBOL_PATHS.map((d) => <path key={d} d={d} />)}
      </svg>
    </span>
  );
}
