/**
 * CORE responsive priority: below 1120px a split terminal keeps its width and
 * the sidebar yields (design/native/main.tsx, `left`). Yielding is derived —
 * the stored open state is untouched, so the sidebar returns when there is
 * room — and an explicit request to show it overrides the yield until the
 * yield condition ends.
 */
export const SPLIT_YIELD_QUERY = "(max-width: 1119px)";

export type SidebarState = { open: boolean; override: boolean };

export function sidebarYields(narrow: boolean, compact: boolean, splitVisible: boolean): boolean {
  return narrow && !compact && splitVisible;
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
