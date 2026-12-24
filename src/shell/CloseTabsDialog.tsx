import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { useCloseConfirmation, type CloseWorkItem } from "./bulkClose";
import "./QuitConfirmDialog.css";

const GROUPS: { title: string; match: (item: CloseWorkItem) => boolean }[] = [
  { title: "On this computer", match: (item) => !item.closedEarlier && (item.kind === "agent" || item.kind === "command") },
  { title: "Connected to remote hosts", match: (item) => !item.closedEarlier && (item.kind === "remote-connection" || item.kind === "remote-command") },
  { title: "Closed earlier, still running", match: (item) => !!item.closedEarlier },
];
const KIND_LABEL: Record<CloseWorkItem["kind"], string> = {
  agent: "Coding agent", command: "Command", "remote-connection": "Remote connection", "remote-command": "Remote command",
};
const count = (n: number, one: string, many: string) => n === 1 ? `1 ${one}` : `${n} ${many}`;
const NOUNS: [CloseWorkItem["kind"], string, string][] = [
  ["agent", "coding agent", "coding agents"], ["command", "command", "commands"],
  ["remote-connection", "remote connection", "remote connections"], ["remote-command", "remote command", "remote commands"],
];
/** "1 coding agent and 2 commands": what is running, by kind. */
function describe(items: readonly CloseWorkItem[]): string {
  const parts = NOUNS.flatMap(([kind, one, many]) => {
    const n = items.filter((item) => item.kind === kind).length;
    return n ? [count(n, one, many)] : [];
  });
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : parts[0] ?? "";
}

/** Asked before closing several terminals when any of them runs observed work.
 *  Keep tabs open is the default (focused, Esc and outside click). */
export function CloseTabsDialog() {
  const pending = useCloseConfirmation();
  if (!pending) return null;
  const { items, kept, ended, window, resolve } = pending;
  const terminals = count(pending.count, "terminal", "terminals");
  const runningItems = items.filter((item) => !item.closedEarlier);
  const earlierItems = items.filter((item) => item.closedEarlier);
  const running = runningItems.length;
  const one = pending.count === 1;
  const policy = window === null ? `Closing ends ${one ? "its shell" : "their shells"}.`
    : ended === 0 ? `${one ? "Its shell keeps" : "Their shells keep"} running for ${window} after closing; Cmd/Ctrl+Shift+T reopens ${one ? "it" : "them"}.`
      : `Glyph keeps ${kept} closed terminals running for ${window}; the shells of the other ${ended} end now.`;
  const summary = [
    running ? `${describe(runningItems)} ${running === 1 ? "is" : "are"} still running in ${one ? "it" : "them"}.` : "",
    policy,
    earlierItems.length ? `${describe(earlierItems)} in terminals closed earlier would end too.` : "",
  ].filter(Boolean).join(" ");
  return <AlertDialog open onOpenChange={(open) => { if (!open) resolve(false); }}>
    <AlertDialogContent className="quit-confirm close-tabs-confirm" onEscapeKeyDown={() => resolve(false)}>
      <AlertDialogHeader>
        <AlertDialogTitle>{running ? `Close ${terminals} while work is running?` : `Close ${terminals}?`}</AlertDialogTitle>
        <AlertDialogDescription>{summary}</AlertDialogDescription>
      </AlertDialogHeader>
      <div className="quit-confirm__groups">
        {GROUPS.map((group) => {
          const entries = items.filter(group.match);
          return entries.length ? <section key={group.title} aria-label={group.title}>
            <h3>{group.title}</h3>
            <ul>{entries.map((item) => <li key={item.id} data-kind={item.kind}>
              <span className="quit-confirm__kind">{KIND_LABEL[item.kind]} · {item.tab}</span>
              <code className="quit-confirm__title">{item.title}</code>
              <span className="quit-confirm__effect">{item.effect}</span>
            </li>)}</ul>
          </section> : null;
        })}
      </div>
      <AlertDialogFooter>
        <AlertDialogCancel autoFocus onClick={() => resolve(false)}>Keep tabs open</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onClick={() => resolve(true)}>Close {terminals}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
