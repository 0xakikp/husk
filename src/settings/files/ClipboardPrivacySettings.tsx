import { useState } from "react";
import { CfgAct, CfgComment, CfgEnum, CfgRow } from "../config/controls";
import { setPrefs, usePrefs, type ClipboardHistoryMode } from "../preferences";
import { clearClips, hydrateClipVault, removeClips, savedClipCount, sensitiveClips, useClipHistory, useClipVault } from "../../clipboard/store";

/** Show enough to recognise an entry without displaying the secret itself. */
function mask(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= 8 ? "••••••••" : `${line.slice(0, 4)}••••••••${line.slice(-2)}`;
}

export function ClipboardPrivacySettings() {
  const p = usePrefs();
  const live = useClipHistory();
  const vault = useClipVault();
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

    <CfgRow name="clipboardStorage" searchId="clipboardStorage"
      comment={vault.phase === "unavailable"
        ? `Saved history is not available: ${vault.reason ?? "secure storage could not be used."} Nothing is written to disk unencrypted; items copied now are kept for this launch only.`
        : vault.phase === "loading"
          ? "Opening encrypted clipboard history…"
          : "Saved history is encrypted on this device. Its key is kept in the system keychain, never beside the history."}>
      {vault.phase === "unavailable" && <CfgAct onClick={() => { setStatus(""); void hydrateClipVault(); }}>Try again</CfgAct>}
    </CfgRow>
    {vault.legacyCount > 0 && <CfgComment>
      <span>{vault.legacyCount} item{vault.legacyCount === 1 ? "" : "s"} saved by an earlier version {vault.legacyCount === 1 ? "is" : "are"} still unencrypted and will be moved into encrypted storage when it is available. Clear clipboard history removes {vault.legacyCount === 1 ? "it" : "them"} now.</span>
    </CfgComment>}
    {vault.problem && <CfgComment><span role="alert">{vault.problem}</span></CfgComment>}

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
              <CfgAct danger onClick={() => { void removeClips([item.id]).then(() => setStatus("Removed 1 item.")); }}>Remove</CfgAct>
            </li>
          ))}
        </ul>
      </CfgComment>
      <CfgRow name="removeSensitiveClipboardItems" comment="Removes only the items listed above, from this launch and from disk.">
        <CfgAct danger onClick={() => {
          const count = sensitive.length;
          setReviewing(false);
          void removeClips(sensitive.map((item) => item.id)).then(() => setStatus(`Removed ${count} item${count === 1 ? "" : "s"}.`));
        }}>Remove all listed</CfgAct>
      </CfgRow>
    </>}

    <CfgRow name="clearClipboardHistory" searchId="clearClipboardHistory"
      comment={confirmClear
        ? "Clear clipboard history from this launch and from disk? This cannot be undone. Your system clipboard is not changed."
        : vault.locked
          ? `Encrypted history on this device cannot be opened right now${saved ? `, plus ${saved} older unencrypted item${saved === 1 ? "" : "s"}` : ""}. Clearing deletes it without reading it.`
          : `${saved} item${saved === 1 ? "" : "s"} saved on this device.`}>
      {confirmClear ? <>
        <CfgAct danger onClick={() => { setConfirmClear(false); setReviewing(false); void clearClips().then(() => setStatus("Clipboard history cleared.")); }}>Confirm clear history</CfgAct>{" "}
        <CfgAct onClick={() => setConfirmClear(false)}>Cancel</CfgAct>
      </> : <CfgAct danger disabled={saved === 0 && live.length === 0 && !vault.locked} onClick={() => { setConfirmClear(true); setStatus(""); }}>Clear clipboard history</CfgAct>}
    </CfgRow>
    {status && <CfgComment><span role="status">{status}</span></CfgComment>}
  </>;
}
