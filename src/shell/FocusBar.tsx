import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowDown01Icon, ArrowShrink02Icon, ComputerTerminal02Icon, DatabaseIcon, Settings01Icon } from "@hugeicons/core-free-icons";
import { IS_MAC, USE_CUSTOM_WINDOW_CONTROLS } from "@/lib/platform";
import { BRAND } from "../brand/brand";
import { GlyphMark } from "../brand/GlyphLogo";
import { ExplorerEntryIcon } from "../explorer/ExplorerEntryIcon";
import { WindowControls } from "./AppHeader";
import { focusShortcutAria, focusShortcutLabel } from "./focusMode";
import { TAB_INDICATOR_WORDS, type TabIndicator } from "./tabIndicators";
import "./FocusBar.css";

/**
 * Focus Mode's one row (FOCUS_MODE.md §6). It sits on the terminal canvas
 * with no fill or rule of its own. In it:
 *
 * - the **Focus Capsule**: a floating pill at the window's centre that names
 *   the active tab, its panes and whether a command is running, and opens the
 *   Tab Navigator. It is always shown while Focus is on;
 * - any waiting review, and a minimal Exit Focus, at the far end, with the
 *   window controls on Windows and Linux.
 *
 * Nothing in the row moves or changes size while Focus is on, so the capsule
 * never resizes a terminal.
 */
export type FocusBarTarget = {
  kind: "term" | "file" | "ai" | "settings" | "other";
  title: string;
  /** Panes in the active terminal tab. */
  panes?: number;
  /** A file tab's name, for its type icon. */
  fileName?: string;
  /** A terminal tab with a pane in an observed remote shell, and the hosts it
   *  reported, named as the tab names them. */
  remoteHosts?: readonly string[];
  /** What the tab strip's dot would say: a running command or unsaved text. */
  indicator?: TabIndicator;
};

export function FocusBar({ target, navigatorOpen = false, onOpenNavigator, onExit, reviewCount = 0, onReview }: {
  target: FocusBarTarget;
  /** The Tab Navigator is open, dropped from the capsule. */
  navigatorOpen?: boolean;
  onOpenNavigator?: () => void;
  onExit?: () => void;
  reviewCount?: number;
  onReview?: () => void;
}) {
  const panes = target.kind === "term" && (target.panes ?? 1) > 1 ? target.panes! : 0;
  const remote = target.kind === "term" && target.remoteHosts
    ? target.remoteHosts.length ? `remote: ${target.remoteHosts.join(", ")}` : "remote" : "";
  const name = [target.title, panes ? `${panes} panes` : "", remote, target.indicator ? TAB_INDICATOR_WORDS[target.indicator] : ""]
    .filter(Boolean).join(", ");
  const chord = IS_MAC ? "⌘⇧A" : "Ctrl+Shift+A";

  return (
    <div className="glyph-focus-bar" data-tauri-drag-region="" role="group" aria-label="Focus Mode">
      <button
        type="button"
        className="glyph-focus-capsule"
        aria-label={`${name}. Show all tabs`}
        aria-haspopup="dialog"
        aria-expanded={navigatorOpen}
        aria-keyshortcuts={IS_MAC ? "Meta+Shift+A" : "Control+Shift+A"}
        // The whole title, for a long one the capsule shortens.
        title={`${target.title}\nShow all tabs (${chord})`}
        onClick={onOpenNavigator}
      >
        <span className="glyph-focus-identity" data-hue={targetHue(target)} aria-hidden="true">
          <TargetIcon target={target} />
          {target.indicator ? <span className="glyph-focus-state" data-state={target.indicator} /> : null}
        </span>
        <span className="glyph-focus-title">{target.title}</span>
        {panes ? <span className="glyph-focus-panes" aria-hidden="true">{panes} panes</span> : null}
        <HugeiconsIcon icon={ArrowDown01Icon} size={12} strokeWidth={1.75} className="glyph-focus-chevron" aria-hidden="true" />
      </button>
      <FocusEnd onExit={onExit} reviewCount={reviewCount} onReview={onReview} />
    </div>
  );
}

/* A waiting review stays in sight: choosing it ends Focus and shows Ask
   Glyph, where the review is. It never approves anything. On Windows and
   Linux the window controls live here, with the title bar's other duty. */
function FocusEnd({ onExit, reviewCount = 0, onReview }: {
  onExit?: () => void;
  reviewCount?: number;
  onReview?: () => void;
}) {
  return (
    <div className="glyph-focus-end" data-tauri-drag-region="">
      {reviewCount > 0 && onReview && (
        <button
          type="button"
          className="glyph-focus-review"
          aria-label={`Needs you: ${reviewCount} pending review${reviewCount === 1 ? "" : "s"}. Exit Focus and open ${BRAND.ask}`}
          title={`Exit Focus and review in ${BRAND.ask}`}
          onClick={onReview}
        >
          <span className="glyph-focus-review-dot" aria-hidden="true" />
          {reviewCount}
        </button>
      )}
      <button
        type="button"
        className="glyph-focus-exit"
        aria-label="Exit Focus Mode"
        aria-keyshortcuts={focusShortcutAria(IS_MAC)}
        title={`Exit Focus Mode (${focusShortcutLabel(IS_MAC)})`}
        onClick={onExit}
      >
        <HugeiconsIcon icon={ArrowShrink02Icon} size={15} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {USE_CUSTOM_WINDOW_CONTROLS && <WindowControls />}
    </div>
  );
}

/* The active tab's own icon and hue, as its chip shows them (TabBar.css):
   a file's type in blue, Ask Glyph's mark in mint, a remote shell's Remotes
   icon in cyan, terminals and Settings in slate. */
function targetHue(target: FocusBarTarget): "files" | "glyph" | "connect" | undefined {
  if (target.kind === "file" && target.fileName) return "files";
  if (target.kind === "ai") return "glyph";
  return target.kind === "term" && target.remoteHosts ? "connect" : undefined;
}

function TargetIcon({ target }: { target: FocusBarTarget }) {
  if (target.kind === "file" && target.fileName) {
    return <ExplorerEntryIcon name={target.fileName} size={14} className="glyph-focus-icon" />;
  }
  if (target.kind === "ai") return <GlyphMark size={14} className="glyph-focus-icon" />;
  const icon = target.kind === "settings" ? Settings01Icon
    : target.kind === "term" ? target.remoteHosts ? DatabaseIcon : ComputerTerminal02Icon : null;
  return icon ? <HugeiconsIcon icon={icon} size={14} strokeWidth={1.75} className="glyph-focus-icon" /> : null;
}
