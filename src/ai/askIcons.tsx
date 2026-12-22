import { HugeiconsIcon } from "@hugeicons/react";
import {
  ArrowDataTransferHorizontalIcon,
  Attachment01Icon,
  BotIcon,
  BrainIcon,
  Bug01Icon,
  Building03Icon,
  CodeIcon,
  CommandLineIcon,
  ComputerTerminal02Icon,
  Delete02Icon,
  File01Icon,
  FolderLibraryIcon,
  GridViewIcon,
  HelpCircleIcon,
  Home01Icon,
  Image01Icon,
  NoteEditIcon,
  PencilEdit02Icon,
  ScrollIcon,
  Structure01Icon,
  TestTube01Icon,
  TextSelectionIcon,
} from "@hugeicons/core-free-icons";

/**
 * Ask Glyph icon system (Phase 07). Replaces emoji action controls with the
 * product's Hugeicons set, at one size and stroke. User-authored icons (a
 * custom agent or prompt template's chosen emoji) are user data and stay as
 * written; shipped defaults map to icons only while unchanged.
 */
type IconData = Parameters<typeof HugeiconsIcon>[0]["icon"];

const CONTEXT_ICONS: Record<string, IconData> = {
  workspace: Home01Icon,
  "remote-workspace": ArrowDataTransferHorizontalIcon,
  "project-lens": GridViewIcon,
  "editor-file": File01Icon,
  selection: TextSelectionIcon,
  "command-run": CommandLineIcon,
  terminal: ComputerTerminal02Icon,
  file: Attachment01Icon,
  image: Image01Icon,
  "project-memory": FolderLibraryIcon,
  instructions: NoteEditIcon,
  "personal-memory": BrainIcon,
};

const SLASH_ICONS: Record<string, IconData> = {
  "/clear": Delete02Icon,
  "/agent": BotIcon,
  "/attach": Attachment01Icon,
  "/output": CommandLineIcon,
  "/project": GridViewIcon,
};

/** Shipped agent and template defaults: id → [default emoji, icon]. */
const SHIPPED_AGENTS: Record<string, [string, IconData]> = {
  architect: ["🏗️", Building03Icon],
  code: ["💻", CodeIcon],
  ask: ["❓", HelpCircleIcon],
  debug: ["🐛", Bug01Icon],
  orchestrator: ["🎛️", Structure01Icon],
  default: ["✦", BotIcon],
};
const SHIPPED_TEMPLATES: Record<string, [string, IconData]> = {
  refactor: ["✨", PencilEdit02Icon],
  explain: ["❓", HelpCircleIcon],
  tests: ["🧪", TestTube01Icon],
  debug: ["🐛", Bug01Icon],
  script: ["📜", ScrollIcon],
};

/** Context chips carry a legacy symbol as data; the kind decides the icon,
 * with the symbol only distinguishing remote scope and images. */
export function contextIcon(kind: string, symbol = ""): IconData {
  if (kind === "workspace" && symbol === "⇄") return CONTEXT_ICONS["remote-workspace"];
  if (kind === "file" && symbol === "🖼️") return Image01Icon;
  return CONTEXT_ICONS[kind] ?? File01Icon;
}

export function slashIcon(id: string): IconData | null {
  return SLASH_ICONS[id] ?? null;
}

function shipped(table: Record<string, [string, IconData]>, id: string, icon: string | undefined): IconData | null {
  const entry = table[id];
  return entry && (!icon || icon === entry[0]) ? entry[1] : null;
}

export const agentIconData = (id: string, icon?: string) => shipped(SHIPPED_AGENTS, id, icon);
export const templateIconData = (id: string, icon?: string) => shipped(SHIPPED_TEMPLATES, id, icon);

/** Renders a mapped icon, or the user's own symbol when they chose one. */
export function AskIcon({ data, fallback, size = 14 }: { data: IconData | null; fallback?: string; size?: number }) {
  if (data) return <HugeiconsIcon icon={data} size={size} strokeWidth={1.65} aria-hidden="true" className="ask-icon" />;
  return fallback ? <span className="ask-icon ask-icon-text" aria-hidden="true">{fallback}</span> : null;
}
