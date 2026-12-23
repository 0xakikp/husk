/**
 * CORE responsive priority: below 1120px a split terminal keeps its width and
 * the sidebar yields (design/native/main.tsx, `left`). Yielding is derived —
 * the stored open state is untouched, so the sidebar returns when there is
 * room — and an explicit request to show it overrides the yield until the
 * yield condition ends.
 */
export const SPLIT_YIELD_QUERY = "(max-width: 1119px)";

export type SidebarState = { open: boolean; override: boolean };

/**
 * Settings also takes the sidebar's room while it is the active surface: the
 * rail stays, the stored open state is untouched, and leaving Settings brings
 * the same panel back (it stays mounted, so tree, selection and scroll keep).
 * A sidebar that was already closed stays closed. An explicit request (rail
 * or header toggle) still shows it inside Settings until Settings is left.
 */
export function sidebarYields(narrow: boolean, compact: boolean, splitVisible: boolean, settingsActive = false): boolean {
  if (compact) return false; // compact uses the overlay
  return settingsActive || (narrow && splitVisible);
}

export function sidebarVisible(state: SidebarState, yielding: boolean): boolean {
  return state.open && (!yielding || state.override);
}

/** Toggle what the user sees: hiding closes it; showing overrides a yield. */
export function toggleSidebarState(state: SidebarState, yielding: boolean): SidebarState {
  return sidebarVisible(state, yielding) ? { open: false, override: false } : { open: true, override: yielding };
}

/** Show it regardless (rail destinations, reveal actions). */
export function showSidebarState(yielding: boolean): SidebarState {
  return { open: true, override: yielding };
}
