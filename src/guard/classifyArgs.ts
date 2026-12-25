/* Production Guard · argument reading shared by the tool tables (Phase 10C).
 *
 * Options are read only as far as Glyph knows them. An option it does not
 * know might take the next word as its value, so a handler treats an unknown
 * option before the word that decides the operation as making the operation
 * unknown. Values expanded at run time are never trusted to select a target
 * or to make a command safer (a dry run, a check mode). */

import type { ShellWord } from "./shellParse";
import type { CommandRisk } from "./classify";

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
      if (eq > 0) { put(value.slice(0, eq), value.slice(eq + 1)); continue; }
      if (takesValue(value)) {
        consume(value, args[index + 1]);
        index++;
        continue;
      }
      put(value, "");
      if (!table.booleans.has(value)) parsed.unknown.push({ name: value, position: parsed.positionals.length });
      continue;
    }
    if (value.startsWith("-") && value.length > 1 && !/^-\d+$/.test(value)) {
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

const SENSITIVE_READ = [
  /(?:^|\/)\.env(?:\.[\w.-]+)?$/i,
  /(?:^|\/)id_(?:rsa|dsa|ecdsa|ed25519)(?:-cert)?$/i,
  /\.(?:pem|key|p12|pfx|jks|keystore|kdbx|ovpn|asc|gpg)$/i,
  /(?:^|\/)\.(?:netrc|pgpass|npmrc|pypirc|git-credentials|vault-token|my\.cnf|s3cfg|boto|htpasswd|dockercfg)$/i,
  /(?:^|\/)\.(?:aws|ssh|gnupg|azure|oci|kube|docker)(?:\/|$)/i,
  /(?:^|\/)\.config\/(?:gh|gcloud|hub|op|doctl|helm)(?:\/|$)/i,
  /(?:^|\/)kubeconfig[^/]*$/i,
  /(?:^|\/)credentials?(?:\.[a-z]+)?$/i,
  /(?:^|\/)[^/]*(?:secret|password|passwd)s?(?:\.[a-z0-9]+)?$/i,
  /(?:^|\/)(?:[\w-]*[-_.])?(?:access[-_]?|api[-_]?|auth[-_]?)?tokens?(?:\.[a-z0-9]+)?$/i,
  /(?:^|\/)[^/]*private[-_]?key[^/]*$/i,
  /^\/etc\/(?:shadow|gshadow|sudoers|master\.passwd)/,
  /\.tfstate(?:\.backup)?$/i,
  /\.tfvars(?:\.json)?$/i,
  /(?:^|\/)service[-_]?account[^/]*\.json$/i,
  /(?:^|\/)\.(?:bash|zsh|psql|mysql|python|node_repl)_history$/i,
  /(?:^|\/)Library\/Keychains\//,
];

/** A path whose contents are likely credentials. Checked on the literal
 *  text: `~/.aws/credentials` and `$HOME/.aws/credentials` both match. */
export function sensitiveReadPath(path: string): boolean {
  const value = path.trim();
  return value.length > 0 && SENSITIVE_READ.some((pattern) => pattern.test(value));
}

const SENSITIVE_WRITE = [
  /(?:^|\/)\.(?:bashrc|bash_profile|bash_login|bash_logout|profile|zshrc|zprofile|zshenv|zlogin|zlogout|cshrc|tcshrc|kshrc|inputrc|login|gitconfig)$/i,
  /(?:^|\/)\.(?:ssh|aws|gnupg|azure|oci|kube|docker)(?:\/|$)/i,
  /(?:^|\/)\.config\/(?:gh|gcloud|fish|git)(?:\/|$)/i,
  /(?:^|\/)(?:authorized_keys|known_hosts)$/i,
  /^\/(?:etc|bin|sbin|usr|boot|dev|lib|lib64|System|Library|var\/root|root)(?:\/|$)/,
  /^\/private\/(?:etc|var\/root|var\/db)(?:\/|$)/,
  /(?:^|\/)\.git\/(?:config|hooks)(?:\/|$)/i,
  /(?:^|\/)(?:crontab|sudoers)$/i,
  /(?:^|\/)Library\/(?:LaunchAgents|LaunchDaemons)\//,
];

/** Writing here changes how shells start, who can log in or the system
 *  itself: destructive. Anything else is an ordinary file write. */
export function writeRisk(path: string): CommandRisk {
  const value = path.trim();
  if (/^\/dev\/(?:null|stdout|stderr|tty|fd\/[0-2])$/.test(value)) return "read-only";
  return SENSITIVE_WRITE.some((pattern) => pattern.test(value)) ? "destructive" : "mutating";
}

/** A program name as shown to the user. */
export function programDisplay(written: string): string {
  return written.length > 80 ? `${written.slice(0, 77)}…` : written;
}
