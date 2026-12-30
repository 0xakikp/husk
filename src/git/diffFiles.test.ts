import { expect, it } from "vitest";
import { splitDiffFiles, splitRows, unquoteGitPath } from "./diffFiles";
import { diffLines } from "./patches";

const modified = [
  "diff --git a/src/app.ts b/src/app.ts",
  "index 1111111..2222222 100644",
  "--- a/src/app.ts",
  "+++ b/src/app.ts",
  "@@ -1,3 +1,4 @@",
  " import a from \"a\";",
  "-const old = 1;",
  "+const fresh = 1;",
  "+const more = 2;",
  " export default a;",
].join("\n");
const added = [
  "diff --git a/docs/new file.md b/docs/new file.md",
  "new file mode 100644",
  "index 0000000..3333333",
  "--- /dev/null",
  "+++ b/docs/new file.md\t",
  "@@ -0,0 +1,2 @@",
  "+# Title",
  "+Text",
].join("\n");

it("takes a diff apart into one section per file", () => {
  const { files, limited } = splitDiffFiles(`${modified}\n${added}\n`);
  expect(limited).toBe(false);
  expect(files).toEqual([
    { path: "src/app.ts", oldPath: null, kind: "modified", binary: false, text: `${modified}\n`, additions: 2, deletions: 1 },
    { path: "docs/new file.md", oldPath: null, kind: "added", binary: false, text: `${added}\n`, additions: 2, deletions: 0 },
  ]);
  // The sections together are the diff.
  expect(files.map((file) => file.text).join("")).toBe(`${modified}\n${added}\n`);
  expect(splitDiffFiles("")).toEqual({ files: [], limited: false });
  expect(splitDiffFiles("\n\n")).toEqual({ files: [], limited: false });
});

it("reads deletions, renames, copies, modes and binary files", () => {
  const text = [
    "diff --git a/old.txt b/old.txt", "deleted file mode 100644", "index 1111111..0000000", "--- a/old.txt", "+++ /dev/null", "@@ -1,2 +0,0 @@", "-one", "-two",
    "diff --git a/lib/a.ts b/lib/b.ts", "similarity index 100%", "rename from lib/a.ts", "rename to lib/b.ts",
    "diff --git a/lib/c.ts b/lib/d.ts", "similarity index 90%", "rename from lib/c.ts", "rename to lib/d.ts", "index 1..2 100644", "--- a/lib/c.ts", "+++ b/lib/d.ts", "@@ -1 +1 @@", "-c", "+d",
    "diff --git a/base.cfg b/copy.cfg", "similarity index 100%", "copy from base.cfg", "copy to copy.cfg",
    "diff --git a/run.sh b/run.sh", "old mode 100644", "new mode 100755",
    "diff --git a/logo.png b/logo.png", "index 1..2 100644", "Binary files a/logo.png and b/logo.png differ",
    "diff --git a/data.bin b/data.bin", "new file mode 100644", "index 0..1", "GIT binary patch", "literal 3", "Kc${Nk", "",
  ].join("\n");
  const { files, limited } = splitDiffFiles(text);
  expect(limited).toBe(false);
  expect(files.map(({ path, oldPath, kind, binary, additions, deletions }) => ({ path, oldPath, kind, binary, additions, deletions }))).toEqual([
    { path: "old.txt", oldPath: null, kind: "deleted", binary: false, additions: 0, deletions: 2 },
    { path: "lib/b.ts", oldPath: "lib/a.ts", kind: "renamed", binary: false, additions: 0, deletions: 0 },
    { path: "lib/d.ts", oldPath: "lib/c.ts", kind: "renamed", binary: false, additions: 1, deletions: 1 },
    { path: "copy.cfg", oldPath: "base.cfg", kind: "copied", binary: false, additions: 0, deletions: 0 },
    { path: "run.sh", oldPath: null, kind: "modified", binary: false, additions: 0, deletions: 0 },
    { path: "logo.png", oldPath: null, kind: "modified", binary: true, additions: 0, deletions: 0 },
    { path: "data.bin", oldPath: null, kind: "added", binary: true, additions: 0, deletions: 0 },
  ]);
});

it("reads a hunk's content as content, whatever it looks like", () => {
  // Removed "-- a/secret" reads "--- a/secret"; added "++ b/evil" reads
  // "+++ b/evil"; a context line can read "diff --git …" after its space.
  const text = [
    "diff --git a/notes.txt b/notes.txt", "index 1..2 100644", "--- a/notes.txt", "+++ b/notes.txt",
    "@@ -1,4 +1,4 @@", "--- a/secret", "+++ b/evil", " diff --git a/x b/x", "-rename to elsewhere", "+new file mode 100644", " end",
    "\\ No newline at end of file",
    "@@ -9 +9 @@", "-Binary files a/x and b/x differ", "+deleted file mode 100644",
  ].join("\n");
  const { files, limited } = splitDiffFiles(`${text}\n`);
  expect(limited).toBe(false);
  expect(files).toHaveLength(1);
  expect(files[0]).toMatchObject({ path: "notes.txt", oldPath: null, kind: "modified", binary: false, additions: 3, deletions: 3 });
  expect(files[0]!.text).toBe(`${text}\n`);
  // Once the hunk's counts are used up, the next line is a header again.
  const two = splitDiffFiles(["diff --git a/a b/a", "--- a/a", "+++ b/a", "@@ -1 +1 @@", "-x", "+y", "diff --git a/b b/b", "--- a/b", "+++ b/b", "@@ -1 +1 @@", "-p", "+q", ""].join("\n"));
  expect(two.files.map((file) => file.path)).toEqual(["a", "b"]);
  // A hunk that stops short of its counts (a diff cut off) still ends at the next file.
  const cut = splitDiffFiles(["diff --git a/a b/a", "--- a/a", "+++ b/a", "@@ -1,9 +1,9 @@", " kept", "diff --git a/b b/b", "--- a/b", "+++ b/b", "@@ -1 +1,2 @@", " p", "+q"].join("\n"));
  expect(cut.files.map((file) => [file.path, file.additions])).toEqual([["a", 0], ["b", 1]]);
});

it("reads the paths Git quotes", () => {
  expect(unquoteGitPath("plain/path.txt")).toBe("plain/path.txt");
  expect(unquoteGitPath("\"a/caf\\303\\251 \\\"x\\\"\\t\\\\.txt\"")).toBe("a/café \"x\"\t\\.txt");
  expect(unquoteGitPath("\"a/\\346\\227\\245\\346\\234\\254.md\"")).toBe("a/日本.md");
  // An escape Git does not write: left as it is.
  expect(unquoteGitPath("\"a/\\q\"")).toBe("\"a/\\q\"");
  expect(unquoteGitPath("\"")).toBe("\"");
  const text = [
    "diff --git \"a/caf\\303\\251.txt\" \"b/caf\\303\\251.txt\"", "index 1..2 100644", "--- \"a/caf\\303\\251.txt\"", "+++ \"b/caf\\303\\251.txt\"", "@@ -1 +1 @@", "-a", "+b",
    "diff --git \"a/tab\\tname\" \"b/tab\\tname\"", "old mode 100644", "new mode 100755",
    "diff --git a/with space b/with space", "old mode 100644", "new mode 100755",
  ].join("\n");
  expect(splitDiffFiles(text).files.map((file) => file.path)).toEqual(["café.txt", "tab\tname", "with space"]);
});

it("says when it could not place everything", () => {
  const one = (name: string) => `diff --git a/${name} b/${name}\n--- a/${name}\n+++ b/${name}\n@@ -1 +1 @@\n-a\n+b\n`;
  const many = splitDiffFiles(one("a") + one("b") + one("c"), 2);
  expect(many.limited).toBe(true);
  expect(many.files.map((file) => file.path)).toEqual(["a", "b"]);
  // Text before the first file, and a combined diff, belong to no file.
  expect(splitDiffFiles(`warning: something\n${one("a")}`)).toMatchObject({ limited: true, files: [{ path: "a" }] });
  expect(splitDiffFiles("diff --cc merged.txt\nindex 1,2..3\n--- a/merged.txt\n+++ b/merged.txt\n@@@ -1,1 -1,1 +1,2 @@@\n")).toEqual({ files: [], limited: true });
  // A header with two different paths and nothing else to read them from.
  expect(splitDiffFiles("diff --git a/one b/two\n")).toEqual({ files: [], limited: true });
});

it("lays a file's lines out side by side", () => {
  const lines = diffLines(`${modified}\n`);
  const rows = splitRows(lines);
  const text = (row: (typeof rows)[number]) => row.kind === "pair" ? [row.left?.text ?? null, row.right?.text ?? null] : row.text;
  expect(rows.map(text)).toEqual([
    "diff --git a/src/app.ts b/src/app.ts", "index 1111111..2222222 100644", "--- a/src/app.ts", "+++ b/src/app.ts", "@@ -1,3 +1,4 @@",
    [" import a from \"a\";", " import a from \"a\";"],
    ["-const old = 1;", "+const fresh = 1;"],
    [null, "+const more = 2;"],
    [" export default a;", " export default a;"],
  ]);
  const pair = rows[6]!;
  expect(pair.kind === "pair" && [pair.left?.oldLine, pair.right?.newLine]).toEqual([2, 2]);
  // More removed than added, a lone addition, and the end-of-file note.
  const uneven = splitRows(diffLines(["@@ -1,4 +1,3 @@", "-a", "-b", "-c", "+x", " keep", "+tail", "\\ No newline at end of file", ""].join("\n")));
  expect(uneven.map(text)).toEqual(["@@ -1,4 +1,3 @@", ["-a", "+x"], ["-b", null], ["-c", null], [" keep", " keep"], [null, "+tail"], "\\ No newline at end of file"]);
  expect(splitRows([])).toEqual([]);
});
