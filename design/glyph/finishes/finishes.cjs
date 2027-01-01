// Glyph icon finishes: Porcelain, refined Obsidian and Titanium, built from the
// approved Direction F master (same symbol paths, same plate geometry and
// transform, same ≤32px open-counter variant). Usage:
//   node finishes.cjs <tools node_modules> <design/glyph/master> <out dir>
const fs = require("node:fs");
const path = require("node:path");
const [tools, master, out] = process.argv.slice(2);
const { Resvg } = require(path.join(tools, "@resvg/resvg-js"));
const { PNG } = require(path.join(tools, "pngjs"));
fs.mkdirSync(out, { recursive: true });

const approved = fs.readFileSync(path.join(master, "obsidian.svg"), "utf8");
const symbol = [...approved.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
if (symbol.length !== 3) throw new Error("expected the three Direction F strokes");
// export.cjs's small-size rule: wider gaps between strokes through 32px.
const opened = (d) => d.replace("M7 68", "M7 64").replace("H59L39", "H55L35").replace("M93 31", "M93 35").replace("H31L51", "H35L55");

// Plate geometry is the master's: 834px plate at 95px, 190px corners, a 5px
// centred edge. The symbol keeps translate(272 272) scale(4.8).
const PLATE = 'x="95" y="95" width="834" height="834" rx="190"';
const shadow = (opacity) => `<filter id="lift" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="13"/></filter>`
  + `</defs><rect ${PLATE} fill="#000" opacity="${opacity}" transform="translate(0 11)" filter="url(#lift)"/><defs>`;

const finishes = {
  // The approved production face, unchanged: the baseline for comparison.
  "obsidian-approved": { source: approved },
  porcelain: {
    defs: `<linearGradient id="plate" x2="0" y2="1"><stop stop-color="#ffffff"/><stop offset="1" stop-color="#f4f4f2"/></linearGradient>
      <linearGradient id="edge" x2="0" y2="1"><stop stop-color="#000" stop-opacity=".09"/><stop offset="1" stop-color="#000" stop-opacity=".17"/></linearGradient>
      <radialGradient id="glow" cx=".5" cy=".06" r=".8"><stop stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <linearGradient id="ink" gradientUnits="userSpaceOnUse" x2="0" y2="100"><stop stop-color="#18191b"/><stop offset="1" stop-color="#060607"/></linearGradient>`,
    shadow: 0.2, overlay: "url(#glow)", ink: "url(#ink)", smallInk: "#0d0e10",
  },
  "obsidian-refined": {
    defs: `<linearGradient id="plate" x2="0" y2="1"><stop stop-color="#1e1f22"/><stop offset=".55" stop-color="#0d0e10"/><stop offset="1" stop-color="#050506"/></linearGradient>
      <linearGradient id="edge" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".2"/><stop offset=".45" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-color="#fff" stop-opacity=".1"/></linearGradient>
      <radialGradient id="glow" cx=".5" cy="0" r=".78"><stop stop-color="#fff" stop-opacity=".085"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <linearGradient id="ink" gradientUnits="userSpaceOnUse" x2="0" y2="100"><stop stop-color="#fbf9f3"/><stop offset="1" stop-color="#e2dfd6"/></linearGradient>`,
    shadow: 0.34, overlay: "url(#glow)", ink: "url(#ink)", smallInk: "#f5f3ec",
  },
  titanium: {
    defs: `<linearGradient id="plate" x2="0" y2="1"><stop stop-color="#dfe1e3"/><stop offset=".48" stop-color="#b8bbbf"/><stop offset="1" stop-color="#979b9f"/></linearGradient>
      <linearGradient id="edge" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".7"/><stop offset=".5" stop-color="#000" stop-opacity=".06"/><stop offset="1" stop-color="#000" stop-opacity=".26"/></linearGradient>
      <linearGradient id="glow" x2="1" y2="1"><stop offset=".12" stop-color="#fff" stop-opacity="0"/><stop offset=".36" stop-color="#fff" stop-opacity=".22"/><stop offset=".56" stop-color="#fff" stop-opacity="0"/></linearGradient>
      <linearGradient id="ink" gradientUnits="userSpaceOnUse" x2="0" y2="100"><stop stop-color="#222326"/><stop offset="1" stop-color="#0f1011"/></linearGradient>`,
    shadow: 0.26, overlay: "url(#glow)", ink: "url(#ink)", smallInk: "#141517",
  },
};

function svgFor(finish, small) {
  if (finish.source) {
    return small ? finish.source.replace(/<path d="([^"]+)"/g, (_, d) => `<path d="${opened(d)}"`) : finish.source;
  }
  const strokes = symbol.map((d) => `<path d="${small ? opened(d) : d}" fill-rule="evenodd"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024"><defs>${finish.defs}${shadow(finish.shadow)}</defs>`
    + `<rect ${PLATE} fill="url(#plate)"/>`
    + `<rect ${PLATE} fill="${finish.overlay}"/>`
    + `<rect ${PLATE} fill="none" stroke="url(#edge)" stroke-width="5"/>`
    + `<g transform="translate(272 272) scale(4.8)" fill="${small ? finish.smallInk : finish.ink}">${strokes}</g></svg>`;
}

const render = (svg, px) => new Resvg(svg, { font: { loadSystemFonts: false }, fitTo: { mode: "width", value: px } }).render().asPng();
const icon = (finish, px) => render(svgFor(finish, px <= 32), px);

// Dock sizes: 16, 32, 48, 64 and 128 pt at 2x (the Dock's range and its
// common settings), plus 16 and 32 px at 1x for a standard-density display.
const SIZES = [[16, 2], [32, 2], [48, 2], [64, 2], [128, 2], [16, 1], [32, 1]];
for (const [name, finish] of Object.entries(finishes)) {
  fs.writeFileSync(path.join(out, `${name}.svg`), svgFor(finish, false));
  fs.writeFileSync(path.join(out, `${name}-small.svg`), svgFor(finish, true));
  fs.writeFileSync(path.join(out, `${name}-1024.png`), icon(finish, 1024));
}

// One sheet per Dock appearance, drawn at 2x pixels: open it at Actual Size on
// a Retina display and every icon is at its real Dock size.
const LABELS = { "obsidian-approved": "Obsidian · approved", porcelain: "Porcelain", "obsidian-refined": "Obsidian · refined", titanium: "Titanium" };
function sheet(tone) {
  const dark = tone === "dark";
  const W = 2 * 860, rowH = 2 * 150, top = 2 * 56, left = 2 * 150;
  const names = Object.keys(finishes);
  const H = top + names.length * rowH + 2 * 24;
  const bg = dark ? "#1b1c1f" : "#dfe4ea";
  const dock = dark ? "#2f3034" : "#f4f5f7";
  const text = dark ? "#e8e8ea" : "#1c1d20";
  const muted = dark ? "#9a9ca2" : "#5d6168";
  let body = `<rect width="${W}" height="${H}" fill="${bg}"/>`
    + `<text x="${2 * 24}" y="${2 * 34}" font-family="SF Pro Text, Helvetica Neue, Helvetica, Arial" font-size="${2 * 15}" font-weight="600" fill="${text}">Glyph · Direction F finishes · ${dark ? "dark" : "light"} Dock</text>`;
  let x = left;
  const columns = SIZES.map(([pt, scale]) => { const slot = Math.max(pt * 2, 64) + 2 * 22; const c = { pt, scale, x, slot }; x += slot; return c; });
  for (const c of columns) {
    body += `<text x="${c.x + c.slot / 2}" y="${top - 2 * 8}" text-anchor="middle" font-family="SF Pro Text, Helvetica Neue, Helvetica, Arial" font-size="${2 * 11}" fill="${muted}">${c.scale === 2 ? `${c.pt} pt` : `${c.pt} px · 1x`}</text>`;
  }
  names.forEach((name, row) => {
    const y = top + row * rowH;
    body += `<rect x="${left - 2 * 8}" y="${y + 2 * 10}" width="${x - left + 2 * 16}" height="${rowH - 2 * 20}" rx="${2 * 18}" fill="${dock}" opacity="${dark ? 0.92 : 0.86}"/>`;
    body += `<text x="${2 * 24}" y="${y + rowH / 2 + 2 * 5}" font-family="SF Pro Text, Helvetica Neue, Helvetica, Arial" font-size="${2 * 12.5}" font-weight="${name === "obsidian-approved" ? 400 : 600}" fill="${text}">${LABELS[name]}</text>`;
    for (const c of columns) {
      // 2x pixels per point, except the 1x samples, which are drawn at 2x so the
      // sheet stays one density: each 1x pixel becomes a 2×2 block.
      const px = c.pt * c.scale;
      const drawn = c.pt * 2;
      const data = icon(finishes[name], px).toString("base64");
      const ix = Math.round(c.x + (c.slot - drawn) / 2), iy = Math.round(y + (rowH - drawn) / 2);
      body += `<image x="${ix}" y="${iy}" width="${drawn}" height="${drawn}" href="data:image/png;base64,${data}" image-rendering="${c.scale === 1 ? "optimizeSpeed" : "optimizeQuality"}"/>`;
    }
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;
  return new Resvg(svg, { font: { loadSystemFonts: true }, fitTo: { mode: "original" } }).render().asPng();
}
fs.writeFileSync(path.join(out, "dock-light@2x.png"), sheet("light"));
fs.writeFileSync(path.join(out, "dock-dark@2x.png"), sheet("dark"));

// Production compatibility: same canvas, transparent corner, same face width.
const face = (buffer) => { const p = PNG.sync.read(buffer); const row = Math.floor(p.height / 2);
  return { corner: p.data[3], face: Array.from({ length: p.width }, (_, x) => p.data[4 * (row * p.width + x) + 3]).filter((a) => a >= 128).length }; };
for (const px of [1024, 256, 128, 64, 32, 16]) {
  console.log(px, Object.entries(finishes).map(([name, finish]) => `${name}:${JSON.stringify(face(icon(finish, px)))}`).join(" "));
}
