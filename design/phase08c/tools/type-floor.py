#!/usr/bin/env python3
"""Phase 08C type floor (docs/design-transformation/PHASE08C.md, rule 1).

Raises CSS font sizes below 11 px: under 9.5 px -> 11 px, 9.5-10.9 px -> 11.5 px.
Rules whose selector names a glyph-like element (dot, marker, badge, avatar,
pet, kbd-glyph) keep their size, because there size is the glyph's, not text.
Also rewrites Tailwind arbitrary sizes `text-[Npx]` in .tsx files the same way.

  python3 design/phase08c/tools/type-floor.py FILE...   (prints each change)
"""
import re, sys

KEEP = re.compile(r'(dot|marker|badge|avatar|pet\b|pet-|kbd-glyph)', re.I)

def floor(v: float):
    if v < 9.5: return "11px"
    if v < 11: return "11.5px"
    return None

def css(path: str, text: str) -> str:
    def block(m):
        sel, body = m.group(1), m.group(2)
        if KEEP.search(sel): return m.group(0)
        def rep(f):
            n = floor(float(f.group(1)))
            if not n: return f.group(0)
            print(f"{path}: {sel.strip().splitlines()[-1].strip()[:70]} {f.group(1)}px -> {n}")
            return "font-size: " + n
        return sel + "{" + re.sub(r'font-size: ?([0-9.]+)px', rep, body) + "}"
    return re.sub(r'([^{}]+)\{([^{}]*)\}', block, text)

def tsx(path: str, text: str) -> str:
    def rep(m):
        n = floor(float(m.group(1)))
        print(f"{path}: text-[{m.group(1)}px] -> text-[{n}]")
        return f"text-[{n}]"
    return re.sub(r'text-\[((?:[0-9]|10)(?:\.[0-9]+)?)px\]', rep, text)

for path in sys.argv[1:]:
    src = open(path).read()
    out = css(path, src) if path.endswith(".css") else tsx(path, src)
    if out != src: open(path, "w").write(out)
