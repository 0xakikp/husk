/**
 * Glyph development profile.
 *
 * Set only by `scripts/glyph-dev.sh build`, which compiles the frontend with
 * VITE_GLYPH_DEV_PROFILE=1 and launches the debug binary against an isolated
 * HOME. Production and ordinary `pnpm build` output never define it.
 *
 * While it is active the build must not contact production services on the
 * user's behalf: no self-update (which would replace the dev bundle with a
 * signed HUSK release) and no crash reports tagged as a production release.
 * Every other feature keeps its real implementation.
 */
export function isGlyphDevProfile(): boolean {
  return import.meta.env.VITE_GLYPH_DEV_PROFILE === "1";
}
