/* Glyph's shell integration reports the folder, command boundaries, SSH,
   cluster context and `husk` requests as escape sequences in the terminal's
   output. Anything a terminal displays can contain the same sequences: a file
   shown with cat, a log, a page fetched with curl, a remote host's output.
   So every shell Glyph starts gets a random key (HUSK_SHELL_KEY, checked in
   shell_init.rs), and Glyph's scripts add it to each report they print: after
   `husk@` at the start of OSC 777, 778, 779 and 781, and as a last `;husk@KEY`
   field of OSC 7 and OSC 133 C and D.

   Once a terminal has sent one keyed report, the registry stops believing
   unkeyed ones that could change what Glyph thinks about it (PHASE11 §7,
   PRODUCTION_GUARD A8). Before that, and for shells without Glyph's
   integration, nothing changes: there is nothing to tell them apart by.
   A report with a wrong key is never believed. The key guards against text a
   terminal displays, not against programs the shell runs: those can read it,
   as they could already write anything to the terminal. */

const KEY = /^[0-9a-f]{32}$/;
const TAG = "husk@";

/** shell: printed by Glyph's integration in this terminal. unkeyed: carries
 * no key. forged: carries a key that is not this terminal's. */
export type ReportOrigin = "shell" | "unkeyed" | "forged";
export type ShellReport = { origin: ReportOrigin; data: string };

export function createShellKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** OSC 777, 778, 779 and 781. A keyed report comes back with the plain
 * `husk;` lead the parsers already read. */
export function readLeadingKey(data: string, key: string): ShellReport {
  if (!data.startsWith(TAG)) return { origin: "unkeyed", data };
  const end = data.indexOf(";");
  const given = data.slice(TAG.length, end < 0 ? undefined : end);
  if (!KEY.test(key) || given !== key) return { origin: "forged", data };
  return { origin: "shell", data: `husk${end < 0 ? "" : data.slice(end)}` };
}

/** OSC 7 and OSC 133. A keyed report comes back without its key field. The
 * scripts percent-encode `;` in a folder, so the key is the last field. */
export function readTrailingKey(data: string, key: string): ShellReport {
  const at = data.lastIndexOf(`;${TAG}`);
  if (at < 0) return { origin: "unkeyed", data };
  const given = data.slice(at + 1 + TAG.length);
  if (!KEY.test(key) || given !== key) return { origin: "forged", data };
  return { origin: "shell", data: data.slice(0, at) };
}
