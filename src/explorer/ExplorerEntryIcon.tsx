import type { CSSProperties } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  File01Icon, FileBracesIcon, FileCodeIcon, FileEmpty01Icon, FileImageIcon,
  FileSlidersIcon, Folder01Icon, FolderOpenIcon,
} from "@hugeicons/core-free-icons";
import { fileIconUrl, folderIconUrl } from "./iconResolver";
import "./ExplorerEntryIcon.css";

/** Quiet, shape-based file recognition for Graphite and light appearances. */
export function explorerEntryKind(name: string): "code" | "data" | "config" | "document" | "image" | "file" {
  const base = name.split(/[\\/]/).pop()!.toLowerCase();
  const extension = base.split(".").pop()!;
  if (/^(?:\.env(?:\.|$)|\.git(?:ignore|attributes|modules)$|\.editorconfig$)/.test(base)
    || /^(?:dockerfile|makefile|justfile)(?:\.|$)/.test(base)
    || /(?:^|\.)config\.[^.]+$/.test(base)
    || ["toml", "ini", "conf", "cfg", "properties"].includes(extension)) return "config";
  if (["json", "jsonc", "json5", "yaml", "yml", "xml", "lock"].includes(extension)) return "data";
  if (["js", "jsx", "ts", "tsx", "mjs", "cjs", "mts", "cts", "css", "scss", "sass", "less", "html", "htm", "vue", "svelte", "py", "rs", "go", "rb", "sh", "bash", "zsh", "fish", "ps1", "c", "h", "cpp", "hpp", "cs", "java", "kt", "swift", "php", "sql"].includes(extension)) return "code";
  if (["png", "jpg", "jpeg", "gif", "svg", "webp", "avif", "ico", "bmp", "tiff"].includes(extension)) return "image";
  if (["md", "mdx", "txt", "rst", "adoc", "pdf"].includes(extension)
    || /^(?:readme|license|licence|copying|notice|changelog)(?:\.|$)/.test(base)) return "document";
  return "file";
}

const fileIcons = {
  code: FileCodeIcon,
  data: FileBracesIcon,
  config: FileSlidersIcon,
  document: File01Icon,
  image: FileImageIcon,
  file: FileEmpty01Icon,
} as const;

export function ExplorerEntryIcon({ name, directory = false, expanded = false, size = 16, className = "" }: {
  name: string;
  directory?: boolean;
  expanded?: boolean;
  /** The icon box: 16 in rows, 14 beside tab labels (--glyph-icon-sm). */
  size?: 14 | 16;
  className?: string;
}) {
  const kind = directory ? (expanded ? "folder-open" : "folder") : explorerEntryKind(name);
  // Resolve a basename consistently for local, remote and Windows paths. The
  // CSS-only alternate keeps theme subscriptions out of every explorer row.
  const basename = name.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "";
  const coloredIcon = directory
    ? folderIconUrl(basename, expanded)
    : /\.[jt]sx$/i.test(basename) ? fileIconUrl("component.jsx") : fileIconUrl(basename);
  return <span
    aria-hidden="true"
    data-entry-icon={kind}
    className={`explorer-entry-icon shrink-0 ${className}`}
    style={{
      "--explorer-colored-icon": `url("${coloredIcon}")`,
      ...(size === 16 ? null : { "--explorer-entry-size": `${size}px` }),
    } as CSSProperties}
  >
    <HugeiconsIcon
      icon={directory ? (expanded ? FolderOpenIcon : Folder01Icon) : fileIcons[explorerEntryKind(name)]}
      size={size}
      strokeWidth={1.5}
      aria-hidden="true"
      focusable="false"
      className="explorer-entry-outline"
    />
    <span className="explorer-entry-color" />
  </span>;
}
