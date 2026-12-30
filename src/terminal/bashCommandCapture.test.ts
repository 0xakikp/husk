import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readLeadingKey, readTrailingKey } from "./shellKey";

/* Phase 09 audit: bash reported the previous command in OSC 778 because PS0's
   $(...) subshell could not reset the parent's DEBUG-trap state (verified on
   bash 5.2). __husk_ps0 now reads the line from history and reports it only
   when its history number is the one the prompt recorded. The prompt flow
   itself (PS0, HISTCMD, HISTCONTROL) was verified in an interactive bash 5.2. Only the function
   runs here, in a non-interactive bash with history pointed at /dev/null. */
const source = readFileSync(new URL("../../src-tauri/src/scripts/bashrc.bash", import.meta.url), "utf8");
const start = source.indexOf("  __husk_ps0() {");
const end = source.indexOf("\n  }\n", start) + 4;
const ps0 = source.slice(start, end);
// The key header, so the function prints what a Glyph shell prints.
const keyHeader = source.match(/^_husk_key=[\s\S]*?^unset _husk_key$/m)![0];
const KEY = "0123456789abcdef0123456789abcdef";

// The number of the newest history entry, as the prompt would have expected it.
const last = `$(HISTTIMEFORMAT= builtin history 1 | awk '{print $1}')`;

function run(body: string, key = "") {
  return execFileSync("/bin/bash", ["--norc", "-c", `set -o history; HISTFILE=/dev/null\n${keyHeader}\n${ps0}\n${body}`], { encoding: "utf8", timeout: 5000, env: { ...process.env, HUSK_SHELL_KEY: key } });
}

describe.skipIf(!existsSync("/bin/bash"))("bash command capture", () => {
  it("reports the command line being run, encoded as zsh does", () => {
    const out = run(`history -s 'git push; echo ok'; __husk_next_hist=${last}; __husk_ps0`);
    expect(out).toBe("\x1b]778;husk;cmd;git push%3B echo ok\x1b\\\x1b]133;C\x1b\\");
  });

  it("adds the terminal's key to the command and its start (PHASE11 §7)", () => {
    const out = run(`history -s 'git push; echo ok'; __husk_next_hist=${last}; __husk_ps0`, KEY);
    expect(out).toBe(`\x1b]778;husk@${KEY};cmd;git push%3B echo ok\x1b\\\x1b]133;C;husk@${KEY}\x1b\\`);
    const [command, start] = out.split("\x1b\\").map((osc) => osc.replace(/^\x1b\]\d+;/, ""));
    expect(readLeadingKey(command, KEY)).toEqual({ origin: "shell", data: "husk;cmd;git push%3B echo ok" });
    expect(readTrailingKey(start, KEY)).toEqual({ origin: "shell", data: "C" });
  });

  it("reports nothing rather than an older line the shell did not record", () => {
    const out = run(`history -s 'echo older'; __husk_next_hist=$(( ${last} + 1 )); __husk_ps0`);
    expect(out).toBe("\x1b]133;C\x1b\\");
  });

  it("installs no DEBUG trap", () => {
    expect(source).not.toMatch(/trap\s+\S+\s+DEBUG/);
    expect(source).toContain("__husk_next_hist=${HISTCMD:-}");
  });
});
