use serde::{Deserialize, Serialize};
use tauri::State;

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct TailscaleDevice {
    pub id: String,
    pub name: String,
    pub ipv4: String,
    pub ipv6: Option<String>,
    pub os: String,
    pub online: bool,
    pub user: String,
    pub tags: Vec<String>,
    pub ssh_enabled: bool,
    pub last_seen: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct TailscalePrefs {
    pub api_key: String,
    pub tailnet: String,
}

/// What the page learns about the settings: never the key itself.
#[derive(Serialize, Clone, Debug)]
pub struct TailscalePrefsView {
    pub tailnet: String,
    pub has_key: bool,
}

/// One client per request, with a bound: an API that never answers must not
/// leave the panel loading forever.
fn api_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct TailscaleDeviceList {
    pub devices: Vec<TailscaleDevice>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct TailscaleSshRequest {
    pub device_ip: String,
    pub user: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct TailscaleSshResponse {
    pub success: bool,
    pub command: String,
    pub message: String,
}

#[derive(Default)]
pub struct TailscaleState {
    prefs: std::sync::Mutex<Option<TailscalePrefs>>,
}

#[tauri::command]
pub async fn tailscale_list_devices(
    state: State<'_, TailscaleState>,
) -> Result<TailscaleDeviceList, String> {
    let (api_key, tailnet) = {
        let prefs = state.prefs.lock().map_err(|e| e.to_string())?;
        let prefs = prefs
            .as_ref()
            .ok_or("Tailscale not configured. Add API key in settings.")?;
        (prefs.api_key.clone(), prefs.tailnet.clone())
    };

    let client = api_client()?;
    let url = format!(
        "https://api.tailscale.com/api/v2/tailnet/{}/devices",
        tailnet
    );

    let response = client
        .get(&url)
        .header("Authorization", format!("Bearer {}", api_key))
        .send()
        .await
        .map_err(|e| format!("Failed to fetch devices: {}", e))?;

    if !response.status().is_success() {
        let status = response.status();
        let text = response.text().await.unwrap_or_default();
        return Err(format!("Tailscale API error {}: {}", status, text));
    }

    let data: serde_json::Value = response.json().await.map_err(|e| e.to_string())?;
    let devices = data["devices"]
        .as_array()
        .unwrap_or(&vec![])
        .iter()
        .map(|d| TailscaleDevice {
            id: d["id"].as_str().unwrap_or("").to_string(),
            name: d["name"].as_str().unwrap_or("").to_string(),
            ipv4: d["addresses"]
                .as_array()
                .and_then(|a| a.first())
                .and_then(|ip| ip.as_str())
                .unwrap_or("")
                .to_string(),
            ipv6: d["addresses"]
                .as_array()
                .and_then(|a| a.get(1))
                .and_then(|ip| ip.as_str())
                .map(|s| s.to_string()),
            os: d["os"].as_str().unwrap_or("unknown").to_string(),
            online: d["online"].as_bool().unwrap_or(false),
            user: d["user"].as_str().unwrap_or("").to_string(),
            tags: d["tags"]
                .as_array()
                .unwrap_or(&vec![])
                .iter()
                .filter_map(|t| t.as_str().map(|s| s.to_string()))
                .collect(),
            ssh_enabled: d["ssh"].as_bool().unwrap_or(false),
            last_seen: d["lastSeen"].as_str().unwrap_or("").to_string(),
        })
        .collect();

    Ok(TailscaleDeviceList { devices })
}

#[tauri::command]
pub async fn tailscale_test_connection(state: State<'_, TailscaleState>) -> Result<bool, String> {
    let (api_key, tailnet) = {
        let prefs = state.prefs.lock().map_err(|e| e.to_string())?;
        let prefs = prefs.as_ref().ok_or("Not configured")?;
        (prefs.api_key.clone(), prefs.tailnet.clone())
    };

    let client = api_client()?;
    let url = format!(
        "https://api.tailscale.com/api/v2/tailnet/{}/devices",
        tailnet
    );

    let response = client
        .get(&url)
        .header("Authorization", format!("Bearer {}", api_key))
        .send()
        .await
        .map_err(|e| e.to_string())?;

    Ok(response.status().is_success())
}

#[tauri::command]
pub async fn tailscale_set_prefs(
    state: State<'_, TailscaleState>,
    prefs: TailscalePrefs,
) -> Result<(), String> {
    let mut guard = state.prefs.lock().map_err(|e| e.to_string())?;
    *guard = Some(merged_prefs(guard.as_ref(), prefs)?);
    Ok(())
}

/// The key stays in memory for this session only. An empty key keeps the one
/// already set, since the page is never given it back to resend.
fn merged_prefs(
    current: Option<&TailscalePrefs>,
    next: TailscalePrefs,
) -> Result<TailscalePrefs, String> {
    let api_key = if next.api_key.trim().is_empty() {
        current
            .map(|prefs| prefs.api_key.clone())
            .filter(|key| !key.is_empty())
            .ok_or("Enter a Tailscale API key.")?
    } else {
        next.api_key
    };
    Ok(TailscalePrefs {
        api_key,
        tailnet: next.tailnet,
    })
}

#[tauri::command]
pub async fn tailscale_get_prefs(
    state: State<'_, TailscaleState>,
) -> Result<Option<TailscalePrefsView>, String> {
    let guard = state.prefs.lock().map_err(|e| e.to_string())?;
    Ok(guard.as_ref().map(|prefs| TailscalePrefsView {
        tailnet: prefs.tailnet.clone(),
        has_key: !prefs.api_key.is_empty(),
    }))
}

#[tauri::command]
pub async fn tailscale_generate_ssh_command(
    request: TailscaleSshRequest,
) -> Result<TailscaleSshResponse, String> {
    let ssh_command = if request.user.is_empty() {
        format!("ssh {}", request.device_ip)
    } else {
        format!("ssh {}@{}", request.user, request.device_ip)
    };

    Ok(TailscaleSshResponse {
        success: true,
        command: ssh_command,
        message: "Tailscale SSH uses your tailnet ACLs for authorization. No password needed."
            .to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn prefs(key: &str, tailnet: &str) -> TailscalePrefs {
        TailscalePrefs {
            api_key: key.into(),
            tailnet: tailnet.into(),
        }
    }

    #[test]
    fn an_empty_key_keeps_the_one_already_set_and_the_view_never_carries_it() {
        let current = prefs("fixture-key", "old.example");
        let merged = merged_prefs(Some(&current), prefs("  ", "new.example")).unwrap();
        assert_eq!(merged.api_key, "fixture-key");
        assert_eq!(merged.tailnet, "new.example");
        assert_eq!(
            merged_prefs(Some(&current), prefs("replacement", "new.example"))
                .unwrap()
                .api_key,
            "replacement"
        );
        assert!(merged_prefs(None, prefs("", "new.example")).is_err());
        let view = serde_json::to_string(&TailscalePrefsView {
            tailnet: merged.tailnet,
            has_key: true,
        })
        .unwrap();
        assert!(!view.contains("fixture-key"));
    }
}
