# Clipboard history encryption at rest: native evidence

Sandbox only (`/private/tmp/glyph-dev-sandbox`), synthetic records. The
installed HUSK app, its data directory and the real Keychain were not touched:
a listing of `~/Library/Application Support/com.akikp.husk` taken before the
run was identical afterwards.

## Design

- `src-tauri/src/clipboard_vault.rs`: AES-256-GCM (ring, already in the tree
  through russh). File `<app local data>/clipboard-history.v1.enc`:
  `GCV1` + 12-byte random nonce + ciphertext and tag, AAD
  `husk.clipboard-history.v1`, written atomically (tmp + rename), mode 0600.
- Key: 32 random bytes in the OS credential store through the existing
  `secrets::entry` (service `husk.clipboard-history`, account `key-v1`; the
  dev profile and sandbox get their usual prefixed namespaces). Never written
  beside the file, never sent to the frontend or logged.
- `src/clipboard/store.ts`: the vault opens only when needed (Saved mode, or
  plaintext left by an earlier version). Saved / This launch / Off, private
  markers and the secret-pattern exclusions are unchanged.
- Fail closed: if the store is unavailable, nothing is written to disk;
  copies are kept for this launch; Settings says why and offers Try again.
  A file whose key is missing is kept, not read, and never re-keyed.

## Migration

Plaintext `husk:clipboard-history` (localStorage) is merged into the vault by
id, the file is read back and must equal what was written, and every legacy
item must be present; only then is the plaintext key removed. Any failure
keeps the plaintext and says so. Re-running is harmless (merge by id), which
covers an interruption between writing the vault and removing the plaintext.

## Native results

| # | Scenario | Result |
|---|---|---|
| 01 | Sandbox HOME has no keychain (real platform failure) | Unavailable, reason shown, 5 plaintext items kept and counted, no file, no key |
| 02 | Stand-in keystore, 5 synthetic legacy records | Migrated; plaintext key removed; Settings "encrypted", 5 items |
| — | Independent check | File decrypted outside the app with CryptoKit: 5/5 records identical (id, text, createdAt); no plaintext in the file; none left in WebKit's sqlite, WAL or shm |
| 03 | Clipboard panel | All 5 migrated items listed |
| — | Relaunch | Still 5 unique items (idempotent) |
| 04 | Key removed, relaunch | Unavailable; file byte-identical (sha1 checked); no new key created |
| 05 | Key restored, Try again | Recovered all 5 without restart |

## Platform limitations

- macOS: Keychain (login keychain, not synced). Dev builds are ad-hoc signed,
  so a new build may trigger a Keychain access prompt; while one is waiting
  the vault reports unavailable after 20 s. A locked or denied Keychain makes
  Saved history unavailable until Try again succeeds.
- Windows: Credential Manager through the same `keyring` path. Not verified
  natively (no Windows machine in this environment).
- Linux: unavailable by design. Glyph's Linux credential fallback is a file in
  the same data directory, which would put the key beside the records. Saved
  behaves like This launch and says so; older plaintext stays until the user
  clears it. A Secret Service integration is a future requirement.
- Restoring a machine without its keychain leaves an unreadable file; Glyph
  keeps it and Clear clipboard history deletes it without reading it.
- Protects history at rest (file copies, backups). It does not protect against
  software running as the user, which can ask the Keychain like Glyph does;
  history is decrypted in memory while Glyph runs.
- Removing the plaintext uses `localStorage.removeItem`; WebKit overwrote it
  in this run, but SQLite does not guarantee secure erasure.
- Pre-existing: the clipboard panel's "Clear all" has no confirmation (Settings
  does). Recorded for the Astra audit, not changed here.
