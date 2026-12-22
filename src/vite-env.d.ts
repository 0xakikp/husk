/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** "1" only in the isolated Glyph development profile (scripts/glyph-dev.sh). */
  readonly VITE_GLYPH_DEV_PROFILE?: string;
}
