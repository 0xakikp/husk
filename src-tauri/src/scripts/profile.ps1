# husk-shell-integration (PowerShell)
# Emits OSC 7 (cwd) + OSC 133 A/B/D so the host tracks cwd and prompt boundaries.

if ($global:__HUSK_HOOKS_LOADED) { return }
$global:__HUSK_HOOKS_LOADED = $true

# Glyph gives each terminal a random key (HUSK_SHELL_KEY) and believes the
# folder, command and cluster reports below only when they carry it, so text a
# program prints cannot pose as one (PHASE11 §7).
$global:__HUSK_TAG = 'husk'
$global:__HUSK_MARK = ''
if ($env:HUSK_SHELL_KEY -cmatch '^[0-9a-f]{32}$') {
    $global:__HUSK_TAG = "husk@$($env:HUSK_SHELL_KEY)"
    $global:__HUSK_MARK = ";husk@$($env:HUSK_SHELL_KEY)"
}

try {
    [Console]::InputEncoding  = [System.Text.UTF8Encoding]::new($false)
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
    $global:OutputEncoding    = [System.Text.UTF8Encoding]::new($false)
} catch {}

if (Test-Path Function:prompt) {
    Copy-Item Function:prompt Function:__husk_user_prompt -Force -ErrorAction SilentlyContinue
}

function global:__husk_urlencode {
    param([string]$s)
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($s)
    $sb = [System.Text.StringBuilder]::new($bytes.Length)
    foreach ($b in $bytes) {
        if (($b -ge 0x30 -and $b -le 0x39) -or
            ($b -ge 0x41 -and $b -le 0x5A) -or
            ($b -ge 0x61 -and $b -le 0x7A) -or
            $b -eq 0x2F -or $b -eq 0x2E -or $b -eq 0x5F -or
            $b -eq 0x7E -or $b -eq 0x2D) {
            [void]$sb.Append([char]$b)
        } else {
            [void]$sb.AppendFormat('%{0:X2}', $b)
        }
    }
    $sb.ToString()
}

# Version 2 adds the exported HOME and the names and paths that select a
# cloud, Terraform or Python context, in the wire order parseContextOsc reads.
# For AWS it reports only whether access keys are exported.
function global:__husk_report_context {
    $esc = [char]27
    if ($env:SSH_CONNECTION -or $env:SSH_CLIENT -or $env:SSH_TTY -or (Get-Location).Provider.Name -ne 'FileSystem') {
        return "$esc]781;$($global:__HUSK_TAG);context;2;unavailable$esc\"
    }
    # Read the process environment, never PowerShell's non-exported $HOME.
    $kube = [string]$env:KUBECONFIG
    $defaultKube = ''
    $docker = [string]$env:DOCKER_CONFIG
    $context = [string]$env:DOCKER_CONTEXT
    $dockerHostSet = if ($env:DOCKER_HOST) { '1' } else { '0' }
    $exportedHome = [string]$env:HOME
    $absoluteHome = ''
    if ($exportedHome -match '^(?:/|[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+)') {
        $absoluteHome = $exportedHome
        if (-not $kube) { $defaultKube = $exportedHome.TrimEnd('/','\') + '/.kube/config' }
        if (-not $docker) { $docker = $exportedHome.TrimEnd('/','\') + '/.docker' }
    }
    # AWS tools disagree on whether AWS_PROFILE or AWS_DEFAULT_PROFILE wins, so
    # both are reported: the second joins the first's field after a comma,
    # which encoding never produces, only when it is set.
    $awsProfile = [string]$env:AWS_PROFILE
    $awsDefaultProfile = [string]$env:AWS_DEFAULT_PROFILE
    $awsRegion = if ($env:AWS_REGION) { [string]$env:AWS_REGION } else { [string]$env:AWS_DEFAULT_REGION }
    $awsKeys = if ($env:AWS_ACCESS_KEY_ID) { '1' } else { '0' }
    # gcloud's own default on Windows is %APPDATA%\gcloud, not a folder in HOME.
    $gcloud = [string]$env:CLOUDSDK_CONFIG
    if (-not $gcloud -and ([string]$env:APPDATA) -match '^[A-Za-z]:[\\/]') { $gcloud = ([string]$env:APPDATA).TrimEnd('/','\') + '\gcloud' }
    $values = @($kube, $defaultKube, $docker, $context,
        $absoluteHome, $awsProfile, [string]$env:AWS_CONFIG_FILE, $awsRegion,
        $gcloud, [string]$env:CLOUDSDK_ACTIVE_CONFIG_NAME, [string]$env:CLOUDSDK_CORE_PROJECT,
        [string]$env:TF_WORKSPACE, [string]$env:TF_DATA_DIR, [string]$env:CONDA_DEFAULT_ENV, [string]$env:VIRTUAL_ENV,
        [string]$env:AZURE_CONFIG_DIR, [string]$env:OCI_CLI_PROFILE, [string]$env:OCI_CLI_CONFIG_FILE)
    # Names may be 1 KiB and paths 8 KiB, in the same order as $values.
    $maximums = @(8192, 8192, 8192, 1024, 8192, 1024, 8192, 1024, 8192, 1024, 1024, 1024, 8192, 1024, 8192, 8192, 1024, 8192)
    # As the parser counts: one per field, plus one for each of the two flags.
    $total = 22
    for ($index = 0; $index -lt $values.Length; $index++) {
        $length = [System.Text.Encoding]::UTF8.GetByteCount($values[$index])
        if ($length -gt $maximums[$index]) { return "$esc]781;$($global:__HUSK_TAG);context;2;unavailable$esc\" }
        $total += $length
    }
    $length = [System.Text.Encoding]::UTF8.GetByteCount($awsDefaultProfile)
    if ($length -gt 1024) { return "$esc]781;$($global:__HUSK_TAG);context;2;unavailable$esc\" }
    $total += $length
    if ($total -gt 24576) { return "$esc]781;$($global:__HUSK_TAG);context;2;unavailable$esc\" }
    $encoded = @($values | ForEach-Object { __husk_urlencode $_ })
    if ($awsDefaultProfile) { $encoded[5] = $encoded[5] + ',' + (__husk_urlencode $awsDefaultProfile) }
    # The two flags sit at their wire positions: Docker host after the first
    # four fields, AWS keys after the AWS region.
    $wire = @($encoded[0..3]) + @($dockerHostSet) + @($encoded[4..7]) + @($awsKeys) + @($encoded[8..17])
    return "$esc]781;$($global:__HUSK_TAG);context;2;$($wire -join ';')$esc\"
}

function global:prompt {
    # $? must be read first: any statement, even an assignment, resets it.
    # A failed cmdlet leaves $LASTEXITCODE at the last native command's value,
    # so success comes from $?, and the native code is used only on failure.
    $ok = $?
    $lec = if ($ok) { 0 } elseif ($LASTEXITCODE) { $LASTEXITCODE } else { 1 }
    $esc = [char]27

    $oscD = "$esc]133;D;$lec$($global:__HUSK_MARK)$esc\"
    $oscA = "$esc]133;A$esc\"
    $oscB = "$esc]133;B$esc\"

    $original = if (Test-Path Function:__husk_user_prompt) {
        try { & __husk_user_prompt } catch { "PS $((Get-Location).Path)> " }
    } else {
        "PS $((Get-Location).Path)> "
    }

    # Capture final cwd after the user prompt has run (including prompt-time cd).
    $loc = Get-Location
    $osc7 = ''
    if ($loc.Provider.Name -eq 'FileSystem') {
        $cwd = $loc.ProviderPath -replace '\\','/'
        if ($cwd -match '^[A-Za-z]:') { $cwd = "/$cwd" }
        $cwdEnc = __husk_urlencode $cwd
        $hostName = [System.Environment]::MachineName
        $osc7 = "$esc]7;file://$hostName$cwdEnc$($global:__HUSK_MARK)$esc\"
    }

    # User prompt hooks may update exported selectors before the next command.
    $contextMetadata = __husk_report_context
    $global:LASTEXITCODE = $lec
    "$oscD$oscA$osc7${original}${contextMetadata}${oscB}"
}
