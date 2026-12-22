import type { SettingsAreaId } from "./settingsSearch";

export const SETTINGS_NAVIGATE_EVENT = "husk:settings-navigate";
export type SettingsNavigateDetail = { area: SettingsAreaId; target?: string };

/** Ask the open Settings page to move to another area (and optionally reveal
 *  a control). It goes through the page's own draft confirmation. */
export function openSettingsArea(area: SettingsAreaId, target?: string): void {
  window.dispatchEvent(new CustomEvent<SettingsNavigateDetail>(SETTINGS_NAVIGATE_EVENT, { detail: { area, target } }));
}

export const SETTINGS_FOCUS_EVENT = "husk:settings-focus";

/** Ask the Settings page to take keyboard focus, for example when "Open
 *  settings" runs while its tab is already active. Dispatched after the
 *  current frame so it lands after a closing palette restores focus. */
export function focusSettings(): void {
  requestAnimationFrame(() => setTimeout(() => window.dispatchEvent(new Event(SETTINGS_FOCUS_EVENT)), 0));
}
