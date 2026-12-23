import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useClipHistory } from "./store";
import { CLEAR_CLIPBOARD_QUESTION, useClearClipboardConfirm } from "./clearConfirm";
import { toast } from "../toast";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { HugeiconsIcon } from "@hugeicons/react";
import { ClipboardIcon, Delete02Icon } from "@hugeicons/core-free-icons";

/** Clipboard history as a toolbar dropdown (husk v1 style) instead of a modal. */
export function ClipboardDropdown() {
  const history = useClipHistory();
  const clear = useClearClipboardConfirm();
  const copy = (t: string) => {
    void writeText(t);
    toast({ title: "Copied to clipboard", variant: "info" });
  };

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Clipboard history"
          title="Clipboard history"
          className="panel-header-action"
        >
          <HugeiconsIcon icon={ClipboardIcon} size={16} strokeWidth={1.75} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex h-9 items-center justify-between border-b border-border/60 px-3">
          <span className="text-xs font-medium text-foreground">Clipboard history</span>
          <button
            type="button"
            title="Clear clipboard history"
            aria-label="Clear clipboard history"
            onClick={clear.ask}
            disabled={history.length === 0}
            className="panel-header-action"
          >
            <HugeiconsIcon icon={Delete02Icon} size={16} strokeWidth={1.75} />
          </button>
        </div>
        {clear.confirming && (
          <div role="alertdialog" aria-label="Clear clipboard history" className="border-b border-border/60 px-3 py-2 text-[11.5px] text-muted-foreground">
            <p>{CLEAR_CLIPBOARD_QUESTION}</p>
            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className="panel-header-action" onClick={clear.cancel} autoFocus>Cancel</button>
              <button type="button" className="panel-header-action text-destructive" onClick={clear.confirm}>Clear history</button>
            </div>
          </div>
        )}
        <div className="max-h-72 overflow-y-auto p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {history.length === 0 ? (
            <p className="px-2 py-6 text-center text-[11.5px] text-muted-foreground">
              Nothing captured yet. Copy something and it'll show up here.
            </p>
          ) : (
            history.map((it) => (
              <button
                key={it.id}
                type="button"
                title="Copy"
                onClick={() => copy(it.text)}
                className="block w-full truncate rounded px-2 py-1.5 text-left font-mono text-[11.5px] text-foreground transition-colors hover:bg-muted"
              >
                {it.text.length > 140 ? `${it.text.slice(0, 140)}…` : it.text}
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
