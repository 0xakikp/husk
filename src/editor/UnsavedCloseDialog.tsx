import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { UNSAVED_DETAIL, useUnsavedClose } from "./closeGuard";
import "./UnsavedCloseDialog.css";

const display = (text: string) => text.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** Save is focused, as in other editors; Esc and an outside click cancel. Nothing is lost unless the person chooses Don't save. */
export function UnsavedCloseDialog() {
  const pending = useUnsavedClose();
  if (!pending) return null;
  const { files, resolve } = pending;
  const one = files.length === 1 ? files[0] : null;
  return <AlertDialog open onOpenChange={(open) => { if (!open) resolve("cancel"); }}>
    <AlertDialogContent className="unsaved-close" onEscapeKeyDown={() => resolve("cancel")}>
      <AlertDialogHeader>
        <AlertDialogTitle>{one ? `Save changes to ${display(one.name)}?` : `Save changes to ${files.length} files?`}</AlertDialogTitle>
        <AlertDialogDescription>
          {one ? `${UNSAVED_DETAIL[one.state]} If you don't save, the changes are lost.` : "If you don't save, their changes are lost."}
        </AlertDialogDescription>
      </AlertDialogHeader>
      {!one && <ul className="unsaved-close__files" aria-label="Files with unsaved changes">{files.map((file) => <li key={file.path}>
        <code title={display(file.path)}>{display(file.name)}</code>
        <span>{UNSAVED_DETAIL[file.state]}</span>
      </li>)}</ul>}
      <AlertDialogFooter>
        <AlertDialogCancel onClick={() => resolve("cancel")}>Cancel</AlertDialogCancel>
        <AlertDialogAction className="unsaved-close__discard" onClick={() => resolve("discard")}>Don't save</AlertDialogAction>
        <AlertDialogAction className="unsaved-close__save" autoFocus onClick={() => resolve("save")}>Save</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
