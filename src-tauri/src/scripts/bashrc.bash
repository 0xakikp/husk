# husk-shell-integration (bashrc)
#
# Differences vs zsh integration:
# - We emulate login-shell init manually (/etc/profile, profile files) because
#   bash ignores --rcfile when started with -l.
# - Pre-exec marker uses PS0 (bash 4.4+). On older bash (macOS default 3.2) we
#   skip it. No DEBUG trap is installed, so the person's own traps, debuggers,
#   bash-preexec and atuin are left alone.

if [ -z "$__HUSK_HOOKS_LOADED" ]; then
  __HUSK_HOOKS_LOADED=1

# Glyph gives each terminal a random key (HUSK_SHELL_KEY) and believes the
# folder, command, SSH, cluster and `husk` reports below only when they carry
# it, so text a program prints cannot pose as one (PHASE11 §7). It stays
# exported so a nested or re-executed shell keeps reporting.
_husk_key="${HUSK_SHELL_KEY-}"
if [[ ${#_husk_key} -eq 32 && $_husk_key != *[!0-9a-f]* ]]; then
  _husk_tag="husk@$_husk_key" _husk_mark=";husk@$_husk_key"
else
  _husk_tag="husk" _husk_mark=""
fi
unset _husk_key

  [ -f /etc/profile ] && source /etc/profile
  [ -f /etc/bashrc ] && source /etc/bashrc
  if [ -f "$HOME/.bash_profile" ]; then
    source "$HOME/.bash_profile"
  elif [ -f "$HOME/.bash_login" ]; then
    source "$HOME/.bash_login"
  elif [ -f "$HOME/.profile" ]; then
    source "$HOME/.profile"
  fi
  # .bashrc may have been sourced already by .bash_profile; sourcing again is
  # safe for idempotent rc files (the common case). If yours has side effects
  # on reload, guard with a flag.
  [ -f "$HOME/.bashrc" ] && source "$HOME/.bashrc"

  # Colorful defaults for common commands
  export CLICOLOR=1
  export LS_COLORS='di=34:ln=36:so=35:pi=33:ex=32:bd=34;46:cd=34;43:su=30;41:sg=30;46:tw=30;42:ow=30;43'
  export GCC_COLORS='error=01;31:warning=01;35:note=01;36:caret=01;32:locus=01:quote=01'
  alias grep='grep --color=auto' 2>/dev/null
  alias diff='diff --color=auto' 2>/dev/null
  alias ip='ip -color=auto' 2>/dev/null

  # Enable colors in less/man pages
  export LESS='-R --mouse'
  export LESS_TERMCAP_mb=$'\e[1;31m'
  export LESS_TERMCAP_md=$'\e[1;36m'
  export LESS_TERMCAP_me=$'\e[0m'
  export LESS_TERMCAP_so=$'\e[1;44;33m'
  export LESS_TERMCAP_se=$'\e[0m'
  export LESS_TERMCAP_us=$'\e[1;32m'
  export LESS_TERMCAP_ue=$'\e[0m'

  # Colorful grep highlight
  export GREP_COLORS='mt=1;31;48:fn=35:ln=32:se=36'

  # Git colours: git's defaults (color.ui=auto, color.pager=true) already
  # colour output. Glyph never writes the user's global Git config.

  # Use bat as man pager if available
  if command -v bat >/dev/null 2>&1; then
    export MANPAGER="sh -c 'col -bx | bat -l man -p'"
  fi

  # Use delta for git diff if available
  # Session only, and only when the person has not chosen a Git pager.
  if command -v delta >/dev/null 2>&1 && [ -z "${GIT_PAGER-}" ] && ! command git config --get core.pager >/dev/null 2>&1; then
    export GIT_PAGER='delta --line-numbers'
  fi

  # Minimal colored prompt fallback if user has no framework.
  # Shows: cwd $  with green/red $ based on exit code.
  if [ -z "$PS1" ] || [ "$PS1" = '\\s-\\v\\$ ' ] || [ "$PS1" = '\\u@\\h:\\w\\$ ' ] || [ "$PS1" = '$ ' ]; then
    _husk_prompt() {
      local ret=$?
      local git_branch=''
      if command -v git >/dev/null 2>&1; then
        git_branch=$(git symbolic-ref --short HEAD 2>/dev/null || git describe --tags --exact-match 2>/dev/null || git rev-parse --short HEAD 2>/dev/null)
        [ -n "$git_branch" ] && git_branch="\[\e[33m\](${git_branch})\[\e[0m\] "
      fi
      local color='$([ "$ret" -eq 0 ] && echo "\[\e[32m\]" || echo "\[\e[31m\]")'
      PS1="\[\e[36m\]\w\[\e[0m\] ${git_branch}${color}\$\[\e[0m\] "
    }
    PROMPT_COMMAND="_husk_prompt${PROMPT_COMMAND:+;$PROMPT_COMMAND}"
  fi

  _husk_urlencode() {
    local LC_ALL=C s="$1" i c byte
    for (( i=0; i<${#s}; i++ )); do
      c="${s:i:1}"
      case "$c" in
        [a-zA-Z0-9/._~-]) printf '%s' "$c" ;;
        # Bash 3 reports high UTF-8 bytes as signed values. Mask to one byte so
        # both cwd and kubeconfig OSCs remain valid percent-encoded UTF-8.
        *) printf -v byte '%d' "'$c"; printf '%%%02X' "$((byte & 255))" ;;
      esac
    done
  }

  # The -x attribute distinguishes exported values from shell-only variables.
  # Never enumerate the environment or read kubeconfig file contents.
  __husk_report_kubeconfig() {
    local __husk_previous=$?
    local __husk_value="${KUBECONFIG-}" __husk_home="${HOME-}"
    if [ -n "${SSH_CONNECTION:-}${SSH_CLIENT:-}${SSH_TTY:-}" ] || [ "${#__husk_value}" -gt 8192 ]; then
      printf '\e]779;%s;kubeconfig;1;unavailable\e\\' "$_husk_tag"
    elif [[ -n "$__husk_value" && "$(declare -p KUBECONFIG 2>/dev/null)" =~ ^declare\ -[^[:space:]]*x[^[:space:]]*\ KUBECONFIG= ]]; then
      printf '\e]779;%s;kubeconfig;1;value;%s\e\\' "$_husk_tag" "$(_husk_urlencode "$__husk_value")"
    elif [[ "$__husk_home" == /* && ${#__husk_home} -le 8178 && "$(declare -p HOME 2>/dev/null)" =~ ^declare\ -[^[:space:]]*x[^[:space:]]*\ HOME= ]]; then
      printf '\e]779;%s;kubeconfig;1;unset;%s\e\\' "$_husk_tag" "$(_husk_urlencode "${__husk_home%/}/.kube/config")"
    else
      printf '\e]779;%s;kubeconfig;1;unavailable\e\\' "$_husk_tag"
    fi
    return "$__husk_previous"
  }

  # Capture only explicitly exported selectors. Never emit a Docker host URL.
  # Version 2 adds the exported HOME and the names and paths that select a
  # cloud, Terraform or Python context, in the wire order parseContextOsc
  # reads. For AWS it reports only whether access keys are exported.
  __husk_report_context() {
    local __husk_previous=$?
    local LC_ALL=C __husk_kube='' __husk_default='' __husk_docker='' __husk_context='' __husk_host=0 __husk_home='' __husk_name __husk_attr
    local __husk_aws_keys=0 __husk_field __husk_value __husk_out='' __husk_total=0
    local __husk_v_AWS_PROFILE='' __husk_v_AWS_DEFAULT_PROFILE='' __husk_v_AWS_CONFIG_FILE='' __husk_v_AWS_REGION='' __husk_v_AWS_DEFAULT_REGION='' \
      __husk_v_CLOUDSDK_CONFIG='' __husk_v_CLOUDSDK_ACTIVE_CONFIG_NAME='' __husk_v_CLOUDSDK_CORE_PROJECT='' __husk_v_TF_WORKSPACE='' __husk_v_TF_DATA_DIR='' \
      __husk_v_CONDA_DEFAULT_ENV='' __husk_v_VIRTUAL_ENV='' __husk_v_AZURE_CONFIG_DIR='' __husk_v_OCI_CLI_PROFILE='' __husk_v_OCI_CLI_CONFIG_FILE=''
    if [ -n "${SSH_CONNECTION:-}${SSH_CLIENT:-}${SSH_TTY:-}" ]; then
      printf '\e]781;%s;context;2;unavailable\e\\' "$_husk_tag"
      return "$__husk_previous"
    fi
    # User prompt hooks can cd after the initial OSC7. Bind relative selectors
    # to their final cwd, retaining this shell's host provenance.
    printf '\e]7;file://%s%s%s\e\\' "${HOSTNAME-}" "$(_husk_urlencode "$PWD")" "$_husk_mark"
    for __husk_name in HOME KUBECONFIG DOCKER_CONFIG DOCKER_CONTEXT DOCKER_HOST AWS_ACCESS_KEY_ID \
        AWS_PROFILE AWS_DEFAULT_PROFILE AWS_CONFIG_FILE AWS_REGION AWS_DEFAULT_REGION \
        CLOUDSDK_CONFIG CLOUDSDK_ACTIVE_CONFIG_NAME CLOUDSDK_CORE_PROJECT TF_WORKSPACE TF_DATA_DIR \
        CONDA_DEFAULT_ENV VIRTUAL_ENV AZURE_CONFIG_DIR OCI_CLI_PROFILE OCI_CLI_CONFIG_FILE; do
      # Most selectors are unset. Reading attributes forks, so do it only for set ones.
      [[ -n "${!__husk_name+x}" ]] || continue
      __husk_attr="$(declare -p "$__husk_name" 2>/dev/null)" || __husk_attr=''
      # Arrays are not process environment values, even when marked for export.
      if [[ "$__husk_attr" =~ ^declare\ -[^[:space:]]*x[^[:space:]]*\  && ! "$__husk_attr" =~ ^declare\ -[^[:space:]]*[aA][^[:space:]]*\  ]]; then
        case "$__husk_name" in
          HOME) [[ "${HOME-}" == /* ]] && __husk_home="${HOME}" ;;
          KUBECONFIG) __husk_kube="${KUBECONFIG-}" ;;
          DOCKER_CONFIG) __husk_docker="${DOCKER_CONFIG-}" ;;
          DOCKER_CONTEXT) __husk_context="${DOCKER_CONTEXT-}" ;;
          DOCKER_HOST) [ -n "${DOCKER_HOST-}" ] && __husk_host=1 ;;
          AWS_ACCESS_KEY_ID) [ -n "${AWS_ACCESS_KEY_ID-}" ] && __husk_aws_keys=1 ;;
          *) printf -v "__husk_v_$__husk_name" '%s' "${!__husk_name}" ;;
        esac
      fi
    done
    [[ -z "$__husk_kube" && -n "$__husk_home" ]] && __husk_default="${__husk_home%/}/.kube/config"
    [[ -z "$__husk_docker" && -n "$__husk_home" ]] && __husk_docker="${__husk_home%/}/.docker"
    if (( ${#__husk_kube} > 8192 || ${#__husk_default} > 8192 || ${#__husk_docker} > 8192 || ${#__husk_context} > 1024 )); then
      printf '\e]781;%s;context;2;unavailable\e\\' "$_husk_tag"
      return "$__husk_previous"
    fi
    # As the parser counts: one per field, plus the Docker host flag here and
    # the AWS flag in the loop below.
    __husk_total=$(( ${#__husk_kube} + ${#__husk_default} + ${#__husk_docker} + ${#__husk_context} + 21 ))
    # Each field is kind:value. n is a name (1 KiB), p a path (8 KiB), f a flag.
    # d is a second name that joins the field before it after a comma, only
    # when set: AWS tools disagree on whether AWS_PROFILE or AWS_DEFAULT_PROFILE
    # wins, so both are reported.
    for __husk_field in "p:$__husk_home" \
        "n:$__husk_v_AWS_PROFILE" "d:$__husk_v_AWS_DEFAULT_PROFILE" "p:$__husk_v_AWS_CONFIG_FILE" \
        "n:${__husk_v_AWS_REGION:-$__husk_v_AWS_DEFAULT_REGION}" "f:$__husk_aws_keys" \
        "p:$__husk_v_CLOUDSDK_CONFIG" "n:$__husk_v_CLOUDSDK_ACTIVE_CONFIG_NAME" "n:$__husk_v_CLOUDSDK_CORE_PROJECT" \
        "n:$__husk_v_TF_WORKSPACE" "p:$__husk_v_TF_DATA_DIR" \
        "n:$__husk_v_CONDA_DEFAULT_ENV" "p:$__husk_v_VIRTUAL_ENV" \
        "p:$__husk_v_AZURE_CONFIG_DIR" "n:$__husk_v_OCI_CLI_PROFILE" "p:$__husk_v_OCI_CLI_CONFIG_FILE"; do
      __husk_value="${__husk_field:2}"
      if { [[ "${__husk_field:0:1}" != p ]] && (( ${#__husk_value} > 1024 )); } || (( ${#__husk_value} > 8192 )); then
        printf '\e]781;%s;context;2;unavailable\e\\' "$_husk_tag"
        return "$__husk_previous"
      fi
      __husk_total=$(( __husk_total + ${#__husk_value} ))
      # Encode only what is set: most selectors are unset, and each encoding forks.
      if [[ "${__husk_field:0:1}" == d ]]; then
        [[ -z "$__husk_value" ]] || __husk_out="$__husk_out,$(_husk_urlencode "$__husk_value")"
      elif [[ "${__husk_field:0:1}" == f || -z "$__husk_value" ]]; then
        __husk_out="$__husk_out;$__husk_value"
      else
        __husk_out="$__husk_out;$(_husk_urlencode "$__husk_value")"
      fi
    done
    if (( __husk_total > 24576 )); then
      printf '\e]781;%s;context;2;unavailable\e\\' "$_husk_tag"
    else
      printf '\e]781;%s;context;2;%s;%s;%s;%s;%s%s\e\\' "$_husk_tag" "$(_husk_urlencode "$__husk_kube")" "$(_husk_urlencode "$__husk_default")" "$(_husk_urlencode "$__husk_docker")" "$(_husk_urlencode "$__husk_context")" "$__husk_host" "$__husk_out"
    fi
    return "$__husk_previous"
  }

  _husk_precmd() {
    local _husk_ret=$?
    # The history number the next command line will get, if the shell records it.
    __husk_next_hist=${HISTCMD:-}
    printf '\e]133;D;%s%s\e\\' "$_husk_ret" "$_husk_mark"
    printf '\e]7;file://%s%s%s\e\\' "${HOSTNAME:-$(uname -n 2>/dev/null)}" "$(_husk_urlencode "$PWD")" "$_husk_mark"
    if [ -z "$__HUSK_PS1_INJECTED" ]; then
      # B marks the END of the rendered prompt: everything after it is editable
      # input. Prepending this marker made the visible PS1 itself look like a
      # pending draft, so AI Run actions were incorrectly blocked on Bash.
      PS1="$PS1"'\[\e]133;B\e\\\]'
      __HUSK_PS1_INJECTED=1
    fi
    printf '\e]133;A\e\\'
  }

  # Command text for history, the timeline and Retry (bash 4.4+ via PS0).
  # Phase 09 audit: the previous version captured BASH_COMMAND in a DEBUG trap
  # and reset its state from PS0, but PS0's $(...) runs in a subshell and is
  # expanded before the trap fires, so every report carried the *previous*
  # command (verified on bash 5.2), and Retry could re-run the wrong one. The
  # command line is now read from history inside PS0, and reported only when
  # its history number is the one this prompt was waiting for. A line the
  # shell did not record (HISTCONTROL ignorespace/ignoredups, history off) is
  # not reported, rather than reported wrongly.
  __husk_ps0() {
    local line num cmd
    line="$(HISTTIMEFORMAT= builtin history 1 2>/dev/null)"
    line="${line#"${line%%[![:space:]]*}"}"
    num="${line%%[!0-9]*}"
    if [ -n "$num" ] && [ "$num" = "${__husk_next_hist:-}" ]; then
      cmd="${line#"$num"}"
      cmd="${cmd#"${cmd%%[![:space:]]*}"}"
      [ -n "$cmd" ] && printf '\e]778;%s;cmd;%s\e\\' "$_husk_tag" "${cmd//;/%3B}"
    fi
    printf '\e]133;C%s\e\\' "$_husk_mark"
  }

  case ":${PROMPT_COMMAND:-}:" in
    *":_husk_precmd:"*) ;;
    # Keep existing hook order, then capture after direnv/user prompt hooks.
    *) PROMPT_COMMAND="_husk_precmd${PROMPT_COMMAND:+;$PROMPT_COMMAND};__husk_report_kubeconfig;__husk_report_context" ;;
  esac

  # Pre-exec marker + command capture via PS0 (bash 4.4+).
  if [ "${BASH_VERSINFO[0]:-0}" -gt 4 ] \
     || { [ "${BASH_VERSINFO[0]:-0}" -eq 4 ] && [ "${BASH_VERSINFO[1]:-0}" -ge 4 ]; }; then
    PS0='$(__husk_ps0)'"${PS0:-}"
  fi

  _husk_precmd
fi

# Fuzzy file finder (Ctrl+T) and cd navigator (Alt+C) via fzf.
# Ctrl+R is handled by Husk's GUI history panel — shell fzf for history
# is disabled to avoid a glitchy TUI inside xterm.js.
if command -v fzf >/dev/null 2>&1 && [ -f "${BASH_SOURCE[0]:-}" ]; then
  _husk_script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  if [ -f "$_husk_script_dir/fzf-key-bindings.bash" ]; then
    # Disable fzf's Ctrl+R so Husk's GUI panel takes over exclusively
    FZF_CTRL_R_COMMAND=""
    source "$_husk_script_dir/fzf-key-bindings.bash"
  fi
  unset _husk_script_dir
fi

# Defensive: if the user's ~/.bashrc (sourced above) re-bound Ctrl+R to fzf,
# strip it here so Husk's GUI panel always wins.
# Check multiple possible function names that fzf might use.
for func in fzf-history-widget fzf-history fzf-history-search __fzf_history; do
  if type -t "$func" &>/dev/null; then
    bind -r '\C-r' 2>/dev/null || true
    break
  fi
done
# Also unconditionally remove any \C-r binding that might call fzf.
if bind -s '\C-r' 2>/dev/null | grep -qi fzf; then
  bind -r '\C-r' 2>/dev/null || true
fi

# Nuclear option: unconditionally remove ALL \C-r bindings to ensure
# Husk's GUI panel is the only handler for Ctrl+R. This prevents any
# shell plugin (fzf, etc.) from intercepting Ctrl+R.
bind -r '\C-r' 2>/dev/null || true

# Disable readline history expansion so stale commands aren't accidentally
# recalled into the input buffer on terminal focus or resize. Husk has its own
# GUI history panel; this avoids bash appearing to paste a previous command.
bind 'set expand-history off' 2>/dev/null || true

# ---------------------------------------------------------------------------
# Husk GUI bridge command (bash)
# ---------------------------------------------------------------------------

_husk_emit() {
  printf '\e]777;%s;%s\e\\' "$_husk_tag" "$1"
}

husk() {
  local cmd="${1:-help}"
  case "$cmd" in
    open)
      if [ -z "$2" ]; then echo "Usage: husk open <path>"; return 1; fi
      local p="${2#file://}"
      p="${p/#\~/$HOME}"
      _husk_emit "open;${p}"
      ;;
    preview)
      if [ -z "$2" ]; then echo "Usage: husk preview <path|url>"; return 1; fi
      local p="${2#file://}"
      p="${p/#\~/$HOME}"
      # Glyph takes local pages by full path; complete an existing relative one.
      [[ "$p" != /* && -e "$p" ]] && p="$PWD/$p"
      _husk_emit "preview;${p}"
      ;;
    notify)
      if [ -z "$2" ]; then echo "Usage: husk notify <message>"; return 1; fi
      _husk_emit "notify;${2}"
      ;;
    diff)
      if [ -z "$2" ] || [ -z "$3" ]; then echo "Usage: husk diff <left> <right>"; return 1; fi
      local l="${2#file://}"
      local r="${3#file://}"
      l="${l/#\~/$HOME}"
      r="${r/#\~/$HOME}"
      _husk_emit "diff;${l};${r}"
      ;;
    cp)
      echo "husk cp was removed: anything a terminal displayed could trigger it. Use scp, rsync or the SFTP panel." >&2
      return 1
      ;;
    help|*)
      cat <<'EOF'
Glyph — terminal ↔ GUI bridge commands (LOCAL ONLY)

These commands work in terminals spawned by Glyph. They do NOT work on
remote hosts accessed via SSH unless you add the husk function to the
remote shell's rc file (e.g. ~/.bashrc). For remote file transfers,
use scp/rsync or Glyph's SFTP panel instead.

  husk open <path>         Open file in editor (images/HTML → preview pane)
  husk preview <path|url>  Open path or URL in preview pane
  husk notify "message"    Send a desktop notification via Glyph
  husk diff <l> <r>        Open both files in the editor
  husk help                Show this help
EOF
      ;;
  esac
}
:
