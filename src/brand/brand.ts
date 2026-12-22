/**
 * Glyph product copy for user-facing chrome (Phase 06).
 *
 * Display strings only. Internal identifiers — bundle id, storage keys,
 * window labels such as `ask-husk`, CSS classes, config paths and
 * credential services — keep their HUSK names; see
 * docs/design-transformation/GLYPH_REPOSITORY_MIGRATION.md.
 */
export const BRAND = {
  name: "Glyph",
  /** The assistant surface. Always "Ask Glyph", never "Glyph AI". */
  ask: "Ask Glyph",
} as const;
