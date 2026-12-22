import { useState } from "react";
import { CfgAct, CfgComment, CfgEnum, CfgRow } from "../config/controls";
import { setPrefs, usePrefs, type ClipboardHistoryMode } from "../preferences";
import { clearClips, removeClips, savedClipCount, sensitiveClips, useClipHistory } from "../../clipboard/store";

/** Show enough to recognise an entry without displaying the secret itself. */
function mask(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= 8 ? "••••••••" : `${line.slice(0, 4)}••••••••${line.slice(-2)}`;
}

export function ClipboardPrivacySettings() {
  const p = usePrefs();
  const live = useClipHistory();
  const [reviewing, setReviewing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [status, setStatus] = useState("");
  // Re-read on every render so counts follow the live history and removals.
  void live;
  const saved = savedClipCount();
  const sensitive = sensitiveClips();

  return <>
    <CfgRow name="clipboardHistory" searchId="clipboardHistory"
      comment="Glyph keeps text you copy so you can paste it again from ⌘⇧V or the palette. It skips anything a password manager marks private and values that look like keys or tokens, but no detector recognises every secret. This launch only keeps nothing on disk; Off stops reading the clipboard. Changing this never deletes what is already saved.">
      <CfgEnum<ClipboardHistoryMode>
        value={p.clipboardHistory}
        onChange={(clipboardHistory) => { setPrefs({ clipboardHistory }); setStatus(""); }}
        options={[{ value: "saved", label: "Saved" }, { value: "session", label: "This launch" }, { value: "off", label: "Off" }]}
      />
    </CfgRow>

    <CfgRow name="sensitiveClipboardItems" searchId="sensitiveClipboardItems"
      comment={sensitive.length
        ? `${sensitive.length} stored item${sensitive.length === 1 ? "" : "s"} look${sensitive.length === 1 ? "s" : ""} like a key, token or password. Review them, then remove the ones you choose.`
        : "No stored items match a known secret pattern. That is not proof that none are sensitive."}>
      {sensitive.length > 0 && (reviewing
        ? <CfgAct onClick={() => setReviewing(false)}>Hide</CfgAct>
        : <CfgAct onClick={() => { setReviewing(true); setStatus(""); }}>Review</CfgAct>)}
    </CfgRow>
    {reviewing && sensitive.length > 0 && <>
      <CfgComment>
        <ul className="cfg-clip-review" aria-label="Clipboard items that look sensitive">
          {sensitive.map((item) => (
            <li key={item.id}>
              <code>{mask(item.text)}</code>{" "}
              <span>{new Date(item.createdAt).toLocaleString()}</span>{" "}
              <CfgAct danger onClick={() => { removeClips([item.id]); setStatus("Removed 1 item."); }}>Remove</CfgAct>
            </li>
          ))}
        </ul>
      </CfgComment>
      <CfgRow name="removeSensitiveClipboardItems" comment="Removes only the items listed above, from this launch and from disk.">
        <CfgAct danger onClick={() => {
          const count = sensitive.length;
          removeClips(sensitive.map((item) => item.id));
          setReviewing(false);
          setStatus(`Removed ${count} item${count === 1 ? "" : "s"}.`);
        }}>Remove all listed</CfgAct>
      </CfgRow>
    </>}

    <CfgRow name="clearClipboardHistory" searchId="clearClipboardHistory"
      comment={confirmClear
        ? "Clear clipboard history from this launch and from disk? This cannot be undone. Your system clipboard is not changed."
        : `${saved} item${saved === 1 ? "" : "s"} saved on this device.`}>
      {confirmClear ? <>
        <CfgAct danger onClick={() => { clearClips(); setConfirmClear(false); setReviewing(false); setStatus("Clipboard history cleared."); }}>Confirm clear history</CfgAct>{" "}
        <CfgAct onClick={() => setConfirmClear(false)}>Cancel</CfgAct>
      </> : <CfgAct danger disabled={saved === 0 && live.length === 0} onClick={() => { setConfirmClear(true); setStatus(""); }}>Clear clipboard history</CfgAct>}
    </CfgRow>
    {status && <CfgComment><span role="status">{status}</span></CfgComment>}
  </>;
}
