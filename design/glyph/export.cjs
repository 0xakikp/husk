// macOS, @resvg/resvg-js 2.6.2, pngjs 7. Originals remain read-only.
const fs = require("node:fs"),
  assert = require("node:assert/strict");
const { Resvg } = require("@resvg/resvg-js"),
  { PNG } = require("pngjs");
process.chdir(__dirname);
const read = (f) => fs.readFileSync(f, "utf8"),
  write = (f, v) => fs.writeFileSync(f, v);
const source = "../review/branding-02/f/";
for (const sub of ["icons", "public/images", "master", "motion"])
  fs.mkdirSync(sub, { recursive: true });
for (const f of [
  "obsidian",
  "symbol",
  "wordmark",
  "toolbar",
  "trayTemplate",
  "lockup",
  "dark",
  "activity",
  "startup",
])
  fs.copyFileSync(source + f + ".svg", "master/" + f + ".svg");
for (const name of ["activity", "startup"])
  fs.copyFileSync(source + name + ".mp4", "motion/" + name + ".mp4");
// 1.0.0 ships the approved Porcelain finish (finishes/README.md): obsidian.svg's
// symbol, plate geometry and <=32 px open counters on a white plate. master/
// keeps obsidian.svg as the Round 02 original; porcelain.svg and small.svg are
// the production app icon masters.
const app = read("finishes/porcelain.svg"),
  small = read("finishes/porcelain-small.svg"),
  mark = read("master/symbol.svg");
write("master/porcelain.svg", app);
write("master/small.svg", small);
const render = (s, w) =>
  new Resvg(s, {
    font: { loadSystemFonts: false },
    fitTo: { mode: "width", value: w },
  })
    .render()
    .asPng();
const icon = (n) => render(n <= 32 ? small : app, n);
const inv = [];
for (const name of fs
  .readdirSync("../../src-tauri/icons")
  .filter((n) => n.endsWith(".png"))) {
  const ref = PNG.sync.read(fs.readFileSync("../../src-tauri/icons/" + name));
  const bytes = icon(ref.width),
    img = PNG.sync.read(bytes);
  assert.equal(img.width, ref.width);
  assert.equal(img.height, ref.height);
  const face = (p) =>
    Array.from(
      { length: p.width },
      (_, x) => p.data[4 * (Math.floor(p.height / 2) * p.width + x) + 3],
    ).filter((v) => v >= 128).length;
  assert.equal(img.data[3], 0);
  assert(Math.abs(face(ref) - face(img)) <= 2, name);
  write("icons/" + name, bytes);
  inv.push([name, img.width, face(ref), face(img)].join("\t"));
}
write(
  "sizes.tsv",
  ["PNG\tPixels\tProduction face\tExport face", ...inv].join("\n") + "\n",
);
const tile = app.replace(
  'viewBox="0 0 1024 1024"',
  'viewBox="92.5 92.5 839 839"',
);
write("public/logo.png", render(tile, 512));
write("public/favicon.png", icon(32));
const splash = read("master/startup.svg")
  .replace(
    /<svg[^>]*>/,
    '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="410" viewBox="0 0 512 410"><rect width="512" height="410" fill="#17181a"/><g transform="translate(0 77) scale(.8)">',
  )
  .replace("</svg>", "</g></svg>");
const screen = PNG.sync.read(render(splash, 512));
assert.equal(screen.height, 410);
write("public/images/splash.png", PNG.sync.write(screen, { colorType: 2 }));
for (const [n, c] of [
  ["ink", "#161819"],
  ["paper", "#f5f3ec"],
]) {
  write(
    "public/symbol-" + n + ".png",
    render(mark.replace("#161819", c), 1024),
  );
  write(
    "public/readme-" + n + ".png",
    render(read("master/" + (n === "ink" ? "lockup" : "dark") + ".svg"), 975),
  );
}
const logo = read("master/dark.svg").replace(/<svg[^>]*>|<\/svg>/g, "");
write(
  "public/repository.png",
  render(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="640"><rect width="1280" height="640" fill="#101113"/><g transform="translate(315 220) scale(2)">${logo}</g></svg>`,
    1280,
  ),
);
const sizes = [32, 16, 24, 48, 64, 256],
  frames = sizes.map(icon);
const header = Buffer.alloc(6 + 16 * frames.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(frames.length, 4);
let offset = header.length;
frames.forEach((bytes, i) => {
  const j = 6 + 16 * i;
  header[j] = header[j + 1] = sizes[i] % 256;
  header.writeUInt16LE(1, j + 4);
  header.writeUInt16LE(32, j + 6);
  header.writeUInt32LE(bytes.length, j + 8);
  header.writeUInt32LE(offset, j + 12);
  offset += bytes.length;
});
write("icons/icon.ico", Buffer.concat([header, ...frames]));
// Match the original ICNS legacy planar RGB (literal RLE packets) and alpha masks.
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.write(type);
  head.writeUInt32BE(data.length + 8, 4);
  return Buffer.concat([head, data]);
}
const slots = [];
for (const [n, id, mask] of [
  [16, "is32", "s8mk"],
  [32, "il32", "l8mk"],
]) {
  const { data } = PNG.sync.read(icon(n));
  const planes = [0, 1, 2, 3].map((c) =>
    Buffer.from(data.filter((_, i) => i % 4 === c)),
  );
  const packs = [];
  for (const plane of planes.slice(0, 3))
    for (let i = 0; i < plane.length; i += 128) {
      const packet = plane.subarray(i, i + 128);
      packs.push(Buffer.from([packet.length - 1]), packet);
    }
  slots.push(chunk(id, Buffer.concat(packs)), chunk(mask, planes[3]));
}
for (const [id, n] of Object.entries({
  ic07: 128,
  ic08: 256,
  ic09: 512,
  ic10: 1024,
  ic11: 32,
  ic12: 64,
  ic13: 256,
  ic14: 512,
}))
  slots.push(chunk(id, icon(n)));
write("icons/icon.icns", chunk("icns", Buffer.concat(slots)));
const types = (f) => {
  const b = fs.readFileSync(f),
    all = [];
  for (let j = 8; j < b.length; j += b.readUInt32BE(j + 4))
    all.push(b.toString("ascii", j, j + 4));
  return all.sort();
};
assert.deepEqual(
  types("icons/icon.icns"),
  types("../../src-tauri/icons/icon.icns"),
);
console.log(
  inv.length,
  "PNGs; six ICO frames; verified identical ICNS slot set",
);
