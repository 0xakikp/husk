/**
 * Clipboard text on its way to a shell (Phase 09 audit).
 *
 * Paste goes through xterm's `term.paste()`, which normalises line endings and
 * wraps the text in bracketed-paste markers whenever the shell has enabled
 * them (zsh, bash 5.1+, fish and PowerShell's PSReadLine do), so a multi-line
 * paste is inserted for review instead of running line by line. xterm does not
 * strip a `\x1b[201~` end marker already inside the text, the usual way to
 * break out of bracketed paste, so C0 control bytes other than tab, line feed
 * and carriage return (ESC included) are removed first. Printable text,
 * Unicode and indentation are kept as copied.
 */
export function sanitizeClipboardPaste(text: string): string {
  return text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
}
