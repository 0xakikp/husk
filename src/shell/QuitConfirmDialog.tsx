import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { useQuitConfirmation, type QuitWorkItem } from "./quitGuard";
import "./QuitConfirmDialog.css";

const GROUPS: { title: string; kinds: QuitWorkItem["kind"][] }[] = [
  { title: "Unsaved files", kinds: ["unsaved"] },
  { title: "On this computer", kinds: ["agent", "command", "job", "ai"] },
  { title: "Connected to remote hosts", kinds: ["remote-connection", "remote-command"] },
];
const KIND_LABEL: Record<QuitWorkItem["kind"], string> = {
  agent: "Coding agent", command: "Command", job: "Background job", ai: "Ask Glyph",
  "remote-connection": "Remote connection", "remote-command": "Remote command", unsaved: "Unsaved file",
};

/** Keep working is the default (focused, Esc and outside click). */
export function QuitConfirmDialog() {
  const pending = useQuitConfirmation();
  if (!pending) return null;
  const { items, resolve } = pending;
  const unsaved = items.filter((item) => item.kind === "unsaved").length;
  const running = items.length - unsaved;
  const summary = [
    unsaved ? `${unsaved === 1 ? "1 file has" : `${unsaved} files have`} unsaved changes.` : "",
    running ? `${running === 1 ? "1 item is" : `${running} items are`} still running.` : "",
  ].filter(Boolean).join(" ");
  return <AlertDialog open onOpenChange={(open) => { if (!open) resolve(false); }}>
    <AlertDialogContent className="quit-confirm" onEscapeKeyDown={() => resolve(false)}>
      <AlertDialogHeader>
        <AlertDialogTitle>{running ? "Quit Glyph while work is running?" : "Quit Glyph without saving?"}</AlertDialogTitle>
        <AlertDialogDescription>
          {summary} {running ? "Quitting ends local work and closes remote connections." : "Keep working to save them first."}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <div className="quit-confirm__groups">
        {GROUPS.map((group) => {
          const entries = items.filter((item) => group.kinds.includes(item.kind));
          return entries.length ? <section key={group.title} aria-label={group.title}>
            <h3>{group.title}</h3>
            <ul>{entries.map((item) => <li key={item.id} data-kind={item.kind}>
              {item.kind !== "unsaved" && <span className="quit-confirm__kind">{KIND_LABEL[item.kind]}{item.retained ? " · closed terminal" : ""}</span>}
              <code className="quit-confirm__title">{item.title}</code>
              <span className="quit-confirm__effect">{item.effect}</span>
            </li>)}</ul>
          </section> : null;
        })}
      </div>
      <AlertDialogFooter>
        <AlertDialogCancel autoFocus onClick={() => resolve(false)}>Keep working</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onClick={() => resolve(true)}>Quit anyway</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
