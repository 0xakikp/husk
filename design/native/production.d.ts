declare module "virtual:production-terminal" {
  export function buildTermOptions(
    p: import("../../src/settings/preferences").Prefs,
  ): import("@xterm/xterm").ITerminalOptions;
}
