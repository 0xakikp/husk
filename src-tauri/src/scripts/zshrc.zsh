# husk-shell-integration (zshrc)
#
# Emits OSC 7 (cwd) + OSC 133 A/B/C/D (prompt-start / prompt-end / pre-exec /
# command-done-with-exit-code) so the host can detect command boundaries and
# track cwd without re-parsing the prompt. `status` is a read-only special in
# zsh, so we shadow $? into `_husk_ret`.
#
# Also bundles zsh-autosuggestions (MIT) and fzf key-bindings (MIT) so users
# get inline ghost-text autocomplete and fuzzy history search out of the box.

# Glyph gives each terminal a random key (HUSK_SHELL_KEY) and believes the
# folder, command, SSH, cluster and `husk` reports below only when they carry
# it, so text a program prints cannot pose as one (PHASE11 §7). It stays
# exported so a nested or re-executed shell keeps reporting.
_husk_key="${HUSK_SHELL_KEY-}"
if [[ ${#_husk_key} -eq 32 && $_husk_key != *[!0-9a-f]* ]]; then
  typeset -g _husk_tag="husk@$_husk_key" _husk_mark=";husk@$_husk_key"
else
  typeset -g _husk_tag="husk" _husk_mark=""
fi
unset _husk_key

{
  _husk_user_zdotdir="${HUSK_USER_ZDOTDIR:-$HOME}"
  [ -f "$_husk_user_zdotdir/.zshrc" ] && source "$_husk_user_zdotdir/.zshrc"
  unset _husk_user_zdotdir
}

# Zsh has a long-standing resize bug when a multi-line prompt paints a right
# prompt on a row above the active input. Reflow happens before ZLE processes
# SIGWINCH, so every resize can leave one or two stale prompt rows behind.
# Powerlevel10k represents that unsafe layout with `newline` in its right-side
# elements and documents removing it as the portable mitigation. Detect only
# that layout: one-line right prompts and every non-p10k theme remain intact.
# Husk already shows time and runtime status in its footer. This setting is
# session-local, does not edit .p10k.zsh, and can be explicitly opted out of.
#
# Generated p10k configs clear externally supplied POWERLEVEL9K_* values while
# loading, so this must run after the user's config. Set both the public option
# (used by a deferred first configuration) and p10k's normalized runtime flag
# (used when configuration already happened).
if [[ "${HUSK_ALLOW_RESIZE_UNSAFE_RPROMPT:-0}" != 1 ]] \
    && (( $+functions[_p9k_set_prompt] )) \
    && (( ${POWERLEVEL9K_RIGHT_PROMPT_ELEMENTS[(I)newline]:-0} \
       || ${_POWERLEVEL9K_RIGHT_PROMPT_ELEMENTS[(I)newline]:-0} )); then
  typeset -g POWERLEVEL9K_DISABLE_RPROMPT=true
  typeset -gi _POWERLEVEL9K_DISABLE_RPROMPT=1
fi

# ---------------------------------------------------------------------------
# Smart history, completions & bookmarks (before plugins so they can override)
# ---------------------------------------------------------------------------

# Directory bookmarks: `j <key>` jumps to a saved dir, `j .` goes back
# Usage: `j h` → home, `j d` → ~/Developer, `j t` → /tmp, `j .` → last dir
typeset -gA _husk_bookmarks
typeset -g _husk_last_dir="$PWD"
_husk_bookmarks=(
  [h]="$HOME"
  [d]="${HOME}/Developer"
  [t]="/tmp"
)
j() {
  local key="$1"
  if [[ -z "$key" ]]; then
    echo "Bookmarks:"
    for k v in "${(@kv)_husk_bookmarks}"; do echo "  $k → $v"; done
    return 0
  fi
  if [[ "$key" == "." ]]; then
    cd "$_husk_last_dir" 2>/dev/null || { echo "No last dir"; return 1; }
    return 0
  fi
  local target="${_husk_bookmarks[$key]}"
  if [[ -z "$target" ]]; then
    echo "Unknown bookmark: $key"
    echo "Bookmarks:"
    for k v in "${(@kv)_husk_bookmarks}"; do echo "  $k → $v"; done
    return 1
  fi
  _husk_last_dir="$PWD"
  cd "$target" 2>/dev/null || { echo "Cannot cd to: $target"; return 1; }
}

# Auto-save last dir before every cd. A hook, not a chpwd() definition, so a
# chpwd the person defined in .zshrc keeps running.
_husk_chpwd() {
  _husk_last_dir="$OLDPWD"
}
autoload -Uz add-zsh-hook 2>/dev/null && add-zsh-hook chpwd _husk_chpwd

# History. Phase 09 audit: this block runs after the person's .zshrc, so it
# must not discard their history or move it. HIST_IGNORE_ALL_DUPS and
# HIST_SAVE_NO_DUPS deleted older entries from the real history file; the
# non-destructive pair below only skips repeats and hides them in search.
setopt HIST_IGNORE_DUPS          # Skip a command identical to the one before
setopt HIST_FIND_NO_DUPS         # Search shows each command once; file keeps all
setopt HIST_REDUCE_BLANKS        # Trim whitespace from commands
setopt HIST_VERIFY               # Show expanded history before executing
setopt SHARE_HISTORY             # Share history across all zsh sessions instantly
setopt EXTENDED_HISTORY          # Save timestamp and duration
: ${HISTFILE:="${HOME}/.zsh_history"}   # keep a custom or XDG history file
(( ${HISTSIZE:-0} < 100000 )) && HISTSIZE=100000   # raise, never lower
(( ${SAVEHIST:-0} < 100000 )) && SAVEHIST=100000

# ---------------------------------------------------------------------------
# Colorful defaults for common commands
# ---------------------------------------------------------------------------

export CLICOLOR=1
export LS_COLORS='di=34:ln=36:so=35:pi=33:ex=32:bd=34;46:cd=34;43:su=30;41:sg=30;46:tw=30;42:ow=30;43'
export GCC_COLORS='error=01;31:warning=01;35:note=01;36:caret=01;32:locus=01:quote=01'

alias grep='grep --color=auto'
alias diff='diff --color=auto'
alias ip='ip -color=auto' 2>/dev/null
alias dmesg='dmesg --color=always' 2>/dev/null

# Enable colors in less/man pages
export LESS='-R --mouse'
export LESS_TERMCAP_mb=$'\e[1;31m'   # blink -> bold red
export LESS_TERMCAP_md=$'\e[1;36m'   # bold -> bold cyan
export LESS_TERMCAP_me=$'\e[0m'      # reset
export LESS_TERMCAP_so=$'\e[1;44;33m' # standout -> yellow on blue
export LESS_TERMCAP_se=$'\e[0m'      # reset standout
export LESS_TERMCAP_us=$'\e[1;32m'   # underline -> bold green
export LESS_TERMCAP_ue=$'\e[0m'      # reset underline

# Colorful grep highlight
export GREP_COLORS='mt=1;31;48:fn=35:ln=32:se=36'

# Git colours: git's defaults (color.ui=auto, color.pager=true) already
# colour output. Glyph never writes the user's global Git config.

# Use bat as man pager if available (syntax-highlighted man pages)
if (( $+commands[bat] )); then
  export MANPAGER="sh -c 'col -bx | bat -l man -p'"
fi

# Use delta for git diff if available (side-by-side with syntax highlighting)
# Session only, and only when the person has not chosen a Git pager.
if (( $+commands[delta] )) && [[ -z "${GIT_PAGER-}" ]] && ! command git config --get core.pager >/dev/null 2>&1; then
  export GIT_PAGER='delta --line-numbers'
fi

# Minimal colored prompt fallback if user has no framework (oh-my-zsh, starship, etc.)
# Shows: cwd → git-branch $  with green/red $ based on exit code.
if [[ -z "$PS1" || "$PS1" == '%m%'#' || "$PS1" == '%n@%m%'#' || "$PS1" == '%#' ]]; then
  autoload -Uz vcs_info 2>/dev/null
  if (( $+functions[vcs_info] )); then
    zstyle ':vcs_info:git:*' formats '%F{yellow}(%b)%f '
    zstyle ':vcs_info:*' enable git
    precmd_vcs() { vcs_info }
    precmd_functions+=(precmd_vcs)
  fi
  PS1='%F{cyan}%~%f ${vcs_info_msg_0_}%F{%(?.green.red)}$%f '
fi

# Enable zsh completions with nice formatting
autoload -Uz compinit 2>/dev/null
if [[ -n "${ZDOTDIR}/.zcompdump"(#qN.mh+24) ]]; then
  compinit -d "${ZDOTDIR}/.zcompdump"
else
  compinit -C -d "${ZDOTDIR}/.zcompdump"
fi
zstyle ':completion:*' menu select
zstyle ':completion:*' matcher-list 'm:{a-zA-Z}={A-Za-z}' 'r:|=*' 'l:|=* r:|=*'
zstyle ':completion:*' list-colors "${(s.:.)LS_COLORS}"
zstyle ':completion:*' group-name ''
zstyle ':completion:*' verbose yes

# ---------------------------------------------------------------------------
# Bundled plugins (sourced after user .zshrc so user config takes precedence)
# ---------------------------------------------------------------------------

# Inline ghost-text suggestions (fish-style)
# DISABLED in Husk shells: zsh-autosuggestions can recall the previous command
# into the prompt buffer on terminal focus/resize, which looks like a phantom
# paste. Husk already provides its own autocomplete dropdown and Ctrl+R history
# panel. If the user (or Oh My Zsh) already loaded it, forcibly disable it here.
_husk_disable_autosuggestions() {
  # Stop the precmd hook if it exists (various distros/Oh My Zsh names)
  if (( $+functions[_zsh_autosuggest_start] )); then
    add-zsh-hook -d precmd _zsh_autosuggest_start 2>/dev/null || true
  fi
  # Disable the active widget set and delete accept widgets so arrow keys
  # can't accidentally accept a suggestion and paste a previous command.
  for widget in \
    autosuggest-suggest \
    autosuggest-accept \
    autosuggest-accept-or-clear \
    autosuggest-clear \
    autosuggest-fetch \
    autosuggest-toggle \
    autosuggest-execute
  do
    if (( $+widgets[$widget] )); then
      zle -D $widget 2>/dev/null || true
    fi
  done
  if (( $+functions[_zsh_autosuggest_disable] )); then
    _zsh_autosuggest_disable 2>/dev/null || true
  fi
  # Unset internal functions to prevent any delayed start from a plugin manager
  unfunction _zsh_autosuggest_start _zsh_autosuggest_fetch _zsh_autosuggest_suggest _zsh_autosuggest_accept 2>/dev/null || true
}
_husk_disable_autosuggestions
unfunction _husk_disable_autosuggestions 2>/dev/null || true
# Ensure the bundled copy is never loaded either.
ZSH_AUTOSUGGEST_DISABLE="1"

# Re-disable on every prompt: plugin managers (zinit turbo, zsh-defer, antigen)
# may load autosuggestions after the guard above. Deleting the accept widgets
# is not enough on its own, because the plugin also wraps forward-char and
# end-of-line, and those wrappers accept a suggestion unless the plugin's own
# _ZSH_AUTOSUGGEST_DISABLED flag is set. Session-scoped: nothing is written.
_husk_redisable_autosuggestions() {
  if (( $+functions[_zsh_autosuggest_disable] && ! ${+_ZSH_AUTOSUGGEST_DISABLED} )); then
    _zsh_autosuggest_disable 2>/dev/null || true
  fi
  local widget
  for widget in autosuggest-suggest autosuggest-accept autosuggest-accept-or-clear autosuggest-clear autosuggest-fetch autosuggest-toggle autosuggest-execute; do
    if (( $+widgets[$widget] )); then
      zle -D $widget 2>/dev/null || true
    fi
  done
}
# end _husk_redisable_autosuggestions

# Real-time syntax highlighting (commands green, errors red, strings yellow, paths underlined)
# Skip if user already has it loaded in their ~/.zshrc
if (( ! $+functions[_zsh_highlight] )) && [[ -f "${0:A:h}/zsh-syntax-highlighting/zsh-syntax-highlighting.zsh" ]]; then
  ZSH_HIGHLIGHT_HIGHLIGHTERS=(main brackets cursor)
  source "${0:A:h}/zsh-syntax-highlighting/zsh-syntax-highlighting.zsh"
fi

# Fuzzy file finder (Ctrl+T) and cd navigator (Alt+C) via fzf.
# Ctrl+R is handled by Husk's GUI history panel for LOCAL shells only.
# When running inside an SSH session, we leave Ctrl+R alone so the remote
# shell's native history search (fzf or bash/zsh reverse-i-search) works.
if (( $+commands[fzf] )) && [[ -f "${0:A:h}/fzf-key-bindings.zsh" ]]; then
  # Disable fzf's Ctrl+R so Husk's GUI panel takes over exclusively (local only)
  FZF_CTRL_R_COMMAND=""
  source "${0:A:h}/fzf-key-bindings.zsh"
fi

# Detect whether this interactive shell is running on a remote host via SSH.
# We emit an OSC 777 sequence so the Husk host can decide whether to intercept
# Ctrl+R or let the remote shell handle it.
_husk_detect_remote() {
  if [[ -n "$SSH_CONNECTION" || -n "$SSH_CLIENT" || -n "$SSH_TTY" ]]; then
    printf '\e]777;%s;remote;1\e\\' "$_husk_tag"
    return 0
  fi
  printf '\e]777;%s;remote;0\e\\' "$_husk_tag"
  return 1
}

# Defensive: if the user's ~/.zshrc (sourced above) re-bound Ctrl+R to fzf,
# strip it here so Husk's GUI panel always wins — but ONLY for local shells.
# For remote shells we leave ^R alone so the remote shell handles it.
if ! _husk_detect_remote; then
  for widget in fzf-history-widget fzf-history fzf-history-search __fzf_history; do
    if (( $+widgets[$widget] )); then
      bindkey -r '^R'
      break
    fi
  done
  # Also unconditionally remove any ^R binding that might call fzf,
  # regardless of widget name (catches custom fzf integrations).
  if [[ "$(bindkey '^R' 2>/dev/null)" == *fzf* ]]; then
    bindkey -r '^R'
  fi

  # Nuclear option: unconditionally remove ALL ^R bindings to ensure
  # Husk's GUI panel is the only handler for Ctrl+R. This prevents any
  # shell plugin (fzf, zsh-autosuggestions, etc.) from intercepting Ctrl+R.
  # The key event will be handled by Husk's xterm.js handler exclusively.
  bindkey -r '^R' 2>/dev/null || true
fi

# Re-source guard within a single shell (e.g. user runs `source ~/.zshrc`).
# This is NOT exported, so each nested zsh installs its own hooks — desired,
# since every interactive shell needs its own prompt integration.
if [[ -z "$__HUSK_HOOKS_LOADED" ]]; then
  __HUSK_HOOKS_LOADED=1
  autoload -Uz add-zsh-hook 2>/dev/null

  # URL-encode $PWD byte-wise so multi-byte paths stay valid in the `file://`
  # URI emitted via OSC 7. `no_multibyte` forces ${s[i]} to index bytes (not
  # code points), and LC_ALL=C keeps the [a-zA-Z0-9...] class single-byte.
  _husk_urlencode() {
    emulate -L zsh
    setopt localoptions no_multibyte
    local LC_ALL=C s="$1" i byte
    for (( i=1; i<=${#s}; i++ )); do
      byte="${s[i]}"
      case "$byte" in
        [a-zA-Z0-9/._~-]) printf '%s' "$byte" ;;
        *) printf '%%%02X' "'$byte" ;;
      esac
    done
  }

  # Report only exported KUBECONFIG paths, never a general environment dump.
  # This private, bounded OSC is consumed by Husk, not terminal output/history.
  __husk_report_kubeconfig() {
    local __husk_value="${KUBECONFIG-}" __husk_home="${HOME-}"
    if [[ -n "${SSH_CONNECTION:-}${SSH_CLIENT:-}${SSH_TTY:-}" ]]; then
      printf '\e]779;%s;kubeconfig;1;unavailable\e\\' "$_husk_tag"
    elif [[ ${(t)KUBECONFIG-} != *export* || -z "$__husk_value" ]]; then
      if [[ ${(t)HOME-} == *export* && "$__husk_home" == /* && ${#__husk_home} -le 8178 ]]; then
        printf '\e]779;%s;kubeconfig;1;unset;%s\e\\' "$_husk_tag" "$(_husk_urlencode "${__husk_home%/}/.kube/config")"
      else
        printf '\e]779;%s;kubeconfig;1;unavailable\e\\' "$_husk_tag"
      fi
    elif (( ${#__husk_value} > 8192 )); then
      printf '\e]779;%s;kubeconfig;1;unavailable\e\\' "$_husk_tag"
    else
      printf '\e]779;%s;kubeconfig;1;value;%s\e\\' "$_husk_tag" "$(_husk_urlencode "$__husk_value")"
    fi
  }

  # Private context selectors only. No CLI execution, config reads or env dump.
  # Version 2 adds the exported HOME and the names and paths that select a
  # cloud, Terraform or Python context, in the wire order parseContextOsc
  # reads. For AWS it reports only whether access keys are exported.
  __husk_report_context() {
    local __husk_previous=$?
    emulate -L zsh
    setopt localoptions no_multibyte
    local LC_ALL=C __husk_kube='' __husk_default='' __husk_docker='' __husk_context='' __husk_host=0 __husk_home=''
    local __husk_aws_keys=0 __husk_name __husk_field __husk_value __husk_out='' __husk_total=0
    local -A __husk_selected
    if [[ -n "${SSH_CONNECTION:-}${SSH_CLIENT:-}${SSH_TTY:-}" ]]; then
      printf '\e]781;%s;context;2;unavailable\e\\' "$_husk_tag"
      return "$__husk_previous"
    fi
    # Re-capture cwd after user hooks; never use app-process cwd for relatives.
    printf '\e]7;file://%s%s%s\e\\' "${HOST-}" "$(_husk_urlencode "$PWD")" "$_husk_mark"
    [[ ${(t)HOME-} == *scalar*export* && "${HOME-}" == /* ]] && __husk_home="${HOME}"
    [[ ${(t)KUBECONFIG-} == *scalar*export* ]] && __husk_kube="${KUBECONFIG-}"
    [[ -z "$__husk_kube" && -n "$__husk_home" ]] && __husk_default="${__husk_home%/}/.kube/config"
    [[ ${(t)DOCKER_CONFIG-} == *scalar*export* ]] && __husk_docker="${DOCKER_CONFIG-}"
    [[ -z "$__husk_docker" && -n "$__husk_home" ]] && __husk_docker="${__husk_home%/}/.docker"
    [[ ${(t)DOCKER_CONTEXT-} == *export* && ${(t)DOCKER_CONTEXT-} != *array* && ${(t)DOCKER_CONTEXT-} != *association* ]] && __husk_context="${DOCKER_CONTEXT-}"
    [[ ${(t)DOCKER_HOST-} == *scalar*export* && -n "${DOCKER_HOST-}" ]] && __husk_host=1
    [[ ${(t)AWS_ACCESS_KEY_ID-} == *scalar*export* && -n "${AWS_ACCESS_KEY_ID-}" ]] && __husk_aws_keys=1
    for __husk_name in AWS_PROFILE AWS_DEFAULT_PROFILE AWS_CONFIG_FILE AWS_REGION AWS_DEFAULT_REGION \
        CLOUDSDK_CONFIG CLOUDSDK_ACTIVE_CONFIG_NAME CLOUDSDK_CORE_PROJECT TF_WORKSPACE TF_DATA_DIR \
        CONDA_DEFAULT_ENV VIRTUAL_ENV AZURE_CONFIG_DIR OCI_CLI_PROFILE OCI_CLI_CONFIG_FILE; do
      [[ ${(tP)__husk_name-} == *scalar*export* ]] && __husk_selected[$__husk_name]="${(P)__husk_name}"
    done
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
        "n:${__husk_selected[AWS_PROFILE]-}" "d:${__husk_selected[AWS_DEFAULT_PROFILE]-}" "p:${__husk_selected[AWS_CONFIG_FILE]-}" \
        "n:${__husk_selected[AWS_REGION]:-${__husk_selected[AWS_DEFAULT_REGION]-}}" "f:$__husk_aws_keys" \
        "p:${__husk_selected[CLOUDSDK_CONFIG]-}" "n:${__husk_selected[CLOUDSDK_ACTIVE_CONFIG_NAME]-}" "n:${__husk_selected[CLOUDSDK_CORE_PROJECT]-}" \
        "n:${__husk_selected[TF_WORKSPACE]-}" "p:${__husk_selected[TF_DATA_DIR]-}" \
        "n:${__husk_selected[CONDA_DEFAULT_ENV]-}" "p:${__husk_selected[VIRTUAL_ENV]-}" \
        "p:${__husk_selected[AZURE_CONFIG_DIR]-}" "n:${__husk_selected[OCI_CLI_PROFILE]-}" "p:${__husk_selected[OCI_CLI_CONFIG_FILE]-}"; do
      __husk_value="${__husk_field:2}"
      if [[ ${__husk_field[1]} != p ]] && (( ${#__husk_value} > 1024 )) || (( ${#__husk_value} > 8192 )); then
        printf '\e]781;%s;context;2;unavailable\e\\' "$_husk_tag"
        return "$__husk_previous"
      fi
      (( __husk_total += ${#__husk_value} ))
      # Encode only what is set: most selectors are unset, and each encoding forks.
      if [[ ${__husk_field[1]} == d ]]; then
        [[ -z "$__husk_value" ]] || __husk_out+=",$(_husk_urlencode "$__husk_value")"
      elif [[ ${__husk_field[1]} == f || -z "$__husk_value" ]]; then
        __husk_out+=";$__husk_value"
      else
        __husk_out+=";$(_husk_urlencode "$__husk_value")"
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
    printf '\e]133;D;%s%s\e\\' "$_husk_ret" "$_husk_mark"
    printf '\e]7;file://%s%s%s\e\\' "${HOST}" "$(_husk_urlencode "$PWD")" "$_husk_mark"
    # Re-emit remote status on every prompt so the host always has current state
    # (e.g. after ssh'ing out of or back into a machine).
    _husk_detect_remote >/dev/null
    __husk_report_kubeconfig
    # Powerlevel10k moves its own precmd hook last and rebuilds PS1 there,
    # discarding a marker appended by an earlier hook. Let the theme emit its
    # supported prompt marks on every redraw instead. Session-local only: no
    # user config is edited. Checking here also handles deferred theme loading.
    if (( $+functions[p10k] && $+functions[_p9k_set_prompt] )) \
        && [[ "${POWERLEVEL9K_TERM_SHELL_INTEGRATION:-false}" != true ]]; then
      typeset -g POWERLEVEL9K_TERM_SHELL_INTEGRATION=true
      p10k reload
    fi
    # Re-inject prompt-end marker in case a framework rebuilt PS1 (p10k, starship).
    # B MUST be appended AFTER PS1 so the cursor is at the input position when
    # the OSC handler fires — prepending captures (0,0) before prompt rendering.
    if [[ "$PS1" != *$'\e]133;B\e\\'* && "$PS1" != *$'\e]133;B\a'* ]]; then
      PS1="$PS1"$'%{\e]133;B\e\\%}'
    fi

    # Prevent zsh-autosuggestions from pushing stale suggestions into the input
    # buffer on focus/resize. Some autosuggestions builds (with SHARE_HISTORY)
    # can restore the last command line when the terminal refocuses, which looks
    # like a phantom paste. Explicitly clear the suggestion so the prompt stays empty.
    if (( $+functions[_zsh_autosuggest_clear] )); then
      _zsh_autosuggest_clear 2>/dev/null
    fi
    if (( $+functions[_husk_redisable_autosuggestions] )); then
      _husk_redisable_autosuggestions
    fi
  }

  _husk_preexec() {
    local cmd="$1"
    # Emit command text for alias tracking (stripped of leading/trailing whitespace)
    if [[ -n "${cmd// /}" ]]; then
      printf '\e]778;%s;cmd;%s\e\\' "$_husk_tag" "${cmd//;/%3B}"
    fi
    printf '\e]133;C%s\e\\' "$_husk_mark"
  }

  if (( $+functions[add-zsh-hook] )); then
    add-zsh-hook precmd _husk_precmd
    # User hooks (including direnv) are registered before Husk's integration.
    # Capture their final exports before the rendered prompt-end marker.
    add-zsh-hook precmd __husk_report_context
    add-zsh-hook preexec _husk_preexec
  fi

  _husk_precmd
fi

# ---------------------------------------------------------------------------
# Husk GUI bridge command
# ---------------------------------------------------------------------------

# Emit an OSC 777 escape sequence so the Husk host can act on it.
_husk_emit() {
  printf '\e]777;%s;%s\e\\' "$_husk_tag" "$1"
}

# Unified husk CLI for bridging terminal → GUI.
# Usage:
#   husk open <path>          — open file in editor (images/HTML → preview)
#   husk preview <path|url>   — open path or URL in preview pane
#   husk notify "message"     — send a desktop notification
#   husk diff <left> <right>  — open both files in editor
#   husk help                 — show this help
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
