/* Direction F, outlined vectors copied verbatim from design/glyph/master
   (dark.svg / symbol.svg). Never typeset a substitute logo: the paths are
   checked against the masters in GlyphLogo.test.ts. currentColor lets the
   chrome decide the ink. */

export const GLYPH_SYMBOL_PATHS = [
  "M7 68V43C7 20 20 7 44 7H59L39 27Q27 29 27 43V48Z",
  "M8 80L38 50Q42 46 42 40V36L72 6H94L67 33Q61 39 61 46V50L17 94H8Z",
  "M93 31V57C93 80 80 93 56 93H31L51 73H56C67 73 73 67 73 56V51Z",
] as const;

export const GLYPH_WORDMARK_PATHS = [
  "M33 19H42V57C42 70 34 78 20 78H6L12 70H20C29 70 33 66 33 57V53Q28 59 20 59C8 59 1 51 1 39C1 27 9 18 21 18Q29 18 33 24ZM33 38C33 31 29 26 22 26C15 26 11 31 11 39C11 47 15 51 22 51C29 51 33 46 33 38Z",
  "M51 6L60 1V45Q60 51 66 51H69V59H64Q51 59 51 46Z",
  "M69 19H79L90 49L101 19H111L94 63C90 74 86 78 75 78H70V70H75Q82 70 85 60Z",
  "M116 19H125V25Q130 18 139 18C151 18 158 27 158 39C158 52 150 60 138 60H132L137 52C144 52 148 47 148 39C148 31 144 26 137 26Q125 26 125 41V73L116 78Z",
  "M166 6L175 1V25Q180 18 189 18C200 18 206 25 206 36V59H197V37Q197 26 187 26Q175 26 175 40V59H166Z",
] as const;

/** Symbol plus lowercase wordmark, as in the master lockup (325 × 100). */
export function GlyphLockup({ height = 18, className }: { height?: number; className?: string }) {
  return (
    <svg className={className} height={height} width={(height * 325) / 100} viewBox="0 0 325 100"
      role="img" aria-label="glyph" fill="currentColor" fillRule="evenodd">
      {GLYPH_SYMBOL_PATHS.map((d) => <path key={d} d={d} />)}
      <g transform="translate(117 12)">
        {GLYPH_WORDMARK_PATHS.map((d) => <path key={d} d={d} />)}
      </g>
    </svg>
  );
}

/** The mark alone, for compact controls such as Ask Glyph. Decorative. */
export function GlyphMark({ size = 15, className }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true"
      fill="currentColor" fillRule="evenodd" focusable="false">
      {GLYPH_SYMBOL_PATHS.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
