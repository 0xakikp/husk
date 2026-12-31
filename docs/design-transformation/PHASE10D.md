# Phase 10D · build, verify, deploy and operate · in progress

Authorised by the continuous development authorization. Scope: [roadmap](ENGINEERING_ROADMAP.md) §9, §10 and the Context Bar's 10D items, and Production Guard's verified target information for Kubernetes, cloud and Terraform ([PRODUCTION_GUARD.md](PRODUCTION_GUARD.md)). The existing Context Bar, terminal capture and `terminal_resolve_contexts` command are extended, not replaced: there is no second status system and no new native command. Evidence: `design/review/phase10d/`.

## 1. Local cloud, Terraform and Python context (lead stream, 2026-12-24)

The Context Bar read only Kubernetes and Docker configuration at the prompt ([PHASE08C.md](PHASE08C.md) §Context Bar). For AWS, Google Cloud, Terraform, Azure, Oracle Cloud, Conda and virtualenvs it showed only what a command's own flags selected. 10D adds the configuration those tools would use for the next command, under the same rules:

- read only at a local prompt;
- fingerprinted against the capture, so a late answer is dropped;
- local scope only: an SSH or unknown shell never inherits local defaults;
- no stale command override is ever treated as current;
- configured never means signed in or connected.

### Capture: OSC 781 version 2

Each shell integration (zsh, bash, fish, PowerShell) now reports `husk;context;2;…` with 20 fields. The first five are version 1's (kubeconfig, default kubeconfig path, Docker config, Docker context, whether `DOCKER_HOST` is set). The rest are:

- the exported, absolute `HOME`;
- the AWS profile: `AWS_PROFILE`, then, after a bare comma and only when it is exported, `AWS_DEFAULT_PROFILE`. AWS tools disagree on which of the two wins: the AWS CLI prefers `AWS_DEFAULT_PROFILE`, most SDKs `AWS_PROFILE`. Encoding never produces a bare comma, and a field without one parses as before (Phase 12);
- `AWS_CONFIG_FILE` and the region (`AWS_REGION`, else `AWS_DEFAULT_REGION`);
- one flag for whether `AWS_ACCESS_KEY_ID` is exported, never its value;
- `CLOUDSDK_CONFIG`, `CLOUDSDK_ACTIVE_CONFIG_NAME` and `CLOUDSDK_CORE_PROJECT`;
- `TF_WORKSPACE` and `TF_DATA_DIR`;
- `CONDA_DEFAULT_ENV` and `VIRTUAL_ENV`;
- `AZURE_CONFIG_DIR`;
- `OCI_CLI_PROFILE` and `OCI_CLI_CONFIG_FILE`.

These rules apply:

- **Exported values only.** A shell variable that is set but not exported is ignored, as the CLI would never see it. Arrays are never values.
- **Names and paths, never credentials.** No secret, session token, key file, client secret or `GOOGLE_APPLICATION_CREDENTIALS` is read. A test runs zsh and bash with each of these exported and checks that none reaches the output.
- **Limits.** Names are at most 1 KiB, paths 8 KiB and the record 24 KiB. Control characters are rejected, and an SSH shell reports `unavailable`. The shells count sizes exactly as the parser does. A boundary test checks that zsh and bash agree with it at 24,576 bytes.
- **Compatibility.** Version 1 records still parse, with every version 2 field empty. A shell started before the update keeps working until it is reopened.

### Resolution: `terminal_resolve_contexts`

The request gains optional fields, so a version 1 request still deserializes. `deny_unknown_fields` still refuses anything else. Each tool is resolved only when the renderer asks for it, which happens only for a pinned or observed tool. Each answer is either a label or a reason.

| Tool | Reads | Never reads | Label |
|---|---|---|---|
| AWS | the config file (`AWS_CONFIG_FILE`, else `~/.aws/config`): the profile's section | the credentials file, SSO caches | profile, region (shell first), account from `sso_account_id` or `role_arn` (12 digits only) |
| Google Cloud | `active_config`, then `configurations/config_<name>` | `credentials.db`, `access_tokens.db`, the account property | configuration, project (`CLOUDSDK_CORE_PROJECT` first), `[compute] region` |
| Terraform | `TF_WORKSPACE`, else `<data dir>/environment` (`TF_DATA_DIR`, else `.terraform` in the cwd) | state, backends, variables | workspace; `default` when the folder is initialized and no workspace is selected |
| Azure | `azureProfile.json` (`AZURE_CONFIG_DIR`, else `~/.azure`) | the token cache, the signed-in user | default subscription name and id |
| Oracle Cloud | the config file (`OCI_CLI_CONFIG_FILE`, else `~/.oci/config`) | key files, pass phrases, user and tenancy | profile and region, inherited from `[DEFAULT]` |
| Conda, virtualenv | nothing: the shell's own exports | — | environment name; the virtualenv's folder, with its parent when the name is generic (`api/.venv`) |

How the files are read:

- **Through the existing bounded reader.** Every file read uses the one kubeconfig and Docker config already use. It accepts only a regular file of at most 1 MiB, opened without blocking. The opened file is checked again, so a file swapped for a FIFO or device in between is refused.
- **INI files.**
  - Only `region`, `sso_account_id`, `role_arn` and `project` are kept, as labels.
  - Every other key, credentials included, is skipped without being stored.
  - Indented lines (AWS nested settings) never count as a section's keys.
  - The first value wins.
  - At most 4,096 sections are read.
- **Defaults need the exported home.** A default location is used only when the shell exported an absolute `HOME`. Glyph's own home is never used. A relative explicit path resolves against the terminal's reported cwd.
- **gcloud configuration names** must look like gcloud's (lowercase letter first, then lowercase letters, digits and hyphens, at most 64). The name becomes part of a path, so `../` and anything else cannot leave the configurations folder. This holds for a name from the shell and from `active_config`.
- **Environment keys.** When AWS access keys are exported, the CLI uses them instead of the profile. No account is claimed, and the bar says "Environment keys".
- **Two AWS profiles.** When `AWS_PROFILE` and `AWS_DEFAULT_PROFILE` are both exported and differ, no profile is named. The reason says that AWS tools disagree on which one wins, and the Production Guard treats the profile as unidentified (Phase 12).
- **Not configured is not a target.** An AWS default profile that no config file names is not shown. A profile named by the shell but missing from config is shown with the note that it may live only in the credentials file, which Glyph never reads.

### Renderer

- **`useTerminalContexts`** sends the new selectors and flags. It checks every answer field by field: sources from a fixed set, labels bounded and free of control and bidirectional characters, 12-digit accounts, and no account when environment keys are set. Unrequested tools and their reasons are dropped. Python labels come from the capture itself, so a Python-only request makes no native call. The request flags are part of the hook's key, so turning a tool on reads again at once.
- **`contextLabels.ts`** turns a resolved context into the bar's value and its explanation. Each explanation says where the value came from and what is never read, and ends with "Configured does not mean signed in or connected". The Kubernetes and Docker wording is unchanged.
- **The Context Bar** (`TerminalBottomBar.tsx`, `fbf017f`, after the Git Identity Manager landed) asks for exactly what `contextRequest` names: the pinned and observed tools. At a local prompt it shows each configured value in bar order, with its explanation as the entry's accessible name and tooltip, and "Configured · …" in the status details. Away from a local prompt, or while a command runs, it shows none. When a tool has nothing to show, the details give the native reason.

### Tests and mutation checks

| Suite | Result |
|---|---|
| `terminal_context` (Rust) | 33 pass, 12 of them new: version 1 compatibility, each resolver, home rules, gcloud path traversal, INI allowlist, account format, requested-only, unsafe selectors |
| `contextCapture.test.ts` | 51 pass, 1 skipped: version 2 parsing and limits; zsh and bash run for real (wire order, fallbacks, unexported values ignored, no credential emitted, size boundary); fish and PowerShell checked structurally |
| `useTerminalContexts.test.tsx` | 28 pass: request shape, validation of each tool, unrequested data dropped, Python without a native read, re-read on a new tool |
| `contextLabels.test.ts` | 10 pass: request mapping, each tool's value and explanation, unchanged Kubernetes and Docker wording |
| `TerminalBottomBar.test.tsx` | 2 new, 2 widened: every tool's value and explanation on the bar and in the details, never as signed in; the native reason when there is none; reads only for pinned or observed tools, including Terraform from a command and Python from a Conda pin |

Mutation checks:

| Area | Rules broken on purpose | Caught |
|---|---|---|
| Rust resolvers | 17 (credential key kept, nested lines read, last value wins, account despite environment keys, any account, shell region ignored, credentials file read, any gcloud name, shell project ignored, missing selection, relative home, first subscription, unsafe name, no `[DEFAULT]` inheritance, no Terraform default, unrequested tool resolved, bad cwd without reasons) | 17 |
| Renderer | 13 | 13 |
| Capture | 6 | 6 |
| Shells | 7 (key value emitted, unexported value kept, profile or region fallback lost, old size totals) | 7 |
| Labels | 9 | 9 |
| Bar wiring | 6 (only Kubernetes and Docker on the idle bar, reads only pinned tools, reads every tool, values away from a local prompt, no reason for cloud tools, no explanation for cloud tools) | 6 |

### Native verification

Glyph Dev sandbox at `fbf017f`, in the relay project. Synthetic files in the sandbox home only: an AWS config with a `relay-staging` profile (region and a role ARN, no credentials file), a gcloud configuration (project, region and an `account` property), an Azure profile with one fixture subscription, an OCI config (region and a tenancy, no key file), a Terraform folder whose `.terraform/environment` says `staging`, and a real virtualenv made with `python3 -m venv --without-pip`. The shell exported `AWS_PROFILE` and `CONDA_DEFAULT_ENV`, and shell functions stood in for `aws`, `gcloud`, `terraform`, `az`, `oci` and `conda`, so no real CLI or network was touched. Evidence: `design/review/phase10d/`.

| Case | Result | Evidence |
|---|---|---|
| Each tool used once at the prompt | The bar shows `relay-staging / eu-west-1`, `relay-fixture-project`, `staging`, `Relay Fixture`, `DEFAULT / eu-frankfurt-1`, `api/.venv` and `analytics`. The AWS explanation names the account from the role ARN; the gcloud account property, the Azure user and the OCI tenancy appear nowhere | `02` |
| Four appearances | The same seven values in Carbon, Graphite, Pitch Black and Light | `01` |
| Entry popover | Opened from the keyboard on the AWS entry: the value, Local config, Copy, Pin and Details | `04` |
| Status details | "Configured · …" with Local config for each observed tool | `05` |
| Environment keys | With `AWS_ACCESS_KEY_ID` exported, AWS reads "Environment keys / eu-west-1" and claims no account | `03` row 1 |
| Another folder | Leaving the Terraform folder drops the workspace; the others stay | `03` row 2 |
| Remote | Inside the `ssh -t` stand-in, only the SSH host shows. Back at the local prompt the terminal starts a new scope, so earlier tools reappear when used again or pinned (the existing scope rule, PHASE08C) | `03` rows 3–4 |
| Narrow window | At 960 px four values fit and "+3" names the rest | `06` |

### Limits

- **Fish and PowerShell emitters are not executed here.** Neither shell is installed on the development machine. Both were reviewed line by line against the parser, and structural tests check their field order and that no credential variable is named.
- **Windows defaults need an exported `HOME`.** As in version 1, PowerShell reports only an exported `HOME`, never PowerShell's own `$HOME`. Explicit selectors such as `AWS_CONFIG_FILE` still work. gcloud's Windows default (`%APPDATA%\gcloud`) is reported as its config folder.
- **Labels are local facts, not verified targets.** A profile or subscription is what the next command would select. It is not proof of an account, a session or reachable infrastructure. Verified identity stays with Settings → Connections, behind an explicit action that discloses network use. Production Guard treats these labels as unverified.

**Status:** done and integrated (`b915b08`, from `ws/context`), with the bar's wiring (`fbf017f`) verified natively in four appearances. Production Guard treats these labels as unverified; its review uses them for commands without a flag since 2026-12-31 (§2).

## 2. Cloud and Terraform selections in the Production Guard review (2026-12-31)

Production Guard's 10D item. A cloud or Terraform command without a flag used to be unidentified, so it always asked, and an assignment for the profile it would use never applied. The execution review (`src/guard/executionReview.ts`, `executionTarget.ts`) now reads the terminal's selection, the same read the Context Bar makes (§1), for a verified local terminal:
- **AWS:** the profile. When AWS credentials are set in the terminal's environment they override the profile, so the account stays unidentified.
- **Google Cloud:** the configuration and its project. Both count, and the strictest assignment wins, so a trusted configuration does not make an unassigned project trusted.
- **Azure:** the default subscription, by name and by id.
- **Oracle Cloud:** the profile.
- **Terraform:** the folder's workspace.

A flag or variable in the command still wins over the terminal's selection, and over SSH nothing is read: the remote host's configuration applies. The names are part of the approval, so a profile or workspace switched between the review and Run gives "The Kubernetes, Docker, cloud or Terraform context changed." The card says where each name comes from.

**Tests:** `executionReview.test.ts`, 7 new: the AWS profile (trusted runs, protected blocks, unassigned asks); environment credentials; a configuration and project; Azure by id, Oracle Cloud and a Terraform workspace; a flag winning; a switched profile or workspace making an approval stale; nothing read over SSH. The workflow and other review tests use the new change message.

**Mutation checks (8), all caught:** environment credentials ignored; the Google Cloud project, or the Azure id, left out; the selections not read; the defaults left unidentified; the request, or the parser, not asking for AWS; Terraform not asked for.

**Limits:**
- **Names, not accounts.** A profile, project or subscription is what the next command would select, read from local files and the shell's report. Glyph does not contact a provider to check which account it is: that needs network use behind an explicit action, which Settings → Connections owns. Proposed for the operator's review as a deferral (HANDOFF P2).
- OpenStack's cloud is not read (§1 has no reader for it), so plain `openstack` commands stay unidentified.
- **Native: not run.** The read is the Context Bar's, which is verified natively (§1); the review's use of it is verified by tests. On the Astra list (HANDOFF).
