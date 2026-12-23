// Which Monaco language a file opens in, and the few extra languages Glyph
// registers itself. Unknown files stay plain text.

import { monaco } from "./monacoEnv";
import { goModConfiguration, goModLanguage, jsonConfiguration, jsonLanguage, zigConfiguration, zigLanguage } from "./extraGrammars";

const BY_EXTENSION: Record<string, string> = {
  ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  json: "json", jsonc: "jsonc",
  css: "css", scss: "scss", less: "less",
  html: "html", htm: "html",
  md: "markdown", markdown: "markdown",
  py: "python", pyi: "python",
  rs: "rust",
  go: "go",
  java: "java",
  kt: "kotlin", kts: "kotlin",
  swift: "swift",
  php: "php", phtml: "php",
  rb: "ruby", rake: "ruby", gemspec: "ruby", ru: "ruby",
  lua: "lua",
  dart: "dart",
  cs: "csharp", csx: "csharp",
  c: "c", h: "c",
  cpp: "cpp", cc: "cpp", cxx: "cpp", "c++": "cpp", hpp: "cpp", hh: "cpp", hxx: "cpp",
  m: "objective-c", mm: "objective-c",
  sh: "shell", bash: "shell", zsh: "shell",
  yml: "yaml", yaml: "yaml",
  toml: "ini",
  sql: "sql",
  xml: "xml",
  tf: "hcl", tfvars: "hcl", hcl: "hcl",
  dockerfile: "dockerfile",
  vue: "vue",
  svelte: "svelte",
  zig: "zig", zon: "zig",
};

const BY_NAME: Record<string, string> = {
  dockerfile: "dockerfile", containerfile: "dockerfile",
  gemfile: "ruby", rakefile: "ruby",
  "go.mod": "gomod", "go.work": "gowork",
};

export function languageFor(path: string): string {
  const name = (path.split(/[\\/]/).pop() ?? path).toLowerCase();
  const byName = BY_NAME[name];
  if (byName) return byName;
  if (/^(dockerfile|containerfile)\./.test(name)) return "dockerfile";
  const extension = name.includes(".") ? name.split(".").pop() ?? "" : "";
  return BY_EXTENSION[extension] ?? "plaintext";
}

let registered = false;

/** Register Glyph's extra languages once, before the first model is made.
    Failure leaves those files as plain text rather than breaking the editor. */
export function ensureEditorLanguages(): void {
  if (registered) return;
  registered = true;
  try {
    const add = (id: string, aliases: string[], conf: monaco.languages.LanguageConfiguration, language: monaco.languages.IMonarchLanguage | Promise<monaco.languages.IMonarchLanguage>) => {
      monaco.languages.register({ id, aliases });
      monaco.languages.setLanguageConfiguration(id, conf);
      monaco.languages.setMonarchTokensProvider(id, language);
    };
    add("jsonc", ["JSON with Comments"], jsonConfiguration, jsonLanguage);
    add("zig", ["Zig"], zigConfiguration, zigLanguage);
    add("gomod", ["Go Module File"], goModConfiguration, goModLanguage);
    add("gowork", ["Go Work File"], goModConfiguration, goModLanguage);
    // Vue and Svelte read as HTML with embedded script and style. Their own
    // ids keep Monaco's HTML worker off them; a language server may serve them.
    const html = import("monaco-editor/esm/vs/basic-languages/html/html.js");
    for (const [id, alias] of [["vue", "Vue"], ["svelte", "Svelte"]] as const) {
      monaco.languages.register({ id, aliases: [alias] });
      monaco.languages.setMonarchTokensProvider(id, html.then((module) => ({ ...module.language, tokenPostfix: `.${id}` })));
      void html.then((module) => { monaco.languages.setLanguageConfiguration(id, module.conf); }).catch(() => {});
    }
  } catch {
    // Monaco unavailable (tests) or registration refused: plain text it is.
  }
}
