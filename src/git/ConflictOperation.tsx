import { useState } from "react";
import { OPERATION_NAME, type ConflictOperation } from "./conflicts";

/** The stopped operation behind the conflicts, with an abort the person
 *  confirms (PHASE10B §5). A patch series from `git am` is named but left to
 *  the terminal. */
export function ConflictOperationBar({ operation, disabled, onAbort }: {
  operation: ConflictOperation; disabled: boolean; onAbort: () => Promise<void>;
}) {
  const [confirming, setConfirming] = useState(false);
  const name = OPERATION_NAME[operation];
  if (operation === "am") {
    return <p className="git-operation-note">Git stopped applying a patch series on these conflicts. Continue or abort it in the terminal with <code>git am --continue</code> or <code>git am --abort</code>.</p>;
  }
  return <div className="git-operation-note" role="group" aria-label={`Stopped ${name}`}>
    <p className="git-operation-line"><span>A {name} stopped on these conflicts.</span>{!confirming && <button type="button" className="git-text-button" disabled={disabled} onClick={() => setConfirming(true)}>Abort {name}…</button>}</p>
    {confirming && <>
      <p>Git returns the branch and files to how they were before the {name} started, and the resolutions made so far are discarded. Glyph takes a checkpoint first, so they can be restored from Checkpoints.</p>
      <div className="git-operation-confirm">
        <button type="button" className="git-button" disabled={disabled} onClick={() => { setConfirming(false); void onAbort(); }}>Abort {name}</button>
        <button type="button" className="git-button" onClick={() => setConfirming(false)}>Keep resolving</button>
      </div>
    </>}
  </div>;
}
