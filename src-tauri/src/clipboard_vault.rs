//! Clipboard history at rest (Phase 08B).
//!
//! Saved clipboard history is sealed with AES-256-GCM in one file in the app's
//! local data directory. The 256-bit key lives only in the OS credential store
//! (macOS Keychain, Windows Credential Manager) through the same `secrets`
//! entry used for every other credential, so the dev profile and the sandbox
//! get their own namespaces and never touch the installed app's key. The key
//! is never written next to the records, returned to the frontend or logged.
//!
//! When secure storage is unavailable (Linux, where `secrets` is a 0600 file
//! in the same data directory; a locked or denied Keychain; a missing key for
//! an existing file) the vault reports `available: false` and refuses to read
//! or write. It never falls back to plaintext, and it never deletes a file it
//! cannot decrypt. The frontend keeps this launch's items in memory only.

use std::path::PathBuf;
use std::time::Duration;

use ring::aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM, NONCE_LEN};
use ring::rand::{SecureRandom, SystemRandom};
use serde::Serialize;
use tauri::{AppHandle, Manager};

const MAGIC: &[u8; 4] = b"GCV1";
const AAD: &[u8] = b"husk.clipboard-history.v1";
const FILE: &str = "clipboard-history.v1.enc";
#[cfg(not(target_os = "linux"))]
const SERVICE: &str = "husk.clipboard-history";
#[cfg(not(target_os = "linux"))]
const ACCOUNT: &str = "key-v1";
/// A Keychain permission prompt can block a credential call until the user
/// answers. Waiting forever would freeze history; give up and report instead.
const KEY_TIMEOUT: Duration = Duration::from_secs(20);

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VaultStatus {
    pub available: bool,
    /// Why encrypted history cannot be used; shown to the user as is.
    pub reason: Option<String>,
    /// Whether an encrypted history file exists.
    pub exists: bool,
}

// ── Sealing (pure, tested) ──────────────────────────────────────────────

/// MAGIC | nonce (12) | ciphertext + tag.
pub fn seal(key: &[u8; 32], nonce: [u8; NONCE_LEN], plaintext: &[u8]) -> Result<Vec<u8>, String> {
    let key = LessSafeKey::new(UnboundKey::new(&AES_256_GCM, key).map_err(|_| "invalid key")?);
    let mut buffer = plaintext.to_vec();
    key.seal_in_place_append_tag(Nonce::assume_unique_for_key(nonce), Aad::from(AAD), &mut buffer)
        .map_err(|_| "encryption failed")?;
    let mut out = Vec::with_capacity(MAGIC.len() + NONCE_LEN + buffer.len());
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&nonce);
    out.extend_from_slice(&buffer);
    Ok(out)
}

pub fn open(key: &[u8; 32], sealed: &[u8]) -> Result<Vec<u8>, String> {
    if sealed.len() < MAGIC.len() + NONCE_LEN + AES_256_GCM.tag_len() || &sealed[..MAGIC.len()] != MAGIC {
        return Err("The encrypted clipboard history is not in a recognised format.".into());
    }
    let key = LessSafeKey::new(UnboundKey::new(&AES_256_GCM, key).map_err(|_| "invalid key")?);
    let mut nonce = [0u8; NONCE_LEN];
    nonce.copy_from_slice(&sealed[MAGIC.len()..MAGIC.len() + NONCE_LEN]);
    let mut buffer = sealed[MAGIC.len() + NONCE_LEN..].to_vec();
    let plain = key
        .open_in_place(Nonce::assume_unique_for_key(nonce), Aad::from(AAD), &mut buffer)
        .map_err(|_| "The encrypted clipboard history could not be decrypted with this device's key.".to_string())?;
    Ok(plain.to_vec())
}

// ── Key and file ────────────────────────────────────────────────────────

fn vault_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join(FILE))
}

#[cfg(target_os = "linux")]
fn load_key(create: bool) -> Result<[u8; 32], String> {
    if let Some(dir) = crate::dev_profile::sandbox_keystore_dir() {
        return sandbox_key(dir, create);
    }
    Err("Encrypted clipboard history needs an OS keychain, and Glyph stores Linux credentials in a file beside its data. Saved history is unavailable on Linux; use This launch or Off.".into())
}

/// Sandbox stand-in for the keychain (see dev_profile::sandbox_keystore_dir).
fn sandbox_key(dir: PathBuf, create: bool) -> Result<[u8; 32], String> {
    let path = dir.join("husk.clipboard-history.key-v1");
    match std::fs::read(&path) {
        Ok(bytes) if bytes.len() == 32 => { let mut key = [0u8; 32]; key.copy_from_slice(&bytes); Ok(key) }
        Ok(_) => Err("The sandbox clipboard key is not valid.".into()),
        Err(_) if create => {
            let mut key = [0u8; 32];
            SystemRandom::new().fill(&mut key).map_err(|_| "Could not generate a key.")?;
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            write_atomic(&path, &key)?;
            Ok(key)
        }
        Err(_) => Err("The key for the existing encrypted clipboard history is missing from the sandbox keystore. The file was kept and not read.".into()),
    }
}

#[cfg(not(target_os = "linux"))]
fn load_key(create: bool) -> Result<[u8; 32], String> {
    if let Some(dir) = crate::dev_profile::sandbox_keystore_dir() {
        return sandbox_key(dir, create);
    }
    let entry = crate::secrets::entry(SERVICE, ACCOUNT)?;
    match entry.get_secret() {
        Ok(bytes) if bytes.len() == 32 => {
            let mut key = [0u8; 32];
            key.copy_from_slice(&bytes);
            Ok(key)
        }
        Ok(_) => Err("The clipboard history key in the keychain is not valid. Saved history stays unavailable; nothing was changed.".into()),
        Err(keyring::Error::NoEntry) if create => {
            let mut key = [0u8; 32];
            SystemRandom::new().fill(&mut key).map_err(|_| "Could not generate a key.")?;
            entry.set_secret(&key).map_err(|e| format!("Could not store the clipboard history key in the keychain: {e}"))?;
            Ok(key)
        }
        Err(keyring::Error::NoEntry) => Err("The key for the existing encrypted clipboard history is missing from the keychain. The file was kept and not read.".into()),
        Err(err) => Err(format!("The keychain did not allow access: {err}")),
    }
}

/// Run a credential call off the async runtime, with a timeout.
async fn key_with_timeout(create: bool) -> Result<[u8; 32], String> {
    let task = tokio::task::spawn_blocking(move || load_key(create));
    match tokio::time::timeout(KEY_TIMEOUT, task).await {
        Ok(Ok(result)) => result,
        Ok(Err(err)) => Err(err.to_string()),
        Err(_) => Err("The keychain did not respond. A permission prompt may be waiting; saved history stays unavailable until it is answered.".into()),
    }
}

/// Every window can write the vault (Phase 12 audit): writes and the delete
/// take turns, so two never share the temporary file.
static VAULT_FILE: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn write_atomic(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    let _turn = VAULT_FILE.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".tmp");
    let tmp = PathBuf::from(tmp);
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&tmp).map_err(|e| e.to_string())?;
    file.write_all(bytes).map_err(|e| e.to_string())?;
    file.sync_all().map_err(|e| e.to_string())?;
    // Rename is atomic: an interrupted write leaves the previous vault intact.
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

// ── Commands ────────────────────────────────────────────────────────────

/// Whether encrypted history can be used. Creates the key on first use only
/// when no encrypted file exists yet, so a missing key is never papered over.
#[tauri::command]
pub async fn clipboard_vault_status(app: AppHandle) -> Result<VaultStatus, String> {
    let path = vault_path(&app)?;
    let exists = path.exists();
    Ok(match key_with_timeout(!exists).await {
        Ok(_) => VaultStatus { available: true, reason: None, exists },
        Err(reason) => VaultStatus { available: false, reason: Some(reason), exists },
    })
}

/// The decrypted history JSON, or None when nothing is saved yet.
#[tauri::command]
pub async fn clipboard_vault_read(app: AppHandle) -> Result<Option<String>, String> {
    let path = vault_path(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    let key = key_with_timeout(false).await?;
    let sealed = std::fs::read(&path).map_err(|e| e.to_string())?;
    let plain = open(&key, &sealed)?;
    String::from_utf8(plain).map(Some).map_err(|_| "The decrypted clipboard history is not valid text.".into())
}

/// Replace the saved history. The frontend sends the whole list; the vault
/// never merges, so what is shown is exactly what is stored.
#[tauri::command]
pub async fn clipboard_vault_write(app: AppHandle, json: String) -> Result<(), String> {
    let path = vault_path(&app)?;
    let key = key_with_timeout(!path.exists()).await?;
    let mut nonce = [0u8; NONCE_LEN];
    SystemRandom::new().fill(&mut nonce).map_err(|_| "Could not generate a nonce.")?;
    write_atomic(&path, &seal(&key, nonce, json.as_bytes())?)
}

/// Delete the saved history file (Clear history, a user action). The key is
/// kept so a later Saved history needs no new keychain item.
#[tauri::command]
pub async fn clipboard_vault_clear(app: AppHandle) -> Result<(), String> {
    let path = vault_path(&app)?;
    let _turn = VAULT_FILE.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    match std::fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(err.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: [u8; 32] = [7u8; 32];

    #[test]
    fn round_trips_and_hides_the_plaintext() {
        let plain = br#"[{"id":"1","text":"kubectl get pods","createdAt":1}]"#;
        let sealed = seal(&KEY, [1u8; NONCE_LEN], plain).unwrap();
        assert_eq!(&sealed[..4], MAGIC);
        assert!(!sealed.windows(7).any(|w| w == b"kubectl"));
        assert_eq!(open(&KEY, &sealed).unwrap(), plain);
    }

    #[test]
    fn rejects_tampering_wrong_keys_and_foreign_files() {
        let mut sealed = seal(&KEY, [2u8; NONCE_LEN], b"history").unwrap();
        assert!(open(&[8u8; 32], &sealed).is_err());
        let last = sealed.len() - 1;
        sealed[last] ^= 1;
        assert!(open(&KEY, &sealed).is_err());
        assert!(open(&KEY, b"[{\"id\":\"plaintext\"}]").is_err());
        assert!(open(&KEY, b"GCV1short").is_err());
    }

    #[test]
    fn uses_a_fresh_nonce_per_write() {
        let a = seal(&KEY, [3u8; NONCE_LEN], b"same").unwrap();
        let b = seal(&KEY, [4u8; NONCE_LEN], b"same").unwrap();
        assert_ne!(a, b);
    }
}
