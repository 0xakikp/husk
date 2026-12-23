// Small Monarch grammars for languages Monaco 0.55 does not tokenize itself
// (or only through a worker that language servers replace). Data only: the
// registration lives in languages.ts, so tests can import these freely.

import type { languages } from "monaco-editor";

/** JSON and JSON with comments, with Monaco's own JSON token names so
    existing themes colour keys and values as before. */
export const jsonConfiguration: languages.LanguageConfiguration = {
  wordPattern: /(-?\d*\.\d\w*)|([^[{\]}:",\s]+)/g,
  comments: { lineComment: "//", blockComment: ["/*", "*/"] },
  brackets: [["{", "}"], ["[", "]"]],
  autoClosingPairs: [
    { open: "{", close: "}", notIn: ["string"] },
    { open: "[", close: "]", notIn: ["string"] },
    { open: "\"", close: "\"", notIn: ["string"] },
  ],
  surroundingPairs: [{ open: "{", close: "}" }, { open: "[", close: "]" }, { open: "\"", close: "\"" }],
};

export const jsonLanguage: languages.IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".json",
  tokenizer: {
    root: [
      { include: "@whitespace" },
      [/[{}]/, "delimiter.bracket"],
      [/[[\]]/, "delimiter.array"],
      [/:/, "delimiter.colon"],
      [/,/, "delimiter.comma"],
      [/"(?:[^"\\]|\\.)*"(?=\s*:)/, "string.key"],
      [/"(?:[^"\\]|\\.)*"/, "string.value"],
      [/"(?:[^"\\]|\\.)*$/, "string.invalid"],
      [/-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/, "number"],
      [/\b(?:true|false|null)\b/, "keyword"],
      [/[^\s{}[\]:,"/]+/, "invalid"],
    ],
    whitespace: [
      [/[ \t\r\n]+/, ""],
      [/\/\*/, "comment.block", "@comment"],
      [/\/\/.*$/, "comment.line"],
    ],
    comment: [
      [/[^/*]+/, "comment.block"],
      [/\*\//, "comment.block", "@pop"],
      [/[/*]/, "comment.block"],
    ],
  },
};

export const zigConfiguration: languages.LanguageConfiguration = {
  comments: { lineComment: "//" },
  brackets: [["{", "}"], ["[", "]"], ["(", ")"]],
  autoClosingPairs: [
    { open: "{", close: "}" }, { open: "[", close: "]" }, { open: "(", close: ")" },
    { open: "\"", close: "\"", notIn: ["string"] }, { open: "'", close: "'", notIn: ["string", "comment"] },
  ],
  surroundingPairs: [{ open: "{", close: "}" }, { open: "[", close: "]" }, { open: "(", close: ")" }, { open: "\"", close: "\"" }],
};

export const zigLanguage: languages.IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".zig",
  keywords: [
    "addrspace", "align", "allowzero", "and", "anyframe", "anytype", "asm", "async", "await", "break", "callconv", "catch",
    "comptime", "const", "continue", "defer", "else", "enum", "errdefer", "error", "export", "extern", "fn", "for", "if",
    "inline", "linksection", "noalias", "noinline", "nosuspend", "opaque", "or", "orelse", "packed", "pub", "resume",
    "return", "struct", "suspend", "switch", "test", "threadlocal", "try", "union", "unreachable", "usingnamespace", "var",
    "volatile", "while",
  ],
  typeKeywords: [
    "bool", "void", "noreturn", "type", "anyerror", "anyopaque", "comptime_int", "comptime_float", "isize", "usize",
    "c_char", "c_short", "c_ushort", "c_int", "c_uint", "c_long", "c_ulong", "c_longlong", "c_ulonglong", "c_longdouble",
    "f16", "f32", "f64", "f80", "f128",
  ],
  constants: ["true", "false", "null", "undefined"],
  brackets: [
    { open: "{", close: "}", token: "delimiter.curly" },
    { open: "[", close: "]", token: "delimiter.square" },
    { open: "(", close: ")", token: "delimiter.parenthesis" },
  ],
  tokenizer: {
    root: [
      [/\/\/.*$/, "comment"],
      [/\\\\.*$/, "string"],
      [/@[A-Za-z_]\w*/, "predefined"],
      [/\b[iu]\d+\b/, "type"],
      [/[A-Za-z_]\w*/, { cases: { "@keywords": "keyword", "@typeKeywords": "type", "@constants": "constant", "@default": "identifier" } }],
      [/"/, "string", "@string"],
      [/'(?:[^'\\]|\\.)*'/, "string"],
      [/0x[0-9a-fA-F_]+|0o[0-7_]+|0b[01_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eEpP][+-]?\d+)?/, "number"],
      [/[{}()[\]]/, "@brackets"],
      [/[;,.]/, "delimiter"],
      [/[=<>!~?:&|+\-*/^%]+/, "operator"],
      [/\s+/, ""],
    ],
    string: [
      [/[^\\"]+/, "string"],
      [/\\./, "string.escape"],
      [/"/, "string", "@pop"],
    ],
  },
};

/** go.mod and go.work: directives, module paths, versions, comments. */
export const goModConfiguration: languages.LanguageConfiguration = {
  comments: { lineComment: "//" },
  brackets: [["(", ")"]],
  autoClosingPairs: [{ open: "(", close: ")" }, { open: "\"", close: "\"" }],
};

export const goModLanguage: languages.IMonarchLanguage = {
  defaultToken: "",
  tokenPostfix: ".gomod",
  keywords: ["module", "go", "toolchain", "godebug", "require", "replace", "exclude", "retract", "use", "tool", "ignore"],
  tokenizer: {
    root: [
      [/\/\/.*$/, "comment"],
      [/\bv\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+incompatible)?\b/, "number"],
      [/\b\d+\.\d+(?:\.\d+)?\b/, "number"],
      [/=>/, "operator"],
      [/[A-Za-z_][\w]*/, { cases: { "@keywords": "keyword", "@default": "identifier" } }],
      [/"(?:[^"\\]|\\.)*"/, "string"],
      [/`[^`]*`/, "string"],
      [/[()]/, "delimiter.parenthesis"],
      [/\s+/, ""],
    ],
  },
};
