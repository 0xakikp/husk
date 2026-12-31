export type ActiveTab =
  | { kind: "term"; id: number }
  | { kind: "file"; path: string }
  | { kind: "settings" }
  | { kind: "git-graph" }
  | { kind: "issues" }
  | { kind: "ai" }
  /** A preview tab (src/browser/previewStore.ts), shown with ActiveKind "web". */
  | { kind: "preview"; id: string };

export type ActiveKind = "term" | "file" | "settings" | "git-graph" | "issues" | "pull-requests" | "sftp" | "ai" | "web" | "home";
