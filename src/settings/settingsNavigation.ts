import type { SettingsAreaId } from "./settingsSearch";

export const SETTINGS_NAVIGATE_EVENT = "husk:settings-navigate";
export type SettingsNavigateDetail = { area: SettingsAreaId; target?: string };

/** Ask the open Settings page to move to another area (and optionally reveal
 *  a control). It goes through the page's own draft confirmation. */
export function openSettingsArea(area: SettingsAreaId, target?: string): void {
  pendingArea = null;
  window.dispatchEvent(new CustomEvent<SettingsNavigateDetail>(SETTINGS_NAVIGATE_EVENT, { detail: { area, target } }));
}

/* From outside Settings (for example the Context Bar): open the in-app
   Settings page at an area. The page is lazy, so a not-yet-mounted page takes
   the request on mount instead of missing the navigation event. */
let pendingArea: { area: SettingsAreaId; target?: string } | null = null;
export function openSettingsTo(area: SettingsAreaId, target?: string): void {
  window.dispatchEvent(new CustomEvent("husk:open-settings"));
  openSettingsArea(area, target);
  pendingArea = { area, target };
}
export function takePendingSettingsArea(): { area: SettingsAreaId; target?: string } | null {
  const pending = pendingArea;
  pendingArea = null;
  return pending;
}

export const SETTINGS_FOCUS_EVENT = "husk:settings-focus";

/** Ask the Settings page to take keyboard focus, for example when "Open
 *  settings" runs while its tab is already active. Dispatched after the
 *  current frame so it lands after a closing palette restores focus. */
export function focusSettings(): void {
  requestAnimationFrame(() => setTimeout(() => window.dispatchEvent(new Event(SETTINGS_FOCUS_EVENT)), 0));
}
