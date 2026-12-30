import { describe, expect, it } from "vitest";
import { decodeAnsiC, parseShell, type ShellWord } from "./shellParse";

/* Production Guard shell reader (Phase 10C). Synthetic strings only; nothing
 * is expanded or run. */

const words = (text: string, index = 0): ShellWord[] => parseShell(text).commands[index].words;
const word = (text: string, at: number) => words(text)[at];

describe("ANSI-C quoting", () => {
  it("decodes the escapes bash 3.2 and zsh agree on", () => {
    expect(decodeAnsiC("-delet\\145")).toBe("-delete");
    expect(decodeAnsiC("\\x3d")).toBe("=");
    expect(decodeAnsiC("a\\tb\\\\c\\'d\\\"e\\?")).toBe("a\tb\\c'd\"e?");
    expect(decodeAnsiC("\\101\\x42")).toBe("AB");
  });

  it.each(["\\u0041", "\\U00000041", "\\cA", "\\C-a", "\\M-a", "\\q", "\\x", "\\0", "\\x00", "\\xff", "\\377", "trailing\\"])("%s, which the shells read differently or which is not plain text, is null", (body) => {
    expect(decodeAnsiC(body)).toBeNull();
  });

  it("a decoded word is literal; an undecodable one is built at run time", () => {
    expect(word("echo $'\\x41'", 1)).toMatchObject({ value: "A", dynamic: false });
    expect(word("echo $'\\u0041'", 1)).toMatchObject({ dynamic: true });
  });
});

describe("home, patterns and expansions", () => {
  it.each(["$HOME/x", "${HOME}/x", "\"$HOME/x\"", "\"$HOME\"/x", "~/x"])("%s is a path inside the home folder", (text) => {
    expect(word(`cp a ${text}`, 2)).toMatchObject({ value: "~/x", home: true, dynamic: true });
  });

  it.each(["${HOME}x", "$HOME-x", "a$HOME/x", "$HOMEX/x"])("%s is not the home folder", (text) => {
    const result = word(`cp a ${text}`, 2);
    expect(result.dynamic).toBe(true);
    expect(result.home).not.toBe(true);
  });

  it.each(["*.txt", "a[0-9]", "[ab]", "{a,b}", "x/{1..3}", "pro?"])("%s is a pattern", (text) => {
    expect(word(`ls ${text}`, 1)).toMatchObject({ value: text, pattern: true, dynamic: true });
  });

  it.each(["'*'", "\\*", "\"{a,b}\"", "[[", "[", "a[", "x]"])("%s is literal text", (text) => {
    expect(word(`ls ${text}`, 1)).toMatchObject({ dynamic: false });
  });

  it("a pattern built from an expansion is not a pattern but run-time text", () => {
    expect(word("ls $X*", 1)).toMatchObject({ dynamic: true });
    expect(word("ls $X*", 1).pattern).not.toBe(true);
  });
});

describe("here-documents and here-strings", () => {
  it("keeps a literal body and drops one the shell builds", () => {
    expect(parseShell("cat <<< 'a'").commands[0].redirects[0]).toMatchObject({ op: "<<<", body: "a" });
    expect(parseShell("cat <<< \"$X\"").commands[0].redirects[0]).toMatchObject({ op: "<<<", body: null });
    expect(parseShell("cat <<< $(curl https://example.invalid)").commands[0].redirects[0]).toMatchObject({ body: null });
    expect(parseShell("cat <<EOF\n$X\nEOF").commands[0].redirects[0]).toMatchObject({ op: "<<", body: null });
    expect(parseShell("cat <<'EOF'\n$X\nEOF").commands[0].redirects[0]).toMatchObject({ op: "<<", body: "$X" });
  });
});

describe("zsh", () => {
  it.each([">!", ">>!", "&>!", ">&!", "&>|", ">|", ">>|"])("reads %s as one redirection with its target", (op) => {
    expect(parseShell(`echo x ${op} ~/.zshrc`).commands[0].redirects[0]).toMatchObject({ op, target: { value: "~/.zshrc" } });
  });

  it("marks every word-initial # so the command is read both ways", () => {
    expect(parseShell("ls # ; rm x").features.has("comment")).toBe(true);
    expect(parseShell("git config core.pager #").features.has("comment")).toBe(true);
    expect(parseShell("echo a#b").features.has("comment")).toBe(false);
    expect(parseShell("echo '#'").features.has("comment")).toBe(false);
  });

  it("without interactive_comments, # is a word and the rest of the line runs", () => {
    const zsh = parseShell("ls # ; rm x", { hashComments: false });
    expect(zsh.commands.map((command) => command.words.map((item) => item.value))).toEqual([["ls", "#"], ["rm", "x"]]);
    expect(parseShell("ls # ; rm x").commands.map((command) => command.words.map((item) => item.value))).toEqual([["ls"]]);
  });

  it.each([
    "if [[ -d . ]] { rm x }",
    "if [[ -d . ]] rm x",
    "while true { rm x }",
    "until false { rm x }",
    "for f (x) rm x",
    "for f (x) { rm x }",
    "for f in x; rm x",
    "for f in x; { rm x }",
  ])("%s, a short form zsh runs, is a problem", (text) => {
    expect(parseShell(text).problem).not.toBeNull();
  });

  /* zsh 5.9 runs these loop bodies; bash refuses them (checked natively with
     echo only). The reason names what zsh does. */
  it.each([
    "for f (x) rm x",
    "for f (x) rm x\ndo ls\ndone",
    "for f in x y; echo $f",
    "for f in x\n{ echo $f }",
    "for f in x {\necho $f\n}",
  ])("%j: zsh runs a loop body without do", (text) => {
    expect(parseShell(text).problem).toBe("a for loop has a body without do, which zsh runs");
  });

  it.each(["for f in x { rm x }", "select f in x { rm x }"])("%s never reaches do, which both shells refuse", (text) => {
    expect(parseShell(text).problem).toBe("a for loop has no do");
  });

  it("a { in a loop's word list is a word, as both shells read it", () => {
    const parsed = parseShell("for f in x {; do echo $f; done");
    expect(parsed.problem).toBeNull();
    expect(parsed.loopWords.map((item) => item.value)).toEqual(["x", "{"]);
  });

  it.each(["if [[ -d . ]]; then ls; fi", "while true; do ls; done", "for f in a b; do ls; done", "{ ls; }", "[[ -d . ]] && ls"])("%s reads without a problem", (text) => {
    expect(parseShell(text).problem).toBeNull();
  });

  it("collects the words a loop goes through", () => {
    expect(parseShell("for f in *.txt ~/x; do echo $f; done").loopWords.map((item) => item.value)).toEqual(["*.txt", "~/x"]);
  });
});

describe("second review H4: dollar forms the shells read differently", () => {
  it.each(["$\"-delete\"", "$=X", "$~X", "$^X", "$+X", "$[1+2]", "\"$=X\"", "\"$[1]\""])("%s is built when the command runs", (text) => {
    expect(word(`find . ${text}`, 2)).toMatchObject({ dynamic: true });
    expect(word(`find . ${text}`, 2).pattern).toBeUndefined();
  });

  it.each([["a$", "a$"], ["$/x", "$/x"], ["$%", "$%"], ["\"$\"", "$"], ["\"a$\"", "a$"]])("%s stays the literal text %s", (text, value) => {
    expect(word(`echo ${text}`, 1)).toMatchObject({ value, dynamic: false });
  });
});
