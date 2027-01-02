/** The navigation rail's footprint, shared by the rail (it folds destinations
 *  into More by its geometry), SidebarHost (the compact overlay starts where
 *  the rail ends) and their CSS, which SidebarRail.test.ts keeps in step.
 *
 *  The dock is 52px wide: a 38px circle with 6px of padding and a
 *  hairline on either side. */
export const RAIL_WIDTH = 52;
export const RAIL_GAP = 8;
/** Where the sidebar panel starts: the gap before the rail, then the rail. */
export const RAIL_EDGE = RAIL_GAP + RAIL_WIDTH;
/** The card with navigation labels shown (railLabels.ts): each destination's
 *  name beside its icon, which keeps its column. Never in the compact
 *  overlay, so the overlay's edge above stays the icon card's. */
export const RAIL_LABELS_WIDTH = 160;
