// Fixtures for the real-server integration run (PHASE10A §17). Each one is a
// tiny two-file project with the same shape in its language: a `Counter`
// type, a constructor function, an `increment(counter, by)` function, and a
// main file that calls `increment` with the wrong argument. Positions are
// found by searching the text, so the fixtures can be edited freely.
// `${ROOT}` in a fixture becomes the fixture's canonical folder, and `${HOME}`
// and `${TMP}` the run's own home and temporary folders.
//
// Test support only; never imported by the app.

export interface Scenario {
  /** Unique id in the report (an adapter can have variants). */
  id: string;
  /** Registry adapter id. */
  adapter: string;
  /** The launch candidate (manifest command name) this run exercises. */
  candidate: string;
  title: string;
  files: Record<string, string>;
  main: string;
  util: string;
  /** A badly formatted file; omitted when the server has no formatter. */
  messy?: string;
  /** The symbol to hover, define, reference and rename (its use in main). */
  symbol: { needle: string; definition: string; newName: string };
  /** Erroneous text in main, what fixes it, and what the message says. */
  error: { needle: string; fix: string; message: RegExp };
  completion: { after: string; label: string };
  signature: { after: string; label: RegExp };
  hover: RegExp;
  /** Symbols the util file declares. */
  symbols: string[];
  /** Send didSave after opening and after the fix (servers that check on save). */
  save?: boolean;
  /** How long to wait for the first diagnostics. */
  waitMs?: number;
}

const TS_UTIL = `export interface Counter {
  count: number;
  label: string;
}

export function makeCounter(label: string): Counter {
  return { count: 0, label };
}

export function increment(counter: Counter, by: number): Counter {
  return { ...counter, count: counter.count + by };
}
`;

const TS_MAIN = `import { increment, makeCounter } from "./util";

const counter = makeCounter("clicks");
const next = increment(counter, "one");
console.log(next.label, counter.count);
`;

const TS_FILES = {
  "tsconfig.json": `{ "compilerOptions": { "strict": true, "target": "ES2022", "module": "ESNext", "moduleResolution": "Bundler", "noEmit": true }, "include": ["src"] }\n`,
  "src/util.ts": TS_UTIL,
  "src/main.ts": TS_MAIN,
  "src/messy.ts": `export   const  settings={a:1,b:[1,2,3]}\n`,
};

const KOTLIN_POM = `<?xml version="1.0" encoding="UTF-8"?>
<project xmlns="http://maven.apache.org/POM/4.0.0">
  <modelVersion>4.0.0</modelVersion>
  <groupId>fixture</groupId>
  <artifactId>fixture</artifactId>
  <version>1.0</version>
  <properties>
    <kotlin.version>2.5.0</kotlin.version>
    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>
  </properties>
  <dependencies>
    <dependency>
      <groupId>org.jetbrains.kotlin</groupId>
      <artifactId>kotlin-stdlib</artifactId>
      <version>\${kotlin.version}</version>
    </dependency>
  </dependencies>
  <build>
    <sourceDirectory>src/main/kotlin</sourceDirectory>
    <plugins>
      <plugin>
        <groupId>org.jetbrains.kotlin</groupId>
        <artifactId>kotlin-maven-plugin</artifactId>
        <version>\${kotlin.version}</version>
        <executions>
          <execution><id>compile</id><goals><goal>compile</goal></goals></execution>
        </executions>
      </plugin>
    </plugins>
  </build>
</project>
`;

const kotlin = (id: string, title: string, extra: Record<string, string>): Scenario => ({
  id, adapter: "kotlin", candidate: "kotlin-lsp", title,
  files: {
    ...extra,
    "src/main/kotlin/fixture/Counter.kt": `package fixture

data class Counter(val count: Int, val label: String)

fun makeCounter(label: String): Counter = Counter(0, label)

fun increment(counter: Counter, by: Int): Counter = counter.copy(count = counter.count + by)
`,
    "src/main/kotlin/fixture/Main.kt": `package fixture

fun main() {
    val counter = makeCounter("clicks")
    val next = increment(counter, "one")
    println(next.label + counter.count)
}
`,
    "src/main/kotlin/fixture/Messy.kt": "package fixture\nfun   helper( ):Int{return 1}\n",
  },
  main: "src/main/kotlin/fixture/Main.kt", util: "src/main/kotlin/fixture/Counter.kt", messy: "src/main/kotlin/fixture/Messy.kt",
  symbol: { needle: `makeCounter("clicks")`, definition: "fun makeCounter", newName: "createCounter" },
  error: { needle: `"one"`, fix: "1", message: /mismatch|String|Int/ },
  completion: { after: "println(next.", label: "label" },
  signature: { after: "increment(", label: /counter: Counter, by: Int/ },
  hover: /makeCounter/,
  symbols: ["Counter", "makeCounter", "increment"],
  waitMs: 240_000,
});

const typescript = (id: string, candidate: string, title: string): Scenario => ({
  id, adapter: "typescript", candidate, title,
  files: TS_FILES, main: "src/main.ts", util: "src/util.ts", messy: "src/messy.ts",
  symbol: { needle: `makeCounter("clicks")`, definition: "export function makeCounter", newName: "createCounter" },
  error: { needle: `"one"`, fix: "1", message: /not assignable to parameter of type 'number'/ },
  completion: { after: "console.log(next.", label: "label" },
  signature: { after: "increment(", label: /increment\(counter: Counter, by: number\): Counter/ },
  hover: /makeCounter\(label: string\): Counter/,
  symbols: ["Counter", "makeCounter", "increment"],
});

export const SCENARIOS: Scenario[] = [
  typescript("typescript", "typescript-language-server", "TypeScript (typescript-language-server + TypeScript 6 tsserver)"),
  typescript("typescript-native", "tsc", "TypeScript 7 native language server (tsc --lsp)"),
  {
    id: "python", adapter: "python", candidate: "pyright-langserver", title: "Python (Pyright)",
    files: {
      "pyrightconfig.json": `{ "typeCheckingMode": "basic" }\n`,
      "util.py": `from dataclasses import dataclass


@dataclass
class Counter:
    count: int
    label: str


def make_counter(label: str) -> Counter:
    return Counter(count=0, label=label)


def increment(counter: Counter, by: int) -> Counter:
    return Counter(count=counter.count + by, label=counter.label)
`,
      "main.py": `from util import increment, make_counter

counter = make_counter("clicks")
nxt = increment(counter, "one")
print(nxt.label, counter.count)
`,
    },
    main: "main.py", util: "util.py",
    symbol: { needle: `make_counter("clicks")`, definition: "def make_counter", newName: "create_counter" },
    error: { needle: `"one"`, fix: "1", message: /cannot be assigned to parameter "by"/ },
    completion: { after: "print(nxt.", label: "label" },
    signature: { after: "increment(", label: /\(counter: Counter, by: int\) -> Counter/ },
    hover: /make_counter\(label: str\) -> Counter/,
    symbols: ["Counter", "make_counter", "increment"],
  },
  {
    id: "go", adapter: "gopls", candidate: "gopls", title: "Go (gopls)",
    files: {
      "go.mod": "module example.com/fixture\n\ngo 1.26\n",
      "counter/counter.go": `package counter

// Counter counts things.
type Counter struct {
	Count int
	Label string
}

// MakeCounter returns an empty counter.
func MakeCounter(label string) Counter {
	return Counter{Count: 0, Label: label}
}

// Increment adds by to the counter.
func Increment(c Counter, by int) Counter {
	c.Count += by
	return c
}
`,
      "main.go": `package main

import (
	"fmt"

	"example.com/fixture/counter"
)

func main() {
	c := counter.MakeCounter("clicks")
	next := counter.Increment(c, "one")
	fmt.Println(next.Label, c.Count)
}
`,
      "messy/messy.go": "package messy\nfunc  Helper( )int{return 1}\n",
    },
    main: "main.go", util: "counter/counter.go", messy: "messy/messy.go",
    symbol: { needle: `MakeCounter("clicks")`, definition: "func MakeCounter", newName: "NewCounter" },
    error: { needle: `"one"`, fix: "1", message: /cannot use "one"/ },
    completion: { after: "fmt.Println(next.", label: "Label" },
    // gopls qualifies names with their package.
    signature: { after: "counter.Increment(", label: /Increment\(c (counter\.)?Counter, by int\) (counter\.)?Counter/ },
    hover: /func (counter\.)?MakeCounter\(label string\) (counter\.)?Counter/,
    symbols: ["Counter", "MakeCounter", "Increment"],
  },
  {
    id: "rust", adapter: "rust-analyzer", candidate: "rust-analyzer", title: "Rust (rust-analyzer)",
    files: {
      "Cargo.toml": `[package]\nname = "fixture"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\n`,
      "src/lib.rs": `pub mod counter;
pub mod messy;

pub fn run() -> usize {
    let c = counter::make_counter("clicks");
    let next = counter::increment(c, "one");
    next.label.len() + next.count
}
`,
      "src/counter.rs": `#[derive(Debug, Clone)]
pub struct Counter {
    pub count: usize,
    pub label: String,
}

pub fn make_counter(label: &str) -> Counter {
    Counter { count: 0, label: label.to_string() }
}

pub fn increment(counter: Counter, by: usize) -> Counter {
    Counter { count: counter.count + by, ..counter }
}
`,
      "src/messy.rs": "pub fn  helper( )->usize{1}\n",
    },
    main: "src/lib.rs", util: "src/counter.rs", messy: "src/messy.rs",
    symbol: { needle: `make_counter("clicks")`, definition: "pub fn make_counter", newName: "new_counter" },
    // A type mismatch: rust-analyzer's own check is experimental, so the
    // error comes from cargo check after save (flycheck).
    error: { needle: `"one"`, fix: "1", message: /mismatched types|expected `usize`/ },
    completion: { after: "next.label.len() + next.", label: "count" },
    signature: { after: "counter::increment(", label: /fn increment\(counter: Counter, by: usize\) -> Counter/ },
    hover: /pub fn make_counter\(label: &str\) -> Counter/,
    symbols: ["Counter", "make_counter", "increment"],
    save: true,
    waitMs: 180_000,
  },
  kotlin("kotlin", "Kotlin (JetBrains Kotlin LSP), no build file", {}),
  // The same sources as a Maven project: the server imports it (resolving
  // kotlin-stdlib from Maven Central into the run's own HOME) before it
  // offers semantic features.
  kotlin("kotlin-maven", "Kotlin (JetBrains Kotlin LSP), Maven project", {
    "pom.xml": KOTLIN_POM,
    // The server starts Maven without its own JVM options, and Java takes
    // user.home from the account: this keeps ~/.m2 and Maven's temporary
    // files in the run's folders instead of the real profile.
    ".mvn/jvm.config": "-Duser.home=${HOME} -Djava.io.tmpdir=${TMP}\n",
  }),
  {
    id: "c", adapter: "clangd", candidate: "clangd", title: "C (clangd)",
    files: {
      // A compilation database (paths filled in per run) gives clangd its
      // project index, which cross-file references and rename use.
      "compile_commands.json": `[
  { "directory": "\${ROOT}", "file": "\${ROOT}/main.c", "arguments": ["cc", "-std=c11", "-Wall", "-c", "main.c"] },
  { "directory": "\${ROOT}", "file": "\${ROOT}/counter.c", "arguments": ["cc", "-std=c11", "-Wall", "-c", "counter.c"] },
  { "directory": "\${ROOT}", "file": "\${ROOT}/messy.c", "arguments": ["cc", "-std=c11", "-Wall", "-c", "messy.c"] }
]
`,
      "counter.h": `#ifndef COUNTER_H
#define COUNTER_H

typedef struct Counter {
  int count;
  const char *label;
} Counter;

Counter make_counter(const char *label);
Counter increment(Counter counter, int by);

#endif
`,
      "counter.c": `#include "counter.h"

Counter make_counter(const char *label) {
  Counter c = {0, label};
  return c;
}

Counter increment(Counter counter, int by) {
  counter.count += by;
  return counter;
}
`,
      "main.c": `#include <stdio.h>
#include "counter.h"

int main(void) {
  Counter counter = make_counter("clicks");
  Counter next = increment(counter);
  printf("%s %d\\n", next.label, counter.count);
  return 0;
}
`,
      "messy.c": "int   helper( void ){return 1;}\n",
    },
    main: "main.c", util: "counter.h", messy: "messy.c",
    symbol: { needle: `make_counter("clicks")`, definition: "Counter make_counter", newName: "new_counter" },
    error: { needle: "increment(counter)", fix: "increment(counter, 1)", message: /too few arguments/i },
    completion: { after: "next.", label: "label" },
    signature: { after: "increment(", label: /increment\(Counter counter, int by\)/ },
    hover: /make_counter/,
    symbols: ["Counter", "make_counter", "increment"],
  },
];
