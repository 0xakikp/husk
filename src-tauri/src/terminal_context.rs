//! Read-only context labels for a local terminal's reported configuration.
//!
//! This module does not consult Husk's environment, execute a CLI or credential
//! helper, follow certificate/key references, or contact a service. Parsing a
//! configured label is not evidence that a tool is installed or connected.

use std::collections::{HashMap, HashSet};
use std::fs::OpenOptions;
use std::io::Read;
use std::path::{Path, PathBuf};

use serde::de::{Error, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};

const MAX_PATH_BYTES: usize = 4096;
const MAX_CONFIG_PATHS: usize = 16;
const MAX_FILE_BYTES: u64 = 1024 * 1024;
const MAX_TOTAL_BYTES: usize = 4 * 1024 * 1024;
const MAX_LABEL_BYTES: usize = 512;
const MAX_CONTEXTS: usize = 4096;

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ContextRequest {
    cwd: String,
    kubeconfig: Option<String>,
    default_kubeconfig_path: Option<String>,
    docker_config: Option<String>,
    docker_context: Option<String>,
    docker_host: bool,
    kubernetes: bool,
    docker: bool,
    // Version 2 selectors, as the terminal's shell exported them. Defaults are
    // derived from the shell's exported HOME, never from Glyph's own.
    #[serde(default)]
    home: Option<String>,
    #[serde(default)]
    aws_profile: Option<String>,
    /// AWS_DEFAULT_PROFILE, reported apart from AWS_PROFILE: the AWS CLI
    /// prefers it and most SDKs prefer AWS_PROFILE.
    #[serde(default)]
    aws_default_profile: Option<String>,
    #[serde(default)]
    aws_config_file: Option<String>,
    #[serde(default)]
    aws_region: Option<String>,
    #[serde(default)]
    aws_environment_credentials: bool,
    #[serde(default)]
    gcloud_config: Option<String>,
    #[serde(default)]
    gcloud_configuration: Option<String>,
    #[serde(default)]
    gcloud_project: Option<String>,
    #[serde(default)]
    terraform_workspace: Option<String>,
    #[serde(default)]
    terraform_data_dir: Option<String>,
    #[serde(default)]
    azure_config_dir: Option<String>,
    #[serde(default)]
    oci_profile: Option<String>,
    #[serde(default)]
    oci_config_file: Option<String>,
    #[serde(default)]
    aws: bool,
    #[serde(default)]
    gcloud: bool,
    #[serde(default)]
    terraform: bool,
    #[serde(default)]
    azure: bool,
    #[serde(default)]
    oci: bool,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct KubernetesContext {
    context: String,
    namespace: Option<String>,
    source: &'static str,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DockerContext {
    context: String,
    source: &'static str,
}

/// The AWS profile the shell selected, with the region and account its local
/// configuration names. With access keys in the environment, the CLI uses
/// those instead, so no account is claimed.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AwsContext {
    profile: String,
    profile_source: &'static str,
    profile_found: bool,
    region: Option<String>,
    region_source: Option<&'static str>,
    account: Option<String>,
    environment_credentials: bool,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GcloudContext {
    configuration: String,
    configuration_source: &'static str,
    project: Option<String>,
    project_source: Option<&'static str>,
    region: Option<String>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct TerraformContext {
    workspace: String,
    source: &'static str,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AzureContext {
    subscription: String,
    subscription_id: Option<String>,
    source: &'static str,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OciContext {
    profile: String,
    profile_source: &'static str,
    region: Option<String>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedContexts {
    kubernetes: Option<KubernetesContext>,
    docker: Option<DockerContext>,
    kubernetes_reason: Option<String>,
    docker_reason: Option<String>,
    aws: Option<AwsContext>,
    aws_reason: Option<String>,
    gcloud: Option<GcloudContext>,
    gcloud_reason: Option<String>,
    terraform: Option<TerraformContext>,
    terraform_reason: Option<String>,
    azure: Option<AzureContext>,
    azure_reason: Option<String>,
    oci: Option<OciContext>,
    oci_reason: Option<String>,
}

// Deserialize only the fields used for labels. Credential material and exec
// stanzas are ignored rather than retained in a general-purpose YAML/JSON tree.
#[derive(Deserialize, Default)]
struct KubeConfig {
    #[serde(rename = "current-context")]
    current_context: Option<StatusLabel>,
    contexts: Option<ContextList>,
    #[serde(rename = "<<", default, deserialize_with = "merge_present")]
    merge: bool,
}

#[derive(Deserialize)]
struct NamedContext {
    name: StatusLabel,
    context: KubeContext,
    #[serde(rename = "<<", default, deserialize_with = "merge_present")]
    merge: bool,
}

#[derive(Deserialize)]
struct KubeContext {
    namespace: Option<StatusLabel>,
    #[serde(rename = "<<", default, deserialize_with = "merge_present")]
    merge: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DockerConfig {
    current_context: Option<StatusLabel>,
}

fn merge_present<'de, D: Deserializer<'de>>(deserializer: D) -> Result<bool, D::Error> {
    serde::de::IgnoredAny::deserialize(deserializer).map(|_| true)
}

// Bound allocations while deserializing, not afterwards: a short YAML alias
// can otherwise duplicate a long scalar many times before post-parse checks.
struct StatusLabel(String);

impl<'de> Deserialize<'de> for StatusLabel {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct LabelVisitor;
        impl Visitor<'_> for LabelVisitor {
            type Value = StatusLabel;

            fn expecting(&self, formatter: &mut std::fmt::Formatter) -> std::fmt::Result {
                formatter.write_str("a bounded terminal context label")
            }

            fn visit_str<E: Error>(self, value: &str) -> Result<Self::Value, E> {
                if value.len() > MAX_LABEL_BYTES || has_unsafe_characters(value) {
                    return Err(E::custom("unsupported terminal context label"));
                }
                Ok(StatusLabel(value.to_owned()))
            }
        }
        // Preserve YAML scalar types. Coercing a number/bool into a label could
        // display a context that Kubernetes' YAML-to-JSON loader would reject.
        deserializer.deserialize_any(LabelVisitor)
    }
}

struct ContextList(Vec<NamedContext>);

impl<'de> Deserialize<'de> for ContextList {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct ContextVisitor;
        impl<'de> Visitor<'de> for ContextVisitor {
            type Value = ContextList;

            fn expecting(&self, formatter: &mut std::fmt::Formatter) -> std::fmt::Result {
                formatter.write_str("a bounded list of Kubernetes contexts")
            }

            fn visit_seq<A: SeqAccess<'de>>(
                self,
                mut sequence: A,
            ) -> Result<Self::Value, A::Error> {
                let mut contexts = Vec::new();
                while let Some(context) = sequence.next_element::<NamedContext>()? {
                    if contexts.len() == MAX_CONTEXTS {
                        return Err(A::Error::custom("too many Kubernetes contexts"));
                    }
                    contexts.push(context);
                }
                Ok(ContextList(contexts))
            }
        }
        deserializer.deserialize_seq(ContextVisitor)
    }
}

fn has_unsafe_characters(value: &str) -> bool {
    value.chars().any(|c| {
        c.is_control()
            || matches!(c, '\u{061c}' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}')
    })
}

fn valid_label(value: &str) -> bool {
    !value.trim().is_empty() && value.len() <= MAX_LABEL_BYTES && !has_unsafe_characters(value)
}

fn valid_path(value: &str) -> bool {
    !value.is_empty() && value.len() <= MAX_PATH_BYTES && !has_unsafe_characters(value)
}

fn resolve_path(value: &str, cwd: &Path) -> Result<PathBuf, &'static str> {
    if !valid_path(value) {
        return Err("The terminal reported an unsupported configuration path.");
    }
    let path = Path::new(value);
    // A literal '~' is not expanded by kubectl/Docker when it comes from an
    // environment variable either. Do not substitute the application's HOME.
    let path = if path.is_absolute() {
        path.to_path_buf()
    } else {
        cwd.join(path)
    };
    if path.as_os_str().len() > MAX_PATH_BYTES {
        return Err("The terminal reported an unsupported configuration path.");
    }
    Ok(path)
}

fn read_config(path: &Path) -> Result<Option<Vec<u8>>, &'static str> {
    let metadata = match std::fs::metadata(path) {
        Ok(value) => value,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(_) => return Err("The selected configuration file could not be read."),
    };
    if !metadata.is_file() || metadata.len() > MAX_FILE_BYTES {
        return Err("The selected configuration must be a regular file no larger than 1 MiB.");
    }
    let mut options = OpenOptions::new();
    options.read(true);
    // A file could be replaced with a FIFO between metadata and open. Do not
    // block waiting for a writer, and recheck the opened descriptor's type.
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NONBLOCK | libc::O_NOCTTY);
    }
    let file = options
        .open(path)
        .map_err(|_| "The selected configuration file could not be read.")?;
    let opened = file
        .metadata()
        .map_err(|_| "The selected configuration file could not be read.")?;
    if !opened.is_file() || opened.len() > MAX_FILE_BYTES {
        return Err("The selected configuration must be a regular file no larger than 1 MiB.");
    }
    let mut bytes = Vec::with_capacity(opened.len() as usize);
    file.take(MAX_FILE_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "The selected configuration file could not be read.")?;
    if bytes.len() as u64 > MAX_FILE_BYTES {
        return Err("The selected configuration must be a regular file no larger than 1 MiB.");
    }
    Ok(Some(bytes))
}

fn kube_paths(request: &ContextRequest, cwd: &Path) -> Result<Vec<PathBuf>, &'static str> {
    let mut paths = Vec::new();
    if let Some(list) = request
        .kubeconfig
        .as_deref()
        .filter(|value| !value.is_empty())
    {
        if list.len() > MAX_CONFIG_PATHS * (MAX_PATH_BYTES + 1) || has_unsafe_characters(list) {
            return Err("The terminal reported an unsupported KUBECONFIG path list.");
        }
        for path in std::env::split_paths(list).filter(|path| !path.as_os_str().is_empty()) {
            if paths.len() == MAX_CONFIG_PATHS {
                return Err("At most 16 kubeconfig paths can be inspected for terminal status.");
            }
            let text = path
                .to_str()
                .ok_or("The terminal reported an unsupported configuration path.")?;
            paths.push(resolve_path(text, cwd)?);
        }
    } else if let Some(default) = request.default_kubeconfig_path.as_deref() {
        paths.push(resolve_path(default, cwd)?);
    }
    if paths.is_empty() {
        return Err("This terminal has not reported a kubeconfig file.");
    }
    // KUBECONFIG lists can repeat the same file; loading it once preserves the
    // first-file-wins semantics while avoiding unnecessary disk work.
    let mut seen = HashSet::new();
    paths.retain(|path| seen.insert(path.clone()));
    Ok(paths)
}

fn resolve_kubernetes(
    request: &ContextRequest,
    cwd: &Path,
) -> Result<KubernetesContext, &'static str> {
    let paths = kube_paths(request, cwd)?;
    let mut current_context = None;
    let mut contexts: HashMap<String, KubeContext> = HashMap::new();
    let mut total_bytes = 0;
    let mut found_file = false;
    for path in paths {
        // Missing entries are ignored by Kubernetes' KUBECONFIG merge. An
        // unreadable, malformed or oversized existing entry fails closed.
        let Some(bytes) = read_config(&path)? else {
            continue;
        };
        found_file = true;
        total_bytes += bytes.len();
        if total_bytes > MAX_TOTAL_BYTES {
            return Err("The combined kubeconfig files are too large for terminal status.");
        }
        // The parser handles YAML aliases, comments, quoted scalars and JSON;
        // never scrape line patterns or return parser errors containing data.
        let config = serde_yaml_ng::from_slice::<Option<KubeConfig>>(&bytes)
            .map_err(|_| "The selected kubeconfig could not be parsed safely.")?
            .unwrap_or_default();
        // Serde deliberately does not apply YAML's optional merge-key extension.
        // Never silently treat an inherited namespace as absent/default. Ordinary
        // aliases are supported, but merged mappings must remain unresolved.
        if config.merge {
            return Err("YAML merge keys are not supported for terminal context status.");
        }
        if let Some(name) = config
            .current_context
            .map(|label| label.0)
            .filter(|name| !name.is_empty())
        {
            if !valid_label(&name) {
                return Err("The selected kubeconfig contains an unsupported context name.");
            }
            if current_context.is_none() {
                current_context = Some(name);
            }
        }
        let mut local_names = HashSet::new();
        for entry in config.contexts.map(|list| list.0).unwrap_or_default() {
            if entry.merge || entry.context.merge {
                return Err("YAML merge keys are not supported for terminal context status.");
            }
            if !valid_label(&entry.name.0) || !local_names.insert(entry.name.0.clone()) {
                return Err("The selected kubeconfig contains invalid or duplicate contexts.");
            }
            if let Some(namespace) = entry
                .context
                .namespace
                .as_ref()
                .map(|label| label.0.as_str())
                .filter(|value| !value.is_empty())
            {
                if !valid_label(namespace) {
                    return Err("The selected kubeconfig contains an unsupported namespace.");
                }
            }
            // Do not merge namespace fields into a context from an earlier file.
            contexts.entry(entry.name.0).or_insert(entry.context);
            if contexts.len() > MAX_CONTEXTS {
                return Err(
                    "The selected kubeconfig contains too many contexts for terminal status.",
                );
            }
        }
    }
    if !found_file {
        return Err("The terminal's kubeconfig file is not available.");
    }
    let context = current_context
        .ok_or("No Kubernetes context is selected in this terminal's configuration.")?;
    let selected = contexts
        .remove(&context)
        .ok_or("The selected Kubernetes context has no matching configuration entry.")?;
    Ok(KubernetesContext {
        context,
        namespace: Some(
            selected
                .namespace
                .map(|label| label.0)
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| "default".to_owned()),
        ),
        source: "config",
    })
}

fn resolve_docker(request: &ContextRequest, cwd: &Path) -> Result<DockerContext, &'static str> {
    // Docker itself puts DOCKER_HOST before DOCKER_CONTEXT and the saved
    // context: with it set, a command reaches that host, whatever context is
    // named (Phase 12 audit).
    if request.docker_host {
        return Err("DOCKER_HOST overrides the configured Docker context in this terminal.");
    }
    if let Some(context) = request
        .docker_context
        .as_deref()
        .filter(|value| !value.is_empty())
    {
        if !valid_label(context) {
            return Err("The terminal reported an unsupported Docker context name.");
        }
        return Ok(DockerContext {
            context: context.to_owned(),
            source: "shell",
        });
    }
    let config_dir = request
        .docker_config
        .as_deref()
        .ok_or("This terminal has not reported its Docker configuration directory.")?;
    let path = resolve_path(config_dir, cwd)?.join("config.json");
    let bytes =
        read_config(&path)?.ok_or("The terminal's Docker configuration file is not available.")?;
    let config: DockerConfig = serde_json::from_slice(&bytes)
        .map_err(|_| "The selected Docker configuration could not be parsed safely.")?;
    let context = config
        .current_context
        .map(|label| label.0)
        .filter(|value| !value.is_empty())
        .ok_or("No Docker context is selected in this terminal's configuration.")?;
    if !valid_label(&context) {
        return Err("The selected Docker configuration contains an unsupported context name.");
    }
    Ok(DockerContext {
        context,
        source: "config",
    })
}

// ── Version 2: cloud and Terraform labels from local configuration ──────────
//
// Only the files that name a selection are read: the AWS config file (never
// its credentials file), gcloud's active configuration and its properties
// (never its credential databases), Terraform's workspace file, the Azure
// CLI's profile (never its token cache) and the OCI config file (never the key
// files it points to). Only allowlisted keys are kept, as labels.

/// Keys kept from INI files. Everything else, including any credential the
/// file may hold, is skipped without being stored.
const INI_KEYS: &[&str] = &["region", "sso_account_id", "role_arn", "project"];

struct IniSection {
    name: String,
    values: HashMap<&'static str, String>,
}

fn parse_ini(bytes: &[u8]) -> Result<Vec<IniSection>, &'static str> {
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(bytes);
    let text = std::str::from_utf8(bytes).map_err(|_| "The selected configuration is not valid UTF-8.")?;
    let mut sections: Vec<IniSection> = Vec::new();
    for line in text.lines() {
        // Indented lines are nested settings (AWS) or continuations: never a
        // top-level key of the section above them.
        if line.starts_with([' ', '\t']) {
            continue;
        }
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with(';') {
            continue;
        }
        if let Some(name) = line.strip_prefix('[').and_then(|rest| rest.strip_suffix(']')) {
            if sections.len() == MAX_CONTEXTS {
                return Err("The selected configuration has too many sections for terminal status.");
            }
            sections.push(IniSection { name: name.trim().to_owned(), values: HashMap::new() });
            continue;
        }
        let (Some(section), Some((key, value))) = (sections.last_mut(), line.split_once('=')) else {
            continue;
        };
        let key = key.trim();
        if let Some(known) = INI_KEYS.iter().copied().find(|known| known.eq_ignore_ascii_case(key)) {
            let value = value.trim();
            if valid_label(value) {
                section.values.entry(known).or_insert_with(|| value.to_owned());
            }
        }
    }
    Ok(sections)
}

fn read_ini(path: &Path) -> Result<Option<Vec<IniSection>>, &'static str> {
    read_config(path)?.map(|bytes| parse_ini(&bytes)).transpose()
}

/// A selector the shell exported, or the default under its exported HOME.
fn selected_path(
    explicit: Option<&str>,
    request: &ContextRequest,
    cwd: &Path,
    default: &[&str],
) -> Result<PathBuf, &'static str> {
    if let Some(value) = explicit.filter(|value| !value.is_empty()) {
        return resolve_path(value, cwd);
    }
    let home = request
        .home
        .as_deref()
        .filter(|value| !value.is_empty())
        .ok_or("This terminal has not reported an exported home folder.")?;
    if !valid_path(home) || !Path::new(home).is_absolute() {
        return Err("The terminal reported an unsupported home folder.");
    }
    let mut path = PathBuf::from(home);
    path.extend(default);
    Ok(path)
}

fn selected_label(value: Option<&str>, unsupported: &'static str) -> Result<Option<String>, &'static str> {
    match value.filter(|value| !value.is_empty()) {
        Some(value) if valid_label(value) => Ok(Some(value.to_owned())),
        Some(_) => Err(unsupported),
        None => Ok(None),
    }
}

fn first_line_label(bytes: Vec<u8>, unsupported: &'static str) -> Result<String, &'static str> {
    let text = String::from_utf8(bytes).map_err(|_| unsupported)?;
    let line = text.lines().next().unwrap_or("").trim();
    if valid_label(line) { Ok(line.to_owned()) } else { Err(unsupported) }
}

fn aws_account(value: &str) -> bool {
    value.len() == 12 && value.bytes().all(|byte| byte.is_ascii_digit())
}

fn resolve_aws(request: &ContextRequest, cwd: &Path) -> Result<AwsContext, &'static str> {
    const UNSUPPORTED: &str = "The terminal reported an unsupported AWS profile name.";
    let selected = match (
        selected_label(request.aws_profile.as_deref(), UNSUPPORTED)?,
        selected_label(request.aws_default_profile.as_deref(), UNSUPPORTED)?,
    ) {
        (Some(profile), Some(legacy)) if profile != legacy => {
            return Err("AWS_PROFILE and AWS_DEFAULT_PROFILE name different profiles in this terminal, and AWS tools disagree on which one wins.");
        }
        (profile, legacy) => profile.or(legacy),
    };
    let (profile, profile_source) = match selected {
        Some(name) => (name, "shell"),
        None => ("default".to_owned(), "default"),
    };
    let path = selected_path(request.aws_config_file.as_deref(), request, cwd, &[".aws", "config"])?;
    let sections = read_ini(&path)?.unwrap_or_default();
    // [default] or [profile default] for the default profile, [profile NAME] otherwise.
    let section = sections.iter().find(|section| {
        section.name.strip_prefix("profile ").map(str::trim) == Some(profile.as_str())
            || (profile == "default" && section.name == "default")
    });
    let shell_region = selected_label(request.aws_region.as_deref(), "The terminal reported an unsupported AWS region.")?;
    let (region, region_source) = match (shell_region, section.and_then(|section| section.values.get("region"))) {
        (Some(region), _) => (Some(region), Some("shell")),
        (None, Some(region)) => (Some(region.clone()), Some("config")),
        (None, None) => (None, None),
    };
    // Access keys in the environment win over the profile, and their account
    // is not known locally.
    let account = if request.aws_environment_credentials {
        None
    } else {
        section.and_then(|section| {
            section.values.get("sso_account_id").filter(|value| aws_account(value)).cloned().or_else(|| {
                let arn = section.values.get("role_arn")?;
                let parts: Vec<&str> = arn.splitn(6, ':').collect();
                (parts.len() == 6 && parts[0] == "arn" && aws_account(parts[4])).then(|| parts[4].to_owned())
            })
        })
    };
    Ok(AwsContext {
        profile,
        profile_source,
        profile_found: section.is_some(),
        region,
        region_source,
        account,
        environment_credentials: request.aws_environment_credentials,
    })
}

/// gcloud accepts configuration names of lowercase letters, digits and
/// hyphens that start with a letter. The name becomes part of a file path,
/// so nothing else is ever used.
fn valid_gcloud_configuration(name: &str) -> bool {
    (1..=64).contains(&name.len())
        && name.as_bytes()[0].is_ascii_lowercase()
        && name.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
}

fn resolve_gcloud(request: &ContextRequest, cwd: &Path) -> Result<GcloudContext, &'static str> {
    let dir = selected_path(request.gcloud_config.as_deref(), request, cwd, &[".config", "gcloud"])?;
    let (configuration, configuration_source) = match request.gcloud_configuration.as_deref().filter(|value| !value.is_empty()) {
        Some(name) => (name.to_owned(), "shell"),
        None => match read_config(&dir.join("active_config"))? {
            Some(bytes) => (first_line_label(bytes, "The active gcloud configuration has an unsupported name.")?, "config"),
            None => ("default".to_owned(), "default"),
        },
    };
    if !valid_gcloud_configuration(&configuration) {
        return Err("The active gcloud configuration has an unsupported name.");
    }
    let shell_project = selected_label(request.gcloud_project.as_deref(), "The terminal reported an unsupported gcloud project.")?;
    let sections = match read_ini(&dir.join("configurations").join(format!("config_{configuration}")))? {
        Some(sections) => sections,
        None if configuration_source == "shell" => return Err("The selected gcloud configuration does not exist."),
        None if shell_project.is_none() => return Err("gcloud is not configured in this terminal's gcloud folder."),
        None => Vec::new(),
    };
    let property = |section: &str, key: &str| {
        sections.iter().find(|candidate| candidate.name == section).and_then(|found| found.values.get(key)).cloned()
    };
    let (project, project_source) = match (shell_project, property("core", "project")) {
        (Some(project), _) => (Some(project), Some("shell")),
        (None, Some(project)) => (Some(project), Some("config")),
        (None, None) => (None, None),
    };
    Ok(GcloudContext { configuration, configuration_source, project, project_source, region: property("compute", "region") })
}

fn resolve_terraform(request: &ContextRequest, cwd: &Path) -> Result<TerraformContext, &'static str> {
    if let Some(workspace) = selected_label(request.terraform_workspace.as_deref(), "The terminal reported an unsupported Terraform workspace name.")? {
        return Ok(TerraformContext { workspace, source: "shell" });
    }
    let data = match request.terraform_data_dir.as_deref().filter(|value| !value.is_empty()) {
        Some(value) => resolve_path(value, cwd)?,
        None => cwd.join(".terraform"),
    };
    match std::fs::metadata(&data) {
        Ok(metadata) if metadata.is_dir() => {}
        Ok(_) => return Err("The Terraform data folder is not a folder."),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Err("This folder has not been initialized for Terraform.")
        }
        Err(_) => return Err("The Terraform data folder could not be read."),
    }
    match read_config(&data.join("environment"))? {
        Some(bytes) => Ok(TerraformContext {
            workspace: first_line_label(bytes, "The Terraform workspace file holds an unsupported name.")?,
            source: "config",
        }),
        None => Ok(TerraformContext { workspace: "default".to_owned(), source: "default" }),
    }
}

// Deserialize only what labels the default subscription. The profile also
// holds the signed-in user's name, which is never kept.
#[derive(Deserialize, Default)]
struct AzureProfile {
    subscriptions: Option<AzureSubscriptions>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AzureSubscription {
    id: Option<StatusLabel>,
    name: Option<StatusLabel>,
    #[serde(default)]
    is_default: bool,
}

struct AzureSubscriptions(Vec<AzureSubscription>);

impl<'de> Deserialize<'de> for AzureSubscriptions {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct SubscriptionVisitor;
        impl<'de> Visitor<'de> for SubscriptionVisitor {
            type Value = AzureSubscriptions;

            fn expecting(&self, formatter: &mut std::fmt::Formatter) -> std::fmt::Result {
                formatter.write_str("a bounded list of Azure subscriptions")
            }

            fn visit_seq<A: SeqAccess<'de>>(self, mut sequence: A) -> Result<Self::Value, A::Error> {
                let mut subscriptions = Vec::new();
                while let Some(subscription) = sequence.next_element::<AzureSubscription>()? {
                    if subscriptions.len() == MAX_CONTEXTS {
                        return Err(A::Error::custom("too many Azure subscriptions"));
                    }
                    subscriptions.push(subscription);
                }
                Ok(AzureSubscriptions(subscriptions))
            }
        }
        deserializer.deserialize_seq(SubscriptionVisitor)
    }
}

fn resolve_azure(request: &ContextRequest, cwd: &Path) -> Result<AzureContext, &'static str> {
    let dir = selected_path(request.azure_config_dir.as_deref(), request, cwd, &[".azure"])?;
    let bytes = read_config(&dir.join("azureProfile.json"))?
        .ok_or("This terminal's Azure configuration has no subscriptions.")?;
    // The Azure CLI writes this file with a byte-order mark.
    let json = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes);
    let profile: AzureProfile =
        serde_json::from_slice(json).map_err(|_| "The Azure profile could not be parsed safely.")?;
    let subscription = profile
        .subscriptions
        .map(|list| list.0)
        .unwrap_or_default()
        .into_iter()
        .find(|subscription| subscription.is_default)
        .ok_or("No default Azure subscription is set in this terminal's Azure configuration.")?;
    let name = subscription
        .name
        .map(|label| label.0)
        .filter(|name| valid_label(name))
        .ok_or("The default Azure subscription has an unsupported name.")?;
    Ok(AzureContext {
        subscription: name,
        subscription_id: subscription.id.map(|label| label.0).filter(|id| valid_label(id)),
        source: "config",
    })
}

fn resolve_oci(request: &ContextRequest, cwd: &Path) -> Result<OciContext, &'static str> {
    let (profile, profile_source) = match selected_label(request.oci_profile.as_deref(), "The terminal reported an unsupported OCI profile name.")? {
        Some(name) => (name, "shell"),
        None => ("DEFAULT".to_owned(), "default"),
    };
    let path = selected_path(request.oci_config_file.as_deref(), request, cwd, &[".oci", "config"])?;
    let sections = read_ini(&path)?.ok_or("This terminal's OCI configuration file is not available.")?;
    let selected = sections
        .iter()
        .find(|section| section.name == profile)
        .ok_or("The selected OCI profile is not in this terminal's OCI configuration.")?;
    // Profiles inherit what they do not set from [DEFAULT].
    let region = selected.values.get("region").cloned().or_else(|| {
        sections.iter().find(|section| section.name == "DEFAULT").and_then(|section| section.values.get("region").cloned())
    });
    Ok(OciContext { profile, profile_source, region })
}

fn resolve(request: ContextRequest) -> ResolvedContexts {
    let mut result = ResolvedContexts::default();
    let cwd = Path::new(&request.cwd);
    if !valid_path(&request.cwd) || !cwd.is_absolute() {
        let reason = "The terminal has not reported a valid absolute working directory.";
        if request.kubernetes {
            result.kubernetes_reason = Some(reason.into());
        }
        if request.docker {
            result.docker_reason = Some(reason.into());
        }
        for (requested, slot) in [
            (request.aws, &mut result.aws_reason),
            (request.gcloud, &mut result.gcloud_reason),
            (request.terraform, &mut result.terraform_reason),
            (request.azure, &mut result.azure_reason),
            (request.oci, &mut result.oci_reason),
        ] {
            if requested {
                *slot = Some(reason.into());
            }
        }
        return result;
    }
    if request.kubernetes {
        match resolve_kubernetes(&request, cwd) {
            Ok(context) => result.kubernetes = Some(context),
            Err(reason) => result.kubernetes_reason = Some(reason.into()),
        }
    }
    if request.docker {
        match resolve_docker(&request, cwd) {
            Ok(context) => result.docker = Some(context),
            Err(reason) => result.docker_reason = Some(reason.into()),
        }
    }
    if request.aws {
        match resolve_aws(&request, cwd) {
            Ok(context) => result.aws = Some(context),
            Err(reason) => result.aws_reason = Some(reason.into()),
        }
    }
    if request.gcloud {
        match resolve_gcloud(&request, cwd) {
            Ok(context) => result.gcloud = Some(context),
            Err(reason) => result.gcloud_reason = Some(reason.into()),
        }
    }
    if request.terraform {
        match resolve_terraform(&request, cwd) {
            Ok(context) => result.terraform = Some(context),
            Err(reason) => result.terraform_reason = Some(reason.into()),
        }
    }
    if request.azure {
        match resolve_azure(&request, cwd) {
            Ok(context) => result.azure = Some(context),
            Err(reason) => result.azure_reason = Some(reason.into()),
        }
    }
    if request.oci {
        match resolve_oci(&request, cwd) {
            Ok(context) => result.oci = Some(context),
            Err(reason) => result.oci_reason = Some(reason.into()),
        }
    }
    result
}

#[tauri::command]
pub async fn terminal_resolve_contexts(
    request: ContextRequest,
) -> Result<ResolvedContexts, String> {
    tauri::async_runtime::spawn_blocking(move || resolve(request))
        .await
        .map_err(|_| "Terminal configuration inspection could not complete.".to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT_FIXTURE: AtomicU64 = AtomicU64::new(0);

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "husk-terminal-context-test-{}-{}",
                std::process::id(),
                NEXT_FIXTURE.fetch_add(1, Ordering::Relaxed)
            ));
            std::fs::create_dir(&path).unwrap();
            Self(path)
        }

        fn file(&self, name: &str, contents: impl AsRef<[u8]>) -> String {
            let path = self.0.join(name);
            std::fs::write(&path, contents).unwrap();
            path.to_str().unwrap().to_owned()
        }

        fn request(&self) -> ContextRequest {
            ContextRequest {
                cwd: self.0.to_str().unwrap().to_owned(),
                kubeconfig: None,
                default_kubeconfig_path: None,
                docker_config: None,
                docker_context: None,
                docker_host: false,
                kubernetes: true,
                docker: true,
                ..ContextRequest::default()
            }
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn path_list(paths: &[&str]) -> String {
        std::env::join_paths(paths).unwrap().into_string().unwrap()
    }

    #[test]
    fn parses_quoted_flow_style_aliases_and_json_without_reading_credentials() {
        let fixture = Fixture::new();
        let marker = fixture.0.join("must-not-exist");
        let config = fixture.file("config", format!(
            "current-context: 'team: prod'\ncontexts:\n- name: &selected 'team: prod'\n  context: {{namespace: 'payments', cluster: cluster1, user: ignored}}\n- name: alternate\n  context: {{namespace: archive}}\nusers:\n- name: ignored\n  user:\n    token: super-secret\n    client-key: /never/read/me\n    exec:\n      command: touch\n      args: ['{}']\nclusters:\n- name: cluster1\n  cluster: {{server: 'https://must-not-contact.invalid', certificate-authority: /never/read/me}}\n",
            marker.display()
        ));
        let mut request = fixture.request();
        request.kubeconfig = Some(config);
        let result = resolve(request);
        let context = result.kubernetes.unwrap();
        assert_eq!(context.context, "team: prod");
        assert_eq!(context.namespace.as_deref(), Some("payments"));
        assert_eq!(context.source, "config");
        assert!(!marker.exists());
        let mut request = fixture.request();
        request.kubeconfig = Some(fixture.file(
            "json",
            r#"{"current-context":"json","contexts":[{"name":"json","context":{}}]}"#,
        ));
        assert_eq!(resolve(request).kubernetes.unwrap().context, "json");
    }

    #[test]
    fn yaml_aliases_are_supported_for_selected_context_and_namespace() {
        let fixture = Fixture::new();
        let mut request = fixture.request();
        request.kubeconfig = Some(fixture.file("config", "current-context: &name staging\ncontexts:\n- name: *name\n  context: &details {namespace: payments}\n- name: other\n  context: *details\n"));
        let selected = resolve(request).kubernetes.unwrap();
        assert_eq!(selected.context, "staging");
        assert_eq!(selected.namespace.as_deref(), Some("payments"));
    }

    #[test]
    fn kube_merge_uses_first_value_and_whole_context_not_later_namespace() {
        let fixture = Fixture::new();
        let first = fixture.file(
            "first",
            "current-context: staging\ncontexts:\n- name: staging\n  context: {}\n",
        );
        let second = fixture.file("second", "current-context: prod\ncontexts:\n- name: staging\n  context: {namespace: not-this}\n- name: prod\n  context: {namespace: not-this-either}\n");
        let mut request = fixture.request();
        request.kubeconfig = Some(path_list(&[&first, &second]));
        let selected = resolve(request).kubernetes.unwrap();
        assert_eq!(selected.context, "staging");
        assert_eq!(selected.namespace.as_deref(), Some("default"));
    }

    #[test]
    fn kube_merge_can_find_context_in_later_file_and_ignore_missing_entries() {
        let fixture = Fixture::new();
        let first = fixture.file("first", "current-context: staging\n");
        let second = fixture.file(
            "second",
            "contexts:\n- name: staging\n  context: {namespace: payments}\n",
        );
        let mut request = fixture.request();
        request.kubeconfig = Some(path_list(&["", "missing", &first, &second, ""]));
        assert_eq!(
            resolve(request).kubernetes.unwrap().namespace.as_deref(),
            Some("payments")
        );
    }

    #[test]
    fn relative_paths_are_resolved_only_from_the_terminal_cwd() {
        let fixture = Fixture::new();
        fixture.file(
            "relative",
            "current-context: local\ncontexts: [{name: local, context: {}}]\n",
        );
        let mut request = fixture.request();
        request.kubeconfig = Some("relative".into());
        assert_eq!(resolve(request).kubernetes.unwrap().context, "local");
        let mut request = fixture.request();
        request.kubeconfig = Some("relative".into());
        request.cwd = "relative-cwd".into();
        let result = resolve(request);
        assert!(result.kubernetes.is_none());
        assert!(result.kubernetes_reason.unwrap().contains("absolute"));
    }

    #[test]
    fn absent_or_empty_exports_only_use_the_reported_default() {
        let fixture = Fixture::new();
        let default = fixture.file(
            "default",
            "current-context: local\ncontexts: [{name: local, context: {}}]\n",
        );
        for exported in [None, Some(String::new())] {
            let mut request = fixture.request();
            request.kubeconfig = exported;
            request.default_kubeconfig_path = Some(default.clone());
            assert_eq!(resolve(request).kubernetes.unwrap().context, "local");
        }
        let mut request = fixture.request();
        request.default_kubeconfig_path = Some(default);
        request.kubeconfig = Some(path_list(&["", ""]));
        assert!(resolve(request).kubernetes.is_none());
        let result = resolve(fixture.request());
        assert!(result.kubernetes.is_none());
        assert!(result.docker.is_none());
    }

    #[test]
    fn missing_or_malformed_selected_context_never_invents_a_default() {
        let fixture = Fixture::new();
        for contents in [
            "",
            "{}",
            "current-context: absent\ncontexts: []",
            "current-context: absent\ncontexts: [{name: absent}]",
            "current-context: absent\ncontexts: [{name: absent, context: null}]",
            "current-context: local\ncontexts: [{name: local, context: {}}, {name: local, context: {}}]",
        ] {
            let mut request = fixture.request();
            request.kubeconfig = Some(fixture.file("config", contents));
            let result = resolve(request);
            assert!(result.kubernetes.is_none(), "unexpected context from {contents}");
            assert!(result.kubernetes_reason.is_some());
        }
    }

    #[test]
    fn malformed_later_file_invalidates_the_entire_kube_merge_and_hides_parser_data() {
        let fixture = Fixture::new();
        let valid = fixture.file(
            "valid",
            "current-context: local\ncontexts: [{name: local, context: {}}]",
        );
        let invalid = fixture.file("invalid", "current-context: [secret-value\n");
        let mut request = fixture.request();
        request.kubeconfig = Some(path_list(&[&valid, &invalid]));
        let result = resolve(request);
        assert!(result.kubernetes.is_none());
        assert!(!serde_json::to_string(&result)
            .unwrap()
            .contains("secret-value"));
    }

    #[test]
    fn docker_shell_context_beats_configuration_without_reading_it() {
        let fixture = Fixture::new();
        let mut request = fixture.request();
        request.docker_context = Some("orbstack".into());
        request.docker_config = Some("missing".into());
        let selected = resolve(request).docker.unwrap();
        assert_eq!(selected.context, "orbstack");
        assert_eq!(selected.source, "shell");
    }

    #[test]
    fn docker_host_beats_a_named_shell_context_as_docker_does() {
        let fixture = Fixture::new();
        let mut request = fixture.request();
        request.docker_context = Some("orbstack".into());
        request.docker_host = true;
        let result = resolve(request);
        assert!(result.docker.is_none());
        assert!(result.docker_reason.unwrap().starts_with("DOCKER_HOST"));
    }

    #[test]
    fn docker_host_suppresses_saved_context_without_exposing_endpoint() {
        let fixture = Fixture::new();
        fixture.file("config.json", r#"{"currentContext":"orbstack"}"#);
        let mut request = fixture.request();
        request.docker_config = Some(fixture.0.to_str().unwrap().into());
        request.docker_host = true;
        let result = resolve(request);
        assert!(result.docker.is_none());
        assert!(result.docker_reason.unwrap().starts_with("DOCKER_HOST"));
    }

    #[test]
    fn docker_reads_only_selected_context_and_ignores_credentials_and_helpers() {
        let fixture = Fixture::new();
        fixture.file("config.json", r#"{"currentContext":"orbstack","credsStore":"must-not-execute","auths":{"secret-registry":{"auth":"secret-value"}}}"#);
        let mut request = fixture.request();
        request.docker_config = Some(fixture.0.to_str().unwrap().into());
        let result = resolve(request);
        assert_eq!(result.docker.as_ref().unwrap().context, "orbstack");
        assert_eq!(result.docker.as_ref().unwrap().source, "config");
        assert!(!serde_json::to_string(&result).unwrap().contains("secret"));
    }

    #[test]
    fn docker_does_not_invent_default_but_accepts_an_explicit_default() {
        let fixture = Fixture::new();
        for contents in ["{}", r#"{"currentContext":""}"#, "not JSON"] {
            fixture.file("config.json", contents);
            let mut request = fixture.request();
            request.docker_config = Some(fixture.0.to_str().unwrap().into());
            assert!(resolve(request).docker.is_none());
        }
        fixture.file("config.json", r#"{"currentContext":"default"}"#);
        let mut request = fixture.request();
        request.docker_config = Some(fixture.0.to_str().unwrap().into());
        assert_eq!(resolve(request).docker.unwrap().context, "default");
    }

    #[test]
    fn unrequested_integrations_are_not_read_or_reported() {
        let fixture = Fixture::new();
        let mut request = fixture.request();
        request.kubernetes = false;
        request.docker = false;
        request.cwd = "invalid".into();
        request.kubeconfig = Some("/must/not/be/read".into());
        request.docker_context = Some("must-not-appear".into());
        let result = resolve(request);
        assert!(result.kubernetes.is_none());
        assert!(result.docker.is_none());
        assert!(result.kubernetes_reason.is_none());
        assert!(result.docker_reason.is_none());
    }

    #[test]
    fn rejects_control_characters_bidi_and_oversized_labels_or_paths() {
        let fixture = Fixture::new();
        for value in [
            "bad\nlabel".into(),
            "bad\u{202e}label".into(),
            "x".repeat(MAX_LABEL_BYTES + 1),
        ] {
            let mut request = fixture.request();
            request.docker_context = Some(value);
            assert!(resolve(request).docker.is_none());
        }
        for value in ["bad\npath".into(), "x".repeat(MAX_PATH_BYTES + 1)] {
            let mut request = fixture.request();
            request.kubeconfig = Some(value);
            assert!(resolve(request).kubernetes.is_none());
        }
    }

    #[test]
    fn rejects_directories_oversized_files_and_too_many_paths() {
        let fixture = Fixture::new();
        let mut request = fixture.request();
        request.kubeconfig = Some(fixture.0.to_str().unwrap().into());
        assert!(resolve(request).kubernetes.is_none());
        let oversized = fixture.file("large", vec![b' '; MAX_FILE_BYTES as usize + 1]);
        let mut request = fixture.request();
        request.kubeconfig = Some(oversized);
        assert!(resolve(request).kubernetes.is_none());
        let mut request = fixture.request();
        request.kubeconfig = Some(path_list(&vec!["missing"; MAX_CONFIG_PATHS + 1]));
        assert!(resolve(request).kubernetes.is_none());
    }

    #[test]
    fn recursive_yaml_aliases_fail_safely_without_returning_parser_contents() {
        let fixture = Fixture::new();
        let mut request = fixture.request();
        request.kubeconfig = Some(fixture.file(
            "config",
            "current-context: secret-value\ncontexts: &loop [*loop]\n",
        ));
        let result = resolve(request);
        assert!(result.kubernetes.is_none());
        assert!(!serde_json::to_string(&result)
            .unwrap()
            .contains("secret-value"));
    }

    #[test]
    fn yaml_aliases_cannot_amplify_labels_or_context_allocations_without_bounds() {
        let fixture = Fixture::new();
        let mut request = fixture.request();
        request.kubeconfig = Some(fixture.file(
            "config",
            format!(
                "secret: &large '{}'\ncurrent-context: *large\ncontexts: []\n",
                "x".repeat(MAX_LABEL_BYTES + 1)
            ),
        ));
        assert!(resolve(request).kubernetes.is_none());
        let mut request = fixture.request();
        request.kubeconfig = Some(fixture.file("config", format!(
            "selected: &entry {{name: local, context: {{}}}}\ncurrent-context: local\ncontexts: [{}]\n", vec!["*entry"; MAX_CONTEXTS + 1].join(",")
        )));
        let started = std::time::Instant::now();
        assert!(resolve(request).kubernetes.is_none());
        assert!(started.elapsed() < std::time::Duration::from_secs(1));
    }

    #[test]
    fn unsupported_yaml_merge_keys_fail_closed_instead_of_inventing_namespace() {
        let fixture = Fixture::new();
        for contents in [
            "defaults: &defaults {namespace: actual}\ncurrent-context: local\ncontexts: [{name: local, context: {<<: *defaults}}]",
            "defaults: &defaults {current-context: actual}\n<<: *defaults\ncontexts: [{name: local, context: {}}]",
            "current-context: local\ncontexts: [{name: local, context: {<<: null}}]",
        ] {
            let mut request = fixture.request();
            request.kubeconfig = Some(fixture.file("config", contents));
            let result = resolve(request);
            assert!(result.kubernetes.is_none());
            assert!(result.kubernetes_reason.unwrap().contains("merge keys"));
        }
    }

    #[test]
    fn non_string_yaml_and_json_labels_are_not_coerced_into_contexts() {
        let fixture = Fixture::new();
        for contents in [
            "current-context: 123\ncontexts: [{name: 123, context: {}}]",
            "current-context: local\ncontexts: [{name: local, context: {namespace: true}}]",
            "current-context: !untrusted local\ncontexts: [{name: local, context: {}}]",
        ] {
            let mut request = fixture.request();
            request.kubeconfig = Some(fixture.file("config", contents));
            assert!(resolve(request).kubernetes.is_none());
        }
        fixture.file("config.json", r#"{"currentContext":123}"#);
        let mut request = fixture.request();
        request.docker_config = Some(fixture.0.to_str().unwrap().into());
        assert!(resolve(request).docker.is_none());
    }

    #[cfg(unix)]
    #[test]
    fn rejects_fifos_devices_and_symlinks_to_them_without_waiting() {
        use std::ffi::CString;
        use std::os::unix::fs::symlink;
        let fixture = Fixture::new();
        let fifo = fixture.0.join("fifo");
        let c_path = CString::new(fifo.to_str().unwrap()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(c_path.as_ptr(), 0o600) }, 0);
        let link = fixture.0.join("linked-fifo");
        symlink(&fifo, &link).unwrap();
        let started = std::time::Instant::now();
        for path in [fifo.as_path(), link.as_path(), Path::new("/dev/null")] {
            assert!(read_config(path).is_err());
        }
        assert!(started.elapsed() < std::time::Duration::from_secs(1));
    }

    #[cfg(unix)]
    #[test]
    fn normal_config_symlinks_remain_supported() {
        let fixture = Fixture::new();
        let real = fixture.file(
            "real",
            "current-context: local\ncontexts: [{name: local, context: {}}]",
        );
        std::os::unix::fs::symlink(real, fixture.0.join("link")).unwrap();
        let mut request = fixture.request();
        request.kubeconfig = Some("link".into());
        assert_eq!(resolve(request).kubernetes.unwrap().context, "local");
    }

    // ── Version 2: cloud and Terraform labels ──────────────────────────────

    impl Fixture {
        fn dir(&self, name: &str) -> String {
            let path = self.0.join(name);
            std::fs::create_dir_all(&path).unwrap();
            path.to_str().unwrap().to_owned()
        }

        fn cloud(&self) -> ContextRequest {
            ContextRequest {
                cwd: self.0.to_str().unwrap().to_owned(),
                home: Some(self.dir("home")),
                aws: true,
                gcloud: true,
                terraform: true,
                azure: true,
                oci: true,
                ..ContextRequest::default()
            }
        }
    }

    fn json(result: &ResolvedContexts) -> String {
        serde_json::to_string(result).unwrap()
    }

    #[test]
    fn a_version_one_request_still_deserializes_and_resolves_nothing_new() {
        let request: ContextRequest = serde_json::from_str(r#"{"cwd":"/fixture","kubeconfig":null,"defaultKubeconfigPath":null,"dockerConfig":null,"dockerContext":null,"dockerHost":false,"kubernetes":false,"docker":false}"#).unwrap();
        let result = resolve(request);
        assert!(result.aws.is_none() && result.aws_reason.is_none());
        assert!(result.gcloud.is_none() && result.terraform.is_none() && result.azure.is_none() && result.oci.is_none());
        assert!(serde_json::from_str::<ContextRequest>(r#"{"cwd":"/f","kubeconfig":null,"defaultKubeconfigPath":null,"dockerConfig":null,"dockerContext":null,"dockerHost":false,"kubernetes":false,"docker":false,"awsSecretAccessKey":"x"}"#).is_err());
    }

    #[test]
    fn aws_profile_region_and_account_come_from_the_config_file_never_credentials() {
        let fixture = Fixture::new();
        let home = fixture.dir("home/.aws");
        std::fs::write(format!("{home}/config"), "[default]\nregion = us-east-2\n\n[profile fixture-dev]\ns3 =\n    region = nested-not-this\n# region = commented\nregion=eu-west-1\nsso_account_id = 123456789012\naws_secret_access_key = config-secret\n").unwrap();
        std::fs::write(format!("{home}/credentials"), "[fixture-dev]\naws_secret_access_key = credentials-secret\n[credentials-only]\naws_access_key_id = AKIAFIXTURE\n").unwrap();
        let mut request = fixture.cloud();
        request.aws_profile = Some("fixture-dev".into());
        let result = resolve(request);
        assert_eq!(result.aws, Some(AwsContext { profile: "fixture-dev".into(), profile_source: "shell", profile_found: true, region: Some("eu-west-1".into()), region_source: Some("config"), account: Some("123456789012".into()), environment_credentials: false }));
        assert!(!json(&result).contains("secret") && !json(&result).contains("AKIA"));

        let default = resolve(fixture.cloud()).aws.unwrap();
        assert_eq!((default.profile.as_str(), default.profile_source, default.region.as_deref()), ("default", "default", Some("us-east-2")));

        // A profile defined only in the credentials file is shown, but not found in config.
        let mut request = fixture.cloud();
        request.aws_profile = Some("credentials-only".into());
        let only = resolve(request).aws.unwrap();
        assert!(!only.profile_found && only.region.is_none() && only.account.is_none());
    }

    #[test]
    fn aws_default_profile_counts_alone_or_in_agreement_and_never_picks_a_side() {
        let fixture = Fixture::new();
        fixture.file("aws-config", "[profile legacy]\nregion = eu-west-1\n[profile current]\nregion = us-east-2\n");
        let request = |profile: Option<&str>, legacy: Option<&str>| {
            let mut request = fixture.cloud();
            request.aws_config_file = Some("aws-config".into());
            request.aws_profile = profile.map(Into::into);
            request.aws_default_profile = legacy.map(Into::into);
            resolve(request)
        };
        let alone = request(None, Some("legacy")).aws.unwrap();
        assert_eq!((alone.profile.as_str(), alone.profile_source, alone.region.as_deref()), ("legacy", "shell", Some("eu-west-1")));
        let agreed = request(Some("current"), Some("current")).aws.unwrap();
        assert_eq!((agreed.profile.as_str(), agreed.profile_source), ("current", "shell"));
        // The AWS CLI would use legacy and most SDKs current: no profile is named.
        let split = request(Some("current"), Some("legacy"));
        assert!(split.aws.is_none());
        assert_eq!(split.aws_reason.as_deref(), Some("AWS_PROFILE and AWS_DEFAULT_PROFILE name different profiles in this terminal, and AWS tools disagree on which one wins."));
        assert_eq!(request(None, Some("bad\u{0007}")).aws_reason.as_deref(), Some("The terminal reported an unsupported AWS profile name."));
    }

    #[test]
    fn aws_shell_region_wins_role_arn_names_the_account_and_environment_keys_claim_none() {
        let fixture = Fixture::new();
        fixture.file("aws-config", "[profile ops]\nregion = eu-west-1\nrole_arn = arn:aws:iam::210987654321:role/fixture\n");
        let mut request = fixture.cloud();
        request.aws_profile = Some("ops".into());
        request.aws_config_file = Some("aws-config".into());
        request.aws_region = Some("ap-south-1".into());
        let context = resolve(request).aws.unwrap();
        assert_eq!((context.region.as_deref(), context.region_source), (Some("ap-south-1"), Some("shell")));
        assert_eq!(context.account.as_deref(), Some("210987654321"));

        let mut request = fixture.cloud();
        request.aws_profile = Some("ops".into());
        request.aws_config_file = Some("aws-config".into());
        request.aws_environment_credentials = true;
        let context = resolve(request).aws.unwrap();
        assert!(context.environment_credentials && context.account.is_none());
        assert_eq!(context.region.as_deref(), Some("eu-west-1"));
    }

    #[test]
    fn ini_parsing_keeps_only_allowlisted_labels_and_never_credentials() {
        let sections = parse_ini(b"\xef\xbb\xbf[profile a]\nRegion = eu-west-1\naws_secret_access_key = s3cr3t\naws_session_token = t0ken\nkey_file = /k.pem\nregion = later-ignored\nproject = bad\x07label\n").unwrap();
        assert_eq!(sections.len(), 1);
        assert_eq!(sections[0].name, "profile a");
        let mut keys: Vec<_> = sections[0].values.iter().map(|(key, value)| (*key, value.as_str())).collect();
        keys.sort();
        assert_eq!(keys, vec![("region", "eu-west-1")]);
        assert!(parse_ini(b"[a]\n\xff\n").is_err());
        let many = "[s]\n".repeat(MAX_CONTEXTS + 1);
        assert!(parse_ini(many.as_bytes()).is_err());
    }

    #[test]
    fn aws_accounts_must_be_twelve_digits_from_the_named_fields() {
        let fixture = Fixture::new();
        fixture.file("aws-config", "[profile odd]\nsso_account_id = not-an-account\nrole_arn = arn:aws:iam::1234:role/fixture\n[profile arn]\nrole_arn = arn:aws:iam:eu:999988887777:role/x\n");
        for (profile, account) in [("odd", None), ("arn", Some("999988887777"))] {
            let mut request = fixture.cloud();
            request.aws_profile = Some(profile.into());
            request.aws_config_file = Some("aws-config".into());
            assert_eq!(resolve(request).aws.unwrap().account.as_deref(), account, "{profile}");
        }
    }

    #[test]
    fn cloud_defaults_need_the_shells_exported_absolute_home() {
        let fixture = Fixture::new();
        let mut request = fixture.cloud();
        request.home = None;
        let result = resolve(request);
        for reason in [&result.aws_reason, &result.gcloud_reason, &result.azure_reason, &result.oci_reason] {
            assert_eq!(reason.as_deref(), Some("This terminal has not reported an exported home folder."));
        }
        let mut request = fixture.cloud();
        request.home = Some("relative/home".into());
        assert_eq!(resolve(request).aws_reason.as_deref(), Some("The terminal reported an unsupported home folder."));
        let mut request = fixture.cloud();
        request.cwd = "relative".into();
        let result = resolve(request);
        assert!(result.terraform_reason.unwrap().contains("absolute working directory"));
    }

    #[test]
    fn gcloud_reads_the_active_configuration_and_its_properties_only() {
        let fixture = Fixture::new();
        let gcloud = fixture.dir("home/.config/gcloud/configurations");
        std::fs::write(fixture.0.join("home/.config/gcloud/active_config"), "fixture-config\n").unwrap();
        std::fs::write(format!("{gcloud}/config_fixture-config"), "[core]\naccount = person@example.invalid\nproject = fixture-project\n[compute]\nregion = europe-west4\n").unwrap();
        std::fs::write(fixture.0.join("home/.config/gcloud/credentials.db"), "credential-secret").unwrap();
        let result = resolve(fixture.cloud());
        assert_eq!(result.gcloud, Some(GcloudContext { configuration: "fixture-config".into(), configuration_source: "config", project: Some("fixture-project".into()), project_source: Some("config"), region: Some("europe-west4".into()) }));
        assert!(!json(&result).contains("example.invalid") && !json(&result).contains("secret"));

        let mut request = fixture.cloud();
        request.gcloud_project = Some("override-project".into());
        let context = resolve(request).gcloud.unwrap();
        assert_eq!((context.project.as_deref(), context.project_source), (Some("override-project"), Some("shell")));

        let mut request = fixture.cloud();
        request.gcloud_configuration = Some("missing".into());
        assert_eq!(resolve(request).gcloud_reason.as_deref(), Some("The selected gcloud configuration does not exist."));
    }

    #[test]
    fn gcloud_configuration_names_never_leave_the_configurations_folder() {
        let fixture = Fixture::new();
        fixture.dir("home/.config/gcloud/configurations");
        fixture.file("config_x", "[core]\nproject = outside\n");
        for name in ["../../config_x", "Fixture", "1abc", "a/b", "a.b", &"a".repeat(65)] {
            let mut request = fixture.cloud();
            request.gcloud_configuration = Some(name.to_owned());
            assert_eq!(resolve(request).gcloud_reason.as_deref(), Some("The active gcloud configuration has an unsupported name."), "{name}");
        }
        std::fs::write(fixture.0.join("home/.config/gcloud/active_config"), "../../config_x\n").unwrap();
        assert!(resolve(fixture.cloud()).gcloud.is_none());
    }

    #[test]
    fn terraform_workspace_comes_from_the_shell_or_the_data_folder() {
        let fixture = Fixture::new();
        assert_eq!(resolve(fixture.cloud()).terraform_reason.as_deref(), Some("This folder has not been initialized for Terraform."));
        fixture.dir(".terraform");
        assert_eq!(resolve(fixture.cloud()).terraform, Some(TerraformContext { workspace: "default".into(), source: "default" }));
        fixture.file(".terraform/environment", "staging\n");
        assert_eq!(resolve(fixture.cloud()).terraform, Some(TerraformContext { workspace: "staging".into(), source: "config" }));
        let mut request = fixture.cloud();
        request.terraform_workspace = Some("from-shell".into());
        assert_eq!(resolve(request).terraform, Some(TerraformContext { workspace: "from-shell".into(), source: "shell" }));
        fixture.dir("tf-data");
        fixture.file("tf-data/environment", "custom-data\n");
        let mut request = fixture.cloud();
        request.terraform_data_dir = Some("./tf-data".into());
        assert_eq!(resolve(request).terraform.unwrap().workspace, "custom-data");
        fixture.file(".terraform/environment", "bad\u{202e}name\n");
        assert_eq!(resolve(fixture.cloud()).terraform_reason.as_deref(), Some("The Terraform workspace file holds an unsupported name."));
    }

    #[test]
    fn azure_names_the_default_subscription_and_never_the_signed_in_user() {
        let fixture = Fixture::new();
        let azure = fixture.dir("home/.azure");
        let profile = "\u{feff}{\"installationId\":\"x\",\"subscriptions\":[{\"id\":\"00000000-0000-0000-0000-000000000001\",\"name\":\"Fixture Dev\",\"isDefault\":false,\"user\":{\"name\":\"person@example.invalid\",\"type\":\"user\"}},{\"id\":\"00000000-0000-0000-0000-000000000002\",\"name\":\"Fixture Prod\",\"isDefault\":true,\"tenantId\":\"t\",\"user\":{\"name\":\"person@example.invalid\",\"type\":\"user\"}}]}";
        std::fs::write(format!("{azure}/azureProfile.json"), profile).unwrap();
        std::fs::write(format!("{azure}/msal_token_cache.json"), "token-secret").unwrap();
        let result = resolve(fixture.cloud());
        assert_eq!(result.azure, Some(AzureContext { subscription: "Fixture Prod".into(), subscription_id: Some("00000000-0000-0000-0000-000000000002".into()), source: "config" }));
        assert!(!json(&result).contains("example.invalid") && !json(&result).contains("secret"));
        std::fs::write(format!("{azure}/azureProfile.json"), "{\"subscriptions\":[{\"name\":\"a\",\"isDefault\":false}]}").unwrap();
        assert_eq!(resolve(fixture.cloud()).azure_reason.as_deref(), Some("No default Azure subscription is set in this terminal's Azure configuration."));
        std::fs::write(format!("{azure}/azureProfile.json"), "{\"subscriptions\":[{\"name\":\"  \",\"isDefault\":true}]}").unwrap();
        assert_eq!(resolve(fixture.cloud()).azure_reason.as_deref(), Some("The default Azure subscription has an unsupported name."));
        std::fs::write(format!("{azure}/azureProfile.json"), "{\"subscriptions\":[{\"name\":\"x\\u202ey\",\"isDefault\":true}]}").unwrap();
        assert_eq!(resolve(fixture.cloud()).azure_reason.as_deref(), Some("The Azure profile could not be parsed safely."));
        std::fs::write(format!("{azure}/azureProfile.json"), "{\"subscriptions\":[{\"name\":42,\"isDefault\":true}]}").unwrap();
        assert_eq!(resolve(fixture.cloud()).azure_reason.as_deref(), Some("The Azure profile could not be parsed safely."));
    }

    #[test]
    fn oci_profile_region_inherits_from_default_and_key_settings_are_never_kept() {
        let fixture = Fixture::new();
        let oci = fixture.dir("home/.oci");
        std::fs::write(format!("{oci}/config"), "[DEFAULT]\nregion=eu-frankfurt-1\nkey_file=/never/read/key.pem\npass_phrase=oci-secret\n[FIXTURE]\nregion = uk-london-1\n[INHERITS]\nuser=ocid1.user.oc1..fixture\n").unwrap();
        let result = resolve(fixture.cloud());
        assert_eq!(result.oci, Some(OciContext { profile: "DEFAULT".into(), profile_source: "default", region: Some("eu-frankfurt-1".into()) }));
        assert!(!json(&result).contains("secret") && !json(&result).contains("key.pem"));
        let mut request = fixture.cloud();
        request.oci_profile = Some("FIXTURE".into());
        assert_eq!(resolve(request).oci.unwrap().region.as_deref(), Some("uk-london-1"));
        let mut request = fixture.cloud();
        request.oci_profile = Some("INHERITS".into());
        assert_eq!(resolve(request).oci.unwrap().region.as_deref(), Some("eu-frankfurt-1"));
        let mut request = fixture.cloud();
        request.oci_profile = Some("MISSING".into());
        assert_eq!(resolve(request).oci_reason.as_deref(), Some("The selected OCI profile is not in this terminal's OCI configuration."));
    }

    #[test]
    fn only_requested_tools_are_resolved_and_unsafe_selectors_are_refused() {
        let fixture = Fixture::new();
        let mut request = fixture.cloud();
        request.aws = false;
        request.oci = false;
        let result = resolve(request);
        assert!(result.aws.is_none() && result.aws_reason.is_none() && result.oci.is_none() && result.oci_reason.is_none());
        let mut request = fixture.cloud();
        request.aws_profile = Some("bad\u{0007}".into());
        request.oci_profile = Some("x".repeat(MAX_LABEL_BYTES + 1));
        let result = resolve(request);
        assert_eq!(result.aws_reason.as_deref(), Some("The terminal reported an unsupported AWS profile name."));
        assert_eq!(result.oci_reason.as_deref(), Some("The terminal reported an unsupported OCI profile name."));
    }
}
