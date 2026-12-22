//! Same verifier and encoding as tauri-plugin-updater. No private material.
use base64::{engine::general_purpose::STANDARD, Engine};
use minisign_verify::{PublicKey, Signature};
use std::{env, fs};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = env::args().skip(1);
    let config: serde_json::Value = serde_json::from_slice(&fs::read(args.next().ok_or("config")?)?)?;
    let key = config["plugins"]["updater"]["pubkey"].as_str().ok_or("key")?;
    let key = PublicKey::decode(&String::from_utf8(STANDARD.decode(key)?)?)?;
    let paths: Vec<_> = args.collect();
    if paths.is_empty() {return Err("missing updates".into());}
    for path in paths {
        let text = fs::read_to_string(format!("{path}.sig"))?;
        let sig = Signature::decode(&String::from_utf8(STANDARD.decode(text.trim())?)?)?;
        key.verify(&fs::read(path)?, &sig, true)?;
    }
    Ok(())
}
