const SHORTCUTS = [
  { keys: "⌘/Ctrl K", desc: "Command palette" },
  { keys: "⌘/Ctrl K → files:", desc: "Search workspace filenames" },
  { keys: "⌘/Ctrl K → content:", desc: "Search workspace contents" },
  { keys: "⌘/Ctrl K → tabs:", desc: "Search open tabs by name, folder, branch or host" },
  { keys: "⌘/Ctrl Shift A", desc: "Show all tabs: search and switch open tabs (Tab Navigator)" },
  { keys: "⌘/Ctrl Shift L", desc: "Toggle AI composer" },
  { keys: "⌘/Ctrl Shift Enter", desc: "Focus Mode: only the terminals, splits kept; again to exit (Escape stays with the terminal)" },
  { keys: "↑ ↓ ← → / Home / End", desc: "Navigate Files (tree focused)" },
  { keys: "F2 / Shift F10", desc: "Rename / context menu (Files focused)" },
  { keys: "⌘/Ctrl F", desc: "Find in terminal" },
  { keys: "F6", desc: "Focus output navigation (or selected text actions)" },
  { keys: "↑ ↓ / Page Up / Page Down / Home / End", desc: "Scroll retained output (navigation focused; Preview mode previews)" },
  { keys: "Alt/Option + drag", desc: "Preview output before jumping; pull left for precision" },
  { keys: "Enter / Esc", desc: "Jump / cancel output preview (navigation focused)" },
  { keys: "⌘/Ctrl +  /  −  /  0", desc: "Zoom in / out / reset" },
  { keys: "⌘/Ctrl S", desc: "Save file (editor)" },
  { keys: "⌘/Ctrl T", desc: "New terminal tab" },
  { keys: "⌘/Ctrl Shift W", desc: "Close terminal tab" },
  { keys: "⌘ Shift T (macOS) · Ctrl Shift T", desc: "Reopen closed terminal (focuses the terminal when none)" },
  { keys: "Ctrl Tab", desc: "Next tab, in the order the tab bar shows" },
  { keys: "Ctrl Shift Tab", desc: "Previous tab" },
  { keys: "⌘/Ctrl 1–9", desc: "Go to the first to ninth tab in the tab bar" },
  { keys: "⌘/Ctrl L", desc: "Preview: address field (not while the page has the keyboard)" },
  { keys: "⌘/Ctrl R · F5", desc: "Preview: reload (not while the page has the keyboard)" },
  { keys: "⌘ . (macOS)", desc: "Preview: stop loading (not while the page has the keyboard)" },
  { keys: "⌘ [  ⌘ ] (macOS) · Alt ←  Alt →", desc: "Preview: back / forward (not while the page has the keyboard)" },
  { keys: "Enter / Shift+Enter", desc: "Next / previous terminal match" },
  { keys: "Esc", desc: "Close dialogs / search" },
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Keyboard shortcuts" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span>Keyboard shortcuts</span>
          <button type="button" className="ai-icon" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="modal-body">
          {SHORTCUTS.map((s) => (
            <div key={s.desc} className="sc-shortcut">
              <span>{s.desc}</span>
              <kbd className="sc-kbd">{s.keys}</kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
