// Monaco's TypeScript, JSON, CSS and HTML support runs in web workers that
// register their own completion, hover, diagnostics and formatting. When a
// language server serves one of those files, both would answer: duplicate
// suggestions, two sets of squiggles. So a served model moves to an alias
// language that has the same tokenizer and editing rules but no worker. When
// the server goes away the model moves back and Monaco's own support returns.

import { monaco } from "../editor/monacoEnv";
import { jsonConfiguration, jsonLanguage } from "../editor/extraGrammars";

const WORKER_BACKED = ["typescript", "javascript", "json", "css", "scss", "less", "html"] as const;
type WorkerLanguage = typeof WORKER_BACKED[number];

export const ALIAS_PREFIX = "glyph-lsp-";

export function aliasFor(language: string): string | null {
  return (WORKER_BACKED as readonly string[]).includes(language) ? `${ALIAS_PREFIX}${language}` : null;
}

/** The worker-backed language an alias stands for. */
export function originalOf(language: string): string {
  return language.startsWith(ALIAS_PREFIX) ? language.slice(ALIAS_PREFIX.length) : language;
}

type Grammar = { conf: monaco.languages.LanguageConfiguration; language: monaco.languages.IMonarchLanguage };

function grammar(language: WorkerLanguage): Promise<Grammar> {
  switch (language) {
    case "typescript": return import("monaco-editor/esm/vs/basic-languages/typescript/typescript.js");
    case "javascript": return import("monaco-editor/esm/vs/basic-languages/javascript/javascript.js");
    case "css": return import("monaco-editor/esm/vs/basic-languages/css/css.js");
    case "scss": return import("monaco-editor/esm/vs/basic-languages/scss/scss.js");
    case "less": return import("monaco-editor/esm/vs/basic-languages/less/less.js");
    case "html": return import("monaco-editor/esm/vs/basic-languages/html/html.js");
    case "json": return Promise.resolve({ conf: jsonConfiguration, language: jsonLanguage });
  }
}

const loading = new Map<string, Promise<string | null>>();

/** Register the alias once; null when the language needs none or loading failed. */
export function ensureAlias(language: string): Promise<string | null> {
  const alias = aliasFor(language);
  if (!alias) return Promise.resolve(null);
  let promise = loading.get(alias);
  if (!promise) {
    promise = grammar(language as WorkerLanguage).then((module) => {
      monaco.languages.register({ id: alias, aliases: [`${language} (language server)`] });
      monaco.languages.setLanguageConfiguration(alias, module.conf);
      monaco.languages.setMonarchTokensProvider(alias, module.language);
      return alias;
    }).catch(() => {
      // A chunk that failed to load may load later: let the next bind retry.
      loading.delete(alias);
      return null;
    });
    loading.set(alias, promise);
  }
  return promise;
}
