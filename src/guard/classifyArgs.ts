/* Production Guard · argument reading shared by the tool tables (Phase 10C).
 *
 * Options are read only as far as Glyph knows them. An option it does not
 * know might take the next word as its value, so a handler treats an unknown
 * option before the word that decides the operation as making the operation
 * unknown. Values expanded at run time are never trusted to select a target
 * or to make a command safer (a dry run, a check mode). */

import type { ShellWord } from "./shellParse";
import type { CommandRisk } from "./classify";
import { patternNamesSample, sample, type PathSample } from "./glob";

export type FlagTable = {
  /** Options that take a value, such as "--context" or "-n". */
  values?: readonly string[];
  /** Options that take no value; single letters may be bundled ("-it"). */
  booleans?: readonly string[];
  /** Long options with one of these prefixes take a value ("--os-"). */
  valuePrefixes?: readonly string[];
};

export type Flags = {
  values: ReadonlySet<string>;
  booleans: ReadonlySet<string>;
  valuePrefixes: readonly string[];
};

const listOf = (value: readonly string[] | ReadonlySet<string> | undefined): string[] => value ? [...value] : [];

/** Build a table; later tables add to earlier ones. */
export function flags(...tables: (FlagTable | Flags)[]): Flags {
  return {
    values: new Set(tables.flatMap((entry) => listOf(entry.values))),
    booleans: new Set(tables.flatMap((entry) => listOf(entry.booleans))),
    valuePrefixes: tables.flatMap((entry) => [...(entry.valuePrefixes ?? [])]),
  };
}

export type ParsedArgs = {
  positionals: ShellWord[];
  /** Option name → values in order; "" when the option has no value. A null
   *  value was expanded at run time or is missing. */
  options: Map<string, (string | null)[]>;
  /** Unknown options that could take the next word, with how many
   *  positionals came before each. */
  unknown: { name: string; position: number }[];
  /** Positions (positional counts) at which a word expanded at run time. */
  dynamic: number[];
  /** Words after "--", or after `commandAfter` positionals. */
  rest: ShellWord[];
  restStarted: boolean;
};

/** Read options and positionals. With `commandAfter`, the positional after
 *  that many positionals starts `rest` (docker run IMAGE CMD…, ssh HOST
 *  CMD…). With `stopAtDashDash` false, "--" is kept as a positional. */
export function parseArgs(args: readonly ShellWord[], table: Flags, options: { commandAfter?: number; stopAtDashDash?: boolean } = {}): ParsedArgs {
  const parsed: ParsedArgs = { positionals: [], options: new Map(), unknown: [], dynamic: [], rest: [], restStarted: false };
  const put = (name: string, value: string | null) => {
    const list = parsed.options.get(name) ?? [];
    list.push(value);
    parsed.options.set(name, list);
  };
  /** A value expanded at run time is unknown; unquoted, it may also split
   *  into further words, so it counts as an expanded word itself. */
  const consume = (name: string, next: ShellWord | undefined) => {
    put(name, next && !next.dynamic ? next.value : null);
    if (next?.dynamic && next.splittable) parsed.dynamic.push(parsed.positionals.length);
  };
  const takesValue = (name: string) => table.values.has(name)
    || (name.startsWith("--") && table.valuePrefixes.some((prefix) => name.startsWith(prefix)) && !table.booleans.has(name));
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    if (parsed.restStarted) { parsed.rest.push(word); continue; }
    const value = word.value;
    if (value === "--" && !word.dynamic && options.stopAtDashDash !== false) { parsed.restStarted = true; continue; }
    if (word.dynamic) {
      parsed.dynamic.push(parsed.positionals.length);
      if (options.commandAfter !== undefined && parsed.positionals.length === options.commandAfter && !value.startsWith("-")) {
        parsed.restStarted = true;
        parsed.rest.push(word);
        continue;
      }
      parsed.positionals.push(word);
      continue;
    }
    if (value.startsWith("--") && value.length > 2) {
      const eq = value.indexOf("=");
      const name = eq > 0 ? value.slice(0, eq) : value;
      // GNU getopt_long, git, pip and others take any unambiguous start of a
      // long option (--outp for --output). It counts as every option in the
      // table it could start, and as an option Glyph does not know.
      const exact = table.values.has(name) || table.booleans.has(name) || takesValue(name);
      const candidates = exact ? [] : abbreviated(name, table);
      if (candidates.length) {
        // The program may know an option of exactly this name that the table
        // lacks (pip --pre beside --prefix), so the next word is not taken as
        // the value: it stays a positional, and the value is unknown.
        for (const candidate of candidates) put(candidate, eq > 0 ? value.slice(eq + 1) : takesValue(candidate) ? null : "");
        parsed.unknown.push({ name, position: parsed.positionals.length });
        continue;
      }
      if (eq > 0) { put(name, value.slice(eq + 1)); continue; }
      if (takesValue(name)) {
        consume(name, args[index + 1]);
        index++;
        continue;
      }
      put(name, "");
      if (!table.booleans.has(name)) parsed.unknown.push({ name, position: parsed.positionals.length });
      continue;
    }
    // -5 is a number unless the table names it (xargs -0, ssh -4).
    if (value.startsWith("-") && value.length > 1 && (!/^-\d+$/.test(value) || table.booleans.has(value) || table.values.has(value))) {
      if (takesValue(value)) {
        consume(value, args[index + 1]);
        index++;
        continue;
      }
      if (table.booleans.has(value)) { put(value, ""); continue; }
      const eq = value.indexOf("=");
      if (eq > 1 && (takesValue(value.slice(0, eq)) || table.booleans.has(value.slice(0, eq)))) { put(value.slice(0, eq), value.slice(eq + 1)); continue; }
      if (value.length > 2 && takesValue(value.slice(0, 2))) { put(value.slice(0, 2), value.slice(2)); continue; }
      // A bundle of single-letter options; the last may take a value.
      let ok = true;
      for (let at = 1; at < value.length; at++) {
        const letter = `-${value[at]}`;
        if (table.booleans.has(letter)) { put(letter, ""); continue; }
        if (takesValue(letter)) {
          const inline = value.slice(at + 1);
          if (inline) put(letter, inline);
          else { consume(letter, args[index + 1]); index++; }
          break;
        }
        ok = false;
        break;
      }
      if (!ok) {
        put(value, "");
        parsed.unknown.push({ name: value, position: parsed.positionals.length });
      }
      continue;
    }
    if (options.commandAfter !== undefined && parsed.positionals.length === options.commandAfter) {
      parsed.restStarted = true;
      parsed.rest.push(word);
      continue;
    }
    parsed.positionals.push(word);
  }
  return parsed;
}

/** The long options in the table that `name` is the start of. */
function abbreviated(name: string, table: Flags): string[] {
  if (name.length < 3) return [];
  return [...table.values, ...table.booleans].filter((option) => option.startsWith("--") && option.startsWith(name));
}

/** The long option `value` spells, exactly or as the unambiguous start GNU
 *  getopt_long, git, pip and others accept (--forc for --force), among
 *  `names`; with a value attached after "=" too. */
export function longOptionName(value: string, names: readonly string[]): string | undefined {
  if (!value.startsWith("--") || value.length < 3) return undefined;
  const name = value.split("=", 1)[0];
  return names.find((option) => option === name) ?? names.find((option) => option.startsWith("--") && option.startsWith(name));
}

/** The last value of the first option present; undefined when none is. */
export function option(parsed: ParsedArgs, ...names: string[]): string | null | undefined {
  for (const name of names) {
    const values = parsed.options.get(name);
    if (values?.length) return values[values.length - 1];
  }
  return undefined;
}

export function hasOption(parsed: ParsedArgs, ...names: string[]): boolean {
  return names.some((name) => parsed.options.has(name));
}

/** Every value of these options, in order. */
export function optionValues(parsed: ParsedArgs, ...names: string[]): (string | null)[] {
  return names.flatMap((name) => parsed.options.get(name) ?? []);
}

/** A short option that may appear inside a bundle (-rf, -fr). */
export function hasLetter(parsed: ParsedArgs, letter: string, ...long: string[]): boolean {
  if (long.some((name) => parsed.options.has(name))) return true;
  for (const name of parsed.options.keys()) {
    if (/^-[A-Za-z0-9]+$/.test(name) && name.slice(1).includes(letter)) return true;
  }
  return false;
}

/** An unknown option came before positional `position` (0-based), where it
 *  could have swallowed the word that decides the operation. */
export function unknownBefore(parsed: ParsedArgs, position: number): string | null {
  return parsed.unknown.find((entry) => entry.position <= position)?.name ?? null;
}

/** A word expanded at run time came at or before positional `position`. */
export function dynamicBefore(parsed: ParsedArgs, position: number): boolean {
  return parsed.dynamic.some((at) => at <= position);
}

export function lit(word: ShellWord | undefined): string | null {
  return word && !word.dynamic ? word.value : null;
}

/** A word the shell builds when the command runs, other than `~` and a
 *  file name pattern: it could be any text, including an option. */
export function runtimeWord(word: ShellWord): boolean {
  return word.dynamic && word.home !== true && word.pattern !== true;
}

/** The words given to an output option, in any of its spellings: `-o x`,
 *  `-ox`, `--output x` and `--output=x`. A short option may end a bundle
 *  (`-ro x`). */
export function optionWords(args: readonly ShellWord[], short: readonly string[], long: readonly string[] = []): ShellWord[] {
  const out: ShellWord[] = [];
  for (let index = 0; index < args.length; index++) {
    const word = args[index];
    const value = word.value;
    if (value === "--" && !word.dynamic) break;
    const next = args[index + 1];
    const longName = word.dynamic ? undefined : longOptionName(value, long);
    if (longName) {
      const eq = value.indexOf("=");
      if (eq < 0) { if (next) out.push(next); index++; }
      else out.push({ ...word, value: value.slice(eq + 1), home: undefined });
      continue;
    }
    for (const name of short) {
      if (value === name) { if (next) out.push(next); index++; break; }
      if (/^-[A-Za-z0-9]$/.test(name) && /^-[A-Za-z0-9]+$/.test(value) && value.endsWith(name[1]) && value.length > 2 && !value.startsWith("--")) {
        if (next) out.push(next);
        index++;
        break;
      }
      if (value.startsWith(name) && value.length > name.length && !value.startsWith("--")) { out.push({ ...word, value: value.slice(name.length), home: undefined }); break; }
    }
  }
  return out;
}

export function words(values: readonly string[]): ShellWord[] {
  return values.map((value) => ({ value, dynamic: false, splittable: false, quoted: false }));
}

/** The literal positionals, with expanded ones shown as a placeholder. */
export function shown(list: readonly ShellWord[], limit = 6): string[] {
  const out = list.slice(0, limit).map((word) => word.dynamic ? "(chosen at run time)" : word.value);
  if (list.length > limit) out.push(`and ${list.length - limit} more`);
  return out;
}

/* ── Paths ──────────────────────────────────────────────────────────────── */

/** Files that hold credentials by what they are, whatever else is in them. */
const CREDENTIAL_FILES = [
  /(?:^|\/)\.env(?:\.[\w.-]+)?$/i,
  /(?:^|\/)id_(?:rsa|dsa|ecdsa|ed25519)(?:-cert)?$/i,
  /\.(?:pem|key|p12|pfx|jks|keystore|kdbx|ovpn|asc|gpg)$/i,
  /(?:^|\/)\.(?:netrc|pgpass|npmrc|pypirc|git-credentials|vault-token|my\.cnf|s3cfg|boto|htpasswd|dockercfg)$/i,
  /(?:^|\/)\.(?:aws|ssh|gnupg|azure|oci|kube|docker)(?:\/|$)/i,
  /(?:^|\/)\.config\/(?:gh|gcloud|hub|op|doctl|helm)(?:\/|$)/i,
  /(?:^|\/)kubeconfig[^/]*$/i,
  /(?:^|\/)credentials?(?:\.[a-z]+)?$/i,
  /(?:^|\/)[^/]*private[-_]?key[^/]*$/i,
  /^\/etc\/(?:shadow|gshadow|sudoers|master\.passwd)/,
  /\.tfstate(?:\.backup)?$/i,
  /\.tfvars(?:\.json)?$/i,
  /(?:^|\/)service[-_]?account[^/]*\.json$/i,
  /(?:^|\/)\.(?:bash|zsh|psql|mysql|python|node_repl)_history$/i,
  /(?:^|\/)Library\/Keychains\//,
];

/** Names that suggest credentials but are as often ordinary files (a
 *  ForgotPassword.tsx, design tokens.css): a command that prints one asks
 *  first, while a tool read relies on scanning the content. */
const CREDENTIAL_NAMES = [
  /(?:^|\/)[^/]*(?:secret|password|passwd)s?(?:\.[a-z0-9]+)?$/i,
  /(?:^|\/)(?:[\w-]*[-_.])?(?:access[-_]?|api[-_]?|auth[-_]?)?tokens?(?:\.[a-z0-9]+)?$/i,
];

/** A path whose contents are likely credentials. Checked on the literal
 *  text: `~/.aws/credentials` and `$HOME/.aws/credentials` both match. */
export function sensitiveReadPath(path: string): boolean {
  const value = path.trim();
  return value.length > 0 && (credentialFilePath(value) || CREDENTIAL_NAMES.some((pattern) => pattern.test(value)));
}

/** A path that is a credential file by its kind or place (keys, kubeconfigs,
 *  Terraform state, cloud and SSH folders), not only by a telling name. */
export function credentialFilePath(path: string): boolean {
  const value = path.trim();
  return value.length > 0 && CREDENTIAL_FILES.some((pattern) => pattern.test(value));
}

/** Names the read list stands for, for patterns: a pattern that could name
 *  one of them (`~/.a?s/credential?`, `~/.ssh/id_*`) reads credentials. Each
 *  one passes sensitiveReadPath, which a test checks. */
export const SENSITIVE_READ_SAMPLES: readonly PathSample[] = [
  ...[".env", ".env.local", ".env.production", ".env.development", "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", "id_rsa-cert", "id_ed25519-cert",
    "key.pem", "server.key", "cert.p12", "cert.pfx", "store.jks", "app.keystore", "vault.kdbx", "client.ovpn", "key.asc", "key.gpg",
    ".netrc", ".pgpass", ".npmrc", ".pypirc", ".git-credentials", ".vault-token", ".my.cnf", ".s3cfg", ".boto", ".htpasswd", ".dockercfg",
    "kubeconfig", "kubeconfig.yaml", "credentials", "credential", "credentials.json", "credentials.csv",
    "secret", "secrets", "secrets.json", "secrets.yaml", "secrets.yml", "password", "passwords", "passwd",
    "token", "tokens", "token.json", "api_token", "access_token", "auth_token", "api-token", "private_key", "private_key.pem", "privatekey",
    "terraform.tfstate", "terraform.tfstate.backup", "terraform.tfvars", "terraform.tfvars.json",
    "service-account.json", "service_account.json", "serviceaccount.json",
    ".bash_history", ".zsh_history", ".psql_history", ".mysql_history", ".python_history", ".node_repl_history",
    "/etc/shadow", "/etc/gshadow", "/etc/sudoers", "/etc/master.passwd"].map((path) => sample(path)),
  ...[".aws", ".ssh", ".gnupg", ".azure", ".oci", ".kube", ".docker", ".config/gh", ".config/gcloud", ".config/hub", ".config/op",
    ".config/doctl", ".config/helm", "Library/Keychains"].map((path) => sample(path, true)),
];

/** A file name pattern that could name a file the read list covers. */
export function sensitiveReadPattern(pattern: string): boolean {
  return patternNamesSample(pattern, SENSITIVE_READ_SAMPLES);
}

const DATA_READ = /^\/var\/log(?:\/|$)|\.(?:log(?:\.\d+)?(?:\.gz)?|csv|tsv|sql(?:\.gz)?|dump|dmp|bak|db|sqlite3?|jsonl|ndjson|parquet)$/i;

/** Logs, exports, dumps and databases: their contents can be customer data. */
export function dataReadPath(path: string): boolean {
  return DATA_READ.test(path.trim());
}

export const DATA_READ_SAMPLES: readonly PathSample[] = [
  ...["app.log", "app.log.1", "app.log.gz", "data.csv", "data.tsv", "dump.sql", "dump.sql.gz", "db.dump", "db.dmp", "db.bak", "app.db",
    "app.sqlite", "app.sqlite3", "events.jsonl", "events.ndjson", "table.parquet"].map((path) => sample(path)),
  sample("/var/log", true),
];

export function dataReadPattern(pattern: string): boolean {
  return patternNamesSample(pattern, DATA_READ_SAMPLES);
}

/** macOS folders compare without case, so /ETC and library/launchagents
 *  are the same folders. */
const SENSITIVE_WRITE = [
  /(?:^|\/)\.(?:bashrc|bash_profile|bash_login|bash_logout|profile|zshrc|zprofile|zshenv|zlogin|zlogout|cshrc|tcshrc|kshrc|inputrc|login|gitconfig)$/i,
  // Editors, terminal multiplexers and package managers read these at start
  // and can run commands from them; .netrc holds passwords.
  /(?:^|\/)\.(?:vimrc|gvimrc|exrc|emacs|tmux\.conf|npmrc|yarnrc|yarnrc\.yml|netrc)$/i,
  /(?:^|\/)\.(?:ssh|aws|gnupg|azure|oci|kube|docker|emacs\.d)(?:\/|$)/i,
  /(?:^|\/)\.config\/(?:gh|gcloud|fish|git|nvim|autostart|systemd)(?:\/|$)/i,
  /(?:^|\/)(?:authorized_keys|known_hosts)$/i,
  /^\/(?:etc|bin|sbin|usr|boot|dev|lib|lib64|System|Library|var\/root|root)(?:\/|$)/i,
  /^\/private\/(?:etc|var\/root|var\/db)(?:\/|$)/i,
  /(?:^|\/)\.git\/(?:config|hooks)(?:\/|$)/i,
  /(?:^|\/)(?:crontab|sudoers)$/i,
  // The folder itself, too: cp evil.plist ~/Library/LaunchAgents.
  /(?:^|\/)Library\/(?:LaunchAgents|LaunchDaemons)(?:\/|$)/i,
];

/** Writing here changes how shells start, who can log in or the system
 *  itself: destructive. Anything else is an ordinary file write. */
export function writeRisk(path: string): CommandRisk {
  const value = path.trim();
  if (/^\/dev\/(?:null|stdout|stderr|tty|fd\/[0-2])$/.test(value)) return "read-only";
  return SENSITIVE_WRITE.some((pattern) => pattern.test(value)) ? "destructive" : "mutating";
}

/** Names the write list stands for; each passes writeRisk as destructive. */
export const SENSITIVE_WRITE_SAMPLES: readonly PathSample[] = [
  ...[".bashrc", ".bash_profile", ".bash_login", ".bash_logout", ".profile", ".zshrc", ".zprofile", ".zshenv", ".zlogin", ".zlogout",
    ".cshrc", ".tcshrc", ".kshrc", ".inputrc", ".login", ".gitconfig", "authorized_keys", "known_hosts", "crontab", "sudoers",
    ".vimrc", ".gvimrc", ".exrc", ".emacs", ".tmux.conf", ".npmrc", ".yarnrc", ".yarnrc.yml", ".netrc", "Library/LaunchAgents", "Library/LaunchDaemons"].map((path) => sample(path)),
  ...[".ssh", ".aws", ".gnupg", ".azure", ".oci", ".kube", ".docker", ".emacs.d", ".config/gh", ".config/gcloud", ".config/fish", ".config/git",
    ".config/nvim", ".config/autostart", ".config/systemd",
    ".git/config", ".git/hooks", "Library/LaunchAgents", "Library/LaunchDaemons",
    "/etc", "/bin", "/sbin", "/usr", "/boot", "/dev", "/lib", "/lib64", "/System", "/Library", "/var/root", "/root",
    "/private/etc", "/private/var/root", "/private/var/db"].map((path) => sample(path, true)),
];

/** writeRisk for a file name pattern: destructive when it could name a
 *  shell, SSH, credential or system file. */
export function writeRiskPattern(pattern: string): CommandRisk {
  return patternNamesSample(pattern, SENSITIVE_WRITE_SAMPLES) ? "destructive" : "mutating";
}

/** Assignments that change which program runs, inject code, or change what
 *  later commands load or where `~` and `cd` lead. */
const CODE_ENVIRONMENT = new RegExp(`^(?:${[
  "PATH", "LD_[A-Z_]+", "DYLD_[A-Z_]+", "BASH_ENV", "ENV", "PROMPT_COMMAND", "PS[0-4]", "PROMPT[0-4]?", "RPROMPT[0-9]?", "RPS[12]",
  "IFS", "SHELLOPTS", "BASHOPTS", "HOME", "CDPATH", "ZDOTDIR", "HISTFILE", "INPUTRC", "SHELL", "FPATH", "XDG_CONFIG_HOME",
  "GIT_SSH", "GIT_SSH_COMMAND", "GIT_EXTERNAL_DIFF", "GIT_PAGER", "GIT_EDITOR", "GIT_SEQUENCE_EDITOR", "GIT_EXEC_PATH", "GIT_CONFIG[A-Z_0-9]*",
  "GIT_ASKPASS", "GIT_PROXY_COMMAND", "GIT_TEMPLATE_DIR", "GIT_DIR", "GIT_COMMON_DIR", "SSH_ASKPASS", "SUDO_ASKPASS", "RSYNC_RSH", "CVS_RSH",
  "PAGER", "MANPAGER", "GH_PAGER", "BAT_PAGER", "DELTA_PAGER", "SYSTEMD_PAGER", "LESSOPEN", "LESSCLOSE", "LESSKEY", "LESSKEYIN",
  "EDITOR", "VISUAL", "KUBE_EDITOR", "KUBECTL_EXTERNAL_DIFF", "BROWSER", "GH_BROWSER",
  "NODE_OPTIONS", "NODE_PATH", "PYTHONSTARTUP", "PYTHONPATH", "PYTHONHOME", "PERL5OPT", "PERL5LIB", "RUBYOPT", "RUBYLIB",
  "JAVA_TOOL_OPTIONS", "_JAVA_OPTIONS", "JDK_JAVA_OPTIONS", "CLASSPATH", "RUSTC_WRAPPER", "RUSTC", "[Nn][Pp][Mm]_[Cc][Oo][Nn][Ff][Ii][Gg]_[A-Za-z0-9_]+",
  "RIPGREP_CONFIG_PATH", "FZF_DEFAULT_COMMAND", "FZF_DEFAULT_OPTS", "FZF_DEFAULT_OPTS_FILE", "BAT_CONFIG_PATH", "WGETRC", "CURL_HOME",
  // Options a pager, man, make or a build tool reads on every run: LESS='+!cmd',
  // GOFLAGS=-toolexec=…, MAKEFLAGS=--eval=…, JVM -javaagent:….
  "MANOPT", "GOFLAGS", "GOENV", "GOTOOLCHAIN", "MAKEFLAGS", "GNUMAKEFLAGS", "MFLAGS", "MAKEFILES", "MAKESHELL",
  "MAVEN_OPTS", "MAVEN_ARGS", "GRADLE_OPTS", "JAVA_OPTS", "RUSTFLAGS", "RUSTDOCFLAGS", "CARGO_ENCODED_RUSTFLAGS", "CARGO_HOME",
  "CARGO_BUILD_[A-Z_]+", "CARGO_TARGET_[A-Z0-9_]+_(?:LINKER|RUNNER|RUSTFLAGS)", "BUNDLE_GEMFILE", "GEM_HOME", "GEM_PATH", "PYTHONUSERBASE",
  // Where packages come from.
  "GOPROXY", "GOSUMDB", "GONOSUMDB", "GONOSUMCHECK", "GOINSECURE", "PIP_(?:INDEX_URL|EXTRA_INDEX_URL|FIND_LINKS|CONFIG_FILE)",
  "UV_(?:INDEX_URL|EXTRA_INDEX_URL|INDEX|DEFAULT_INDEX|FIND_LINKS|CONFIG_FILE)", "YARN_(?:REGISTRY|NPM_REGISTRY_SERVER|RC_FILENAME|YARN_PATH)",
  // Where later commands connect and whether they check whom they reach: a
  // proxy, or a certificate check turned off or pointed at other
  // certificates, lets another machine answer for a package server (Phase 12
  // audit).
  "(?:HTTPS?|ALL|FTP)_PROXY", "(?:https?|all|ftp)_proxy", "NODE_TLS_REJECT_UNAUTHORIZED", "NODE_EXTRA_CA_CERTS", "GIT_SSL_NO_VERIFY",
  "GIT_SSL_CAINFO", "GIT_SSL_CAPATH", "GIT_PROXY_SSL_CAINFO", "SSL_CERT_FILE", "SSL_CERT_DIR", "REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE",
  "PIP_CERT", "PIP_TRUSTED_HOST", "PIP_PROXY", "PYTHONHTTPSVERIFY", "UV_INSECURE_HOST", "UV_NATIVE_TLS", "CARGO_HTTP_PROXY", "CARGO_HTTP_CAINFO",
  "YARN_HTTPS?_PROXY", "YARN_CA_FILE_PATH", "YARN_ENABLE_STRICT_SSL", "YARN_UNSAFE_HTTP_WHITELIST", "BUNDLE_SSL_VERIFY_MODE",
  // zsh arrays tied to the variables above, and hooks run at every prompt.
  "path", "fpath", "cdpath", "module_path", "(?:precmd|preexec|chpwd|periodic|zshaddhistory|zshexit)_functions",
].join("|")})$`);

/** Variables makefiles and build tools run as a command. */
const BUILD_COMMAND = /^(?:CC|CXX|CPP|LD|AR|AS|NM|RANLIB|STRIP|OBJCOPY|FC|F77|HOSTCC|HOSTCXX)$/;
/** Variables they put into a compiler or linker command. */
const BUILD_FLAGS = /^(?:[A-Z]*FLAGS|LDLIBS|LIBS)$/;
/** A compiler or binutils program, optionally through ccache. */
const SAFE_BUILD_TOOL = /^(?:s?ccache )?(?:\/usr(?:\/local)?\/bin\/|\/opt\/homebrew\/bin\/)?(?:[a-z0-9_]+(?:-[a-z0-9_]+)*-)?(?:gcc|g\+\+|cc|c\+\+|cpp|clang|clang\+\+|clang-cpp|ld|ld\.lld|ld\.gold|lld|ar|as|nm|ranlib|strip|objcopy|gfortran|icc|icx|icpx|tcc|emcc|em\+\+|llvm-(?:ar|nm|ranlib|strip|objcopy))(?:-\d+(?:\.\d+)*)?$/;
/** Compiler options that run another program or load code into the
 *  compiler: -wrapper, -fplugin, -B, -specs, response files, plugins given
 *  to the linker or assembler. */
const RISKY_BUILD_FLAG = /^(?:-wrapper|-fplugin|-B|--?specs|-Xclang|-Xlinker|-Xassembler|-Xpreprocessor|--plugin|-load|@)|^-W[lap],.*(?:plugin|load|wrap|specs)|^-fuse-ld=.*\//;
const FLAG_VALUE = /^-(?:isystem|framework|arch|isysroot|include|I|L|D|U|x)$/;

function plainBuildFlags(value: string): boolean {
  if (/[;|&<>()$`\\'"\n]/.test(value)) return false;
  const tokens = value.trim().split(/\s+/).filter(Boolean);
  return tokens.every((token, index) => !RISKY_BUILD_FLAG.test(token) && (token.startsWith("-") || FLAG_VALUE.test(tokens[index - 1] ?? "")));
}

/** A variable that decides which program runs or what it loads. With a
 *  value, a compiler variable naming a plain compiler, or plain compiler
 *  flags, does not count; without one (null) Glyph cannot tell. */
/** less options that only change how it shows text; any other (+cmd,
 *  -k, -o, --lesskey-src, -T) can run a command or write a file. */
const PLAIN_LESS_OPTION = /^(?:-[FRXSiIMmNnrQqeEKWwJ~]+|-[xzjy#]\d+|--(?:mouse|use-color|RAW-CONTROL-CHARS|quit-if-one-screen|no-init|chop-long-lines|ignore-case|IGNORE-CASE|LONG-PROMPT|LINE-NUMBERS|quiet|silent|status-column|tabs=\d+|window=-?\d+))$/;

export function codeEnvironmentVariable(name: string, value: string | null = null): boolean {
  if (CODE_ENVIRONMENT.test(name)) return true;
  if (name === "LESS") return value === null || !value.trim().split(/\s+/).filter(Boolean).every((token) => PLAIN_LESS_OPTION.test(token));
  if (BUILD_COMMAND.test(name)) return value === null || !SAFE_BUILD_TOOL.test(value.trim());
  if (BUILD_FLAGS.test(name)) return value === null || !plainBuildFlags(value);
  return false;
}

/** Literal text containing `$(` or a backtick: stored in a variable or
 *  given to let, [[, read or test, arithmetic evaluation runs it later
 *  (`x='a[$(cmd)]'; (( x ))`). */
export function plantsSubstitution(text: string): boolean {
  return /\$\(|`/.test(text);
}

/** A program name as shown to the user. */
export function programDisplay(written: string): string {
  return written.length > 80 ? `${written.slice(0, 77)}…` : written;
}
