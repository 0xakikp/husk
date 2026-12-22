//! Glyph development profile.
//!
//! `scripts/glyph-dev.sh` launches a debug build with `GLYPH_DEV_PROFILE=1`
//! and an isolated `HOME`, so `~/.husk`, Tauri's app data/config directories
//! and window state all resolve inside the profile. The one store HOME cannot
//! redirect is the macOS Keychain / Windows Credential Manager: those are keyed
//! by service name per user. While the profile is active, secrets therefore use
//! a prefixed service so a dev session can neither read nor overwrite the
//! installed app's credentials.
//!
//! Release builds ignore the variable entirely; production service names and
//! storage contracts are unchanged.

pub const ENV: &str = "GLYPH_DEV_PROFILE";
pub const SERVICE_PREFIX: &str = "glyph-dev.";

/// True only for a debug build started by the Glyph dev launcher.
pub fn active() -> bool {
    cfg!(debug_assertions) && std::env::var(ENV).as_deref() == Ok("1")
}

/// The credential service to use for a frontend-supplied service name.
pub fn credential_service(service: &str, dev_profile: bool) -> String {
    if dev_profile {
        format!("{SERVICE_PREFIX}{service}")
    } else {
        service.to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn production_service_names_are_unchanged() {
        assert_eq!(credential_service("husk", false), "husk");
        assert_eq!(credential_service("husk.ai.anthropic", false), "husk.ai.anthropic");
    }

    #[test]
    fn dev_profile_credentials_use_a_separate_service() {
        assert_eq!(credential_service("husk", true), "glyph-dev.husk");
        assert_ne!(credential_service("husk", true), credential_service("husk", false));
    }
}
