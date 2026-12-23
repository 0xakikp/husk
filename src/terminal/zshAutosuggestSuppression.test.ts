import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/* Regression coverage for the intentional zsh-autosuggestions suppression in
   Glyph sessions (3104f81: the plugin could recall the previous command into
   the prompt on focus/resize, a "phantom paste", and it would duplicate
   Glyph's own suggestion dropdown). Only the suppression block runs, in
   `zsh -f`, so no user dotfiles or plugins are ever loaded. */
const source = readFileSync(new URL("../../src-tauri/src/scripts/zshrc.zsh", import.meta.url), "utf8");
const start = source.indexOf("_husk_disable_autosuggestions() {");
const end = source.indexOf('ZSH_AUTOSUGGEST_DISABLE="1"', start) + 'ZSH_AUTOSUGGEST_DISABLE="1"'.length;
const block = source.slice(start, end);
const redisableStart = source.indexOf("_husk_redisable_autosuggestions() {");
const redisableEnd = source.indexOf("# end _husk_redisable_autosuggestions", redisableStart);
const redisable = source.slice(redisableStart, redisableEnd);

function run(setup: string, after: string) {
  return execFileSync("/bin/zsh", ["-f", "-c", `
    autoload -Uz add-zsh-hook
    ${setup}
    ${block}
    ${after}
    true
  `], { encoding: "utf8", timeout: 5000 });
}

describe.skipIf(!existsSync("/bin/zsh"))("zsh-autosuggestions suppression in Glyph sessions", () => {
  it("finds the suppression block in the shipped script", () => {
    expect(start).toBeGreaterThan(0);
    expect(block).toContain("_husk_disable_autosuggestions\n");
  });

  it("disables a user's loaded zsh-autosuggestions for this session only", () => {
    const output = run(`
      typeset -g disabled=0
      _zsh_autosuggest_start() { :; }
      _zsh_autosuggest_fetch() { :; }
      _zsh_autosuggest_disable() { disabled=1; }
      add-zsh-hook precmd _zsh_autosuggest_start
      zmodload zsh/zle zsh/zleparameter
      _accept() { :; }
      zle -N autosuggest-accept _accept
      zle -N autosuggest-suggest _accept
      (( $+widgets[autosuggest-accept] )) && print widget-before
    `, `
      print -r -- "disabled=$disabled"
      print -r -- "precmd=\${precmd_functions[*]}"
      (( $+functions[_zsh_autosuggest_start] )) && print start-present || print start-removed
      print -r -- "flag=$ZSH_AUTOSUGGEST_DISABLE"
      (( $+widgets[autosuggest-accept] || $+widgets[autosuggest-suggest] )) && print widget-after
    `);
    expect(output).toContain("disabled=1");
    expect(output).not.toMatch(/precmd=.*_zsh_autosuggest_start/);
    expect(output).toContain("start-removed");
    expect(output).toContain("widget-before");
    expect(output).not.toContain("widget-after");
    expect(output).toContain("flag=1");
  });

  it("is a no-op in a clean shell without the plugin", () => {
    const output = run(`zmodload zsh/zle zsh/zleparameter`, `
      print -r -- "flag=$ZSH_AUTOSUGGEST_DISABLE"
      (( $+functions[_husk_disable_autosuggestions] )) && print helper-left || print helper-gone
    `);
    expect(output).toContain("flag=1");
  });

  it("disables a plugin that loads after the guard, on the next prompt", () => {
    // Real plugin semantics: wrapped widgets check _ZSH_AUTOSUGGEST_DISABLED.
    const output = execFileSync("/bin/zsh", ["-f", "-c", `
      autoload -Uz add-zsh-hook
      zmodload zsh/zle zsh/zleparameter
      ${block}
      _zsh_autosuggest_disable() { typeset -g _ZSH_AUTOSUGGEST_DISABLED; }
      _accept() { :; }
      zle -N autosuggest-accept _accept
      ${redisable}
      _husk_redisable_autosuggestions
      (( \${+_ZSH_AUTOSUGGEST_DISABLED} )) && print plugin-disabled
      (( $+widgets[autosuggest-accept] )) && print widget-after
      true
    `], { encoding: "utf8", timeout: 5000 });
    expect(redisableStart).toBeGreaterThan(start);
    expect(output).toContain("plugin-disabled");
    expect(output).not.toContain("widget-after");
    expect(source).toMatch(/_husk_precmd\(\) \{[\s\S]*?_husk_redisable_autosuggestions\n/);
  });

  it("never writes to the user's dotfiles", () => {
    expect(redisable).not.toMatch(/>>?\s*["']?(\$HOME|~|\$\{?ZDOTDIR)/);
    expect(block).not.toMatch(/>>?\s*["']?(\$HOME|~|\$\{?ZDOTDIR|\$\{?HUSK_USER_ZDOTDIR)/);
    expect(block).not.toMatch(/\b(sed -i|tee|cp|mv|rm)\b/);
  });
});
