use std::{fs, path::Path, process::Command};

#[derive(serde::Deserialize, serde::Serialize, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct Appearance {
    font_family: Option<String>,
    terminal_font_size: Option<u16>,
    terminal_line_height: Option<f64>,
    terminal_bold_font: Option<bool>,
    terminal_cursor_style: Option<String>,
    cursor_blink: Option<bool>,
    terminal_scrollback: Option<u32>,
    theme: Option<String>,
    dark_theme: Option<String>,
    terminal_theme: Option<String>,
    accent_color: Option<String>,
    zoom_level: Option<f64>,
    background: Background,
}
#[derive(serde::Deserialize, serde::Serialize, Default)]
#[serde(default)]
struct Background {
    enabled: bool,
}
#[derive(serde::Deserialize)]
struct Config {
    preferences: Appearance,
}

#[tauri::command]
pub fn appearance() -> Appearance {
    dirs::home_dir()
        .and_then(|dir| fs::read_to_string(dir.join(".husk/config.toml")).ok())
        .and_then(|s| toml::from_str::<Config>(&s).ok())
        .map(|v| v.preferences)
        .unwrap_or_default()
}

#[tauri::command]
pub fn profile() -> &'static str {
    if super::recording() {
        if std::env::args().any(|v| v == "--legacy") {
            return "legacy";
        }
        if std::env::args().any(|v| v == "--reference") {
            return "reference";
        }
    }
    "core"
}

fn copy_theme(src: &Path, dest: &Path) -> std::io::Result<()> {
    fs::create_dir_all(dest.join("internal"))?;
    fs::create_dir_all(dest.join("gitstatus"))?;
    for file in ["powerlevel9k.zsh-theme", "gitstatus/install"] {
        fs::copy(src.join(file), dest.join(file))?;
    }
    for name in [
        "powerlevel10k.zsh-theme",
        "internal/p10k.zsh",
        "internal/icons.zsh",
        "internal/worker.zsh",
        "internal/parser.zsh",
        "internal/configure.zsh",
        "gitstatus/gitstatus.plugin.zsh",
    ] {
        let target = dest.join(name);
        fs::create_dir_all(target.parent().unwrap())?;
        fs::copy(src.join(name), target)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filter_appearance_before_ipc() {
        let prefs = toml::from_str::<Config>(
            r#"
            [preferences]
            fontFamily = "iosevka"
            terminalCursorStyle = "underline"
            cursorBlink = false
            terminalLineHeight = 1.6
            zoomLevel = 1.1
            displayName = "excluded"
            [preferences.background]
            enabled = true
            path = "excluded"
            [ai]
            model = "excluded"
        "#,
        )
        .unwrap()
        .preferences;
        assert_eq!(prefs.terminal_cursor_style.as_deref(), Some("underline"));
        assert_eq!(prefs.cursor_blink, Some(false));
        assert_eq!(prefs.terminal_line_height, Some(1.6));
        assert_eq!(prefs.zoom_level, Some(1.1));
        assert!(prefs.background.enabled);
        assert!(!toml::to_string(&prefs).unwrap().contains("excluded"));
    }
}

pub fn prepare(root: &Path) -> std::io::Result<()> {
    let zd = root.join("zsh");
    let profile = root.join("profile");
    fs::create_dir(&zd)?;
    fs::create_dir(&profile)?;
    let scripts = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../src-tauri/src/scripts");
    for file in ["zsh-syntax-highlighting", "fzf-key-bindings.zsh"] {
        std::os::unix::fs::symlink(scripts.join(file), zd.join(file))?;
    }
    // Redirect even the wrapper's explicit history path and home shortcuts.
    let rc = include_str!("../../../src-tauri/src/scripts/zshrc.zsh")
        .replace("${HOME}", "${HUSK_USER_ZDOTDIR}")
        .replace("$HOME", "$HUSK_USER_ZDOTDIR");
    fs::write(zd.join(".zshrc"), rc)?;
    let has_theme = dirs::home_dir().is_some_and(|dir| {
        copy_theme(
            &dir.join(".oh-my-zsh/custom/themes/powerlevel10k"),
            &profile.join("theme"),
        )
        .is_ok()
    });
    fs::write(
        profile.join(".zshrc"),
        if has_theme {
            include_str!("prompt.zsh")
        } else {
            "PS1=''\n"
        },
    )?;
    let status = Command::new("/usr/bin/git")
        .env_clear()
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .current_dir(root.join("relay"))
        .args(["init", "-q", "--template=", "-b", "main"])
        .status()?;
    if !status.success() {
        return Err(std::io::Error::other("Cannot initialize fixture"));
    }
    Ok(())
}
