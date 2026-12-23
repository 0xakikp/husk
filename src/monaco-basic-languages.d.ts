// Monaco ships its Monarch grammars as plain ES modules without declarations.
declare module "monaco-editor/esm/vs/basic-languages/*.js" {
  import type { languages } from "monaco-editor";
  export const conf: languages.LanguageConfiguration;
  export const language: languages.IMonarchLanguage;
}
