#!/usr/bin/env node
// Generates THIRD_PARTY_NOTICES.md from what is actually installed: the
// production npm dependency tree (hoisted node_modules) and the Rust crates in
// src-tauri/Cargo.lock, read from the local cargo registry cache. Offline;
// nothing is downloaded. Crates that are not in the cache (usually other
// platforms' dependencies) are listed as unverified rather than guessed.
//
//   node scripts/third-party-notices.mjs [--check]
//
// --check exits non-zero when the committed file is out of date or a
// dependency carries a licence outside the reviewed allow-list.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const out = path.join(root, "THIRD_PARTY_NOTICES.md");
const check = process.argv.includes("--check");

// Reviewed in Phase 09. MPL-2.0 is file-level copyleft: unmodified upstream
// crates may ship in a binary with this notice and a pointer to their source.
const REVIEWED = /^(MIT|MIT-0|Apache-2\.0|Apache-2\.0 WITH LLVM-exception|BSD-[123]-Clause|ISC|Zlib|Unlicense|0BSD|CC0-1\.0|BSL-1\.0|Unicode-3\.0|CDLA-Permissive-2\.0|MPL-2\.0|OFL-1\.1|LGPL-2\.1-or-later)$/;
const acceptable = (expr) => {
  // An OR expression is acceptable if any alternative is; AND needs all.
  const alternatives = expr.replace(/[()]/g, "").split(/\s+OR\s+|\//);
  return alternatives.some((alt) => alt.split(/\s+AND\s+/).every((term) => REVIEWED.test(term.trim())));
};

function nodeModulesDir() {
  // A worktree may hold a near-empty node_modules (tool caches) while the
  // install is hoisted to the parent checkout: use the one with React in it.
  for (const dir of [path.join(root, "node_modules"), path.join(root, "..", "node_modules")]) {
    if (fs.existsSync(path.join(dir, "react", "package.json"))) return dir;
  }
  throw new Error("node_modules not found");
}

function npmPackages() {
  const nm = nodeModulesDir();
  const rootPkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  // Resolve like Node: the requiring package's own node_modules first, then up.
  const resolve = (name, fromDir) => {
    for (let dir = fromDir; dir.startsWith(path.dirname(nm)); dir = path.dirname(dir)) {
      const candidate = path.join(dir, "node_modules", name, "package.json");
      if (fs.existsSync(candidate)) return candidate;
      if (dir === path.dirname(dir)) break;
    }
    const hoisted = path.join(nm, name, "package.json");
    return fs.existsSync(hoisted) ? hoisted : null;
  };
  const seen = new Map();
  const queue = Object.keys(rootPkg.dependencies ?? {}).map((name) => ({ name, from: path.dirname(nm) }));
  while (queue.length) {
    const { name, from } = queue.shift();
    const file = resolve(name, from);
    if (!file) { if (!seen.has(name)) seen.set(name, { name, version: "?", license: "NOT INSTALLED" }); continue; }
    const pkg = JSON.parse(fs.readFileSync(file, "utf8"));
    const key = `${name}@${pkg.version}`;
    if (seen.has(key)) continue;
    if (seen.get(name)?.license === "NOT INSTALLED") seen.delete(name);
    let license = typeof pkg.license === "string" ? pkg.license : pkg.license?.type ?? pkg.licenses?.map((l) => l.type).join(" OR ") ?? "UNKNOWN";
    if (/^SEE LICENSE IN/i.test(license)) license = `${license} (reviewed by hand)`;
    // Older packages spell the licence out; normalise to the SPDX identifier.
    license = license.replace(/^Apache License,? Version 2\.0$/i, "Apache-2.0").replace(/^The MIT License$/i, "MIT");
    seen.set(key, { name, version: pkg.version, license });
    // pnpm links packages into .pnpm/<pkg>/node_modules; dependencies resolve
    // from the real location, next to the package.
    const dir = path.dirname(fs.realpathSync(file));
    for (const dep of Object.keys(pkg.dependencies ?? {})) queue.push({ name: dep, from: dir });
    for (const dep of Object.keys(pkg.optionalDependencies ?? {})) if (resolve(dep, dir)) queue.push({ name: dep, from: dir });
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name) || String(a.version).localeCompare(String(b.version)));
}

function cratePackages() {
  const lock = fs.readFileSync(path.join(root, "src-tauri", "Cargo.lock"), "utf8").split("[[package]]").slice(1);
  const registry = path.join(os.homedir(), ".cargo", "registry", "src");
  const caches = fs.existsSync(registry) ? fs.readdirSync(registry).map((d) => path.join(registry, d)) : [];
  const crates = [];
  for (const block of lock) {
    if (!/^source = /m.test(block)) continue;
    const name = block.match(/^name = "([^"]+)"/m)?.[1];
    const version = block.match(/^version = "([^"]+)"/m)?.[1];
    const manifest = caches.map((c) => path.join(c, `${name}-${version}`, "Cargo.toml")).find((f) => fs.existsSync(f));
    if (!manifest) { crates.push({ name, version, license: null }); continue; }
    const text = fs.readFileSync(manifest, "utf8");
    const license = text.match(/^license\s*=\s*"([^"]+)"/m)?.[1]
      ?? (text.match(/^license-file\s*=\s*"([^"]+)"/m) ? `see ${text.match(/^license-file\s*=\s*"([^"]+)"/m)[1]}` : "UNKNOWN");
    crates.push({ name, version, license });
  }
  return crates.sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
}

const npm = npmPackages();
const crates = cratePackages();
const unverified = crates.filter((c) => c.license === null);
const verified = crates.filter((c) => c.license !== null);
const handReviewed = new Set(["hack-font"]); // MIT + Bitstream Vera licence; see below
const problems = [
  ...npm.filter((p) => !handReviewed.has(p.name) && !acceptable(p.license)).map((p) => `npm ${p.name}@${p.version}: ${p.license}`),
  ...verified.filter((c) => !acceptable(c.license)).map((c) => `crate ${c.name}@${c.version}: ${c.license}`),
];

const table = (rows) => ["| Package | Version | Licence |", "| --- | --- | --- |", ...rows.map((r) => `| ${r.name} | ${r.version} | ${r.license} |`)].join("\n");
const doc = `# Third-party notices

Glyph is released under the MIT License (see LICENSE). It includes the open-source components listed below under their own licences. Generated by \`node scripts/third-party-notices.mjs\` from the installed npm production dependencies and \`src-tauri/Cargo.lock\`; do not edit by hand.

## Notes on specific licences

- **MPL-2.0** (cssparser, selectors, dtoa-short, option-ext and related crates): used unmodified; their source is available from crates.io at the listed versions.
- **OFL-1.1** fonts (the \`@fontsource\` packages): the SIL Open Font License applies to the font files; the fonts are not sold on their own.
- **Hack** font: MIT for the Hack modifications, the Bitstream Vera License for the Bitstream Vera Sans Mono base, and public domain for DejaVu changes.
- **Unicode-3.0** and **CDLA-Permissive-2.0** data licences require this attribution.
- Where a crate offers a choice (for example \`MIT OR Apache-2.0 OR LGPL-2.1-or-later\`), Glyph uses it under MIT or Apache-2.0.

## npm packages (${npm.length})

${table(npm)}

## Rust crates (${verified.length})

${table(verified)}
${unverified.length ? `
## Rust crates not verified on this machine (${unverified.length})

These are in Cargo.lock but not in the local registry cache, usually because they are built only for another platform. Their licences must be checked on a machine that builds that platform before a release for it.

${unverified.map((c) => `- ${c.name} ${c.version}`).join("\n")}
` : ""}`;

if (check) {
  const current = fs.existsSync(out) ? fs.readFileSync(out, "utf8") : "";
  if (problems.length) { console.error(`Licences outside the reviewed list (${problems.length}):\n` + problems.slice(0, 20).join("\n")); process.exit(1); }
  if (current !== doc) { console.error("THIRD_PARTY_NOTICES.md is out of date; run node scripts/third-party-notices.mjs"); process.exit(1); }
  console.log(`Third-party notices current: ${npm.length} npm packages, ${verified.length} crates verified, ${unverified.length} not cached.`);
} else {
  fs.writeFileSync(out, doc);
  console.log(`Wrote THIRD_PARTY_NOTICES.md: ${npm.length} npm packages, ${verified.length} crates, ${unverified.length} not cached.`);
  if (problems.length) { console.error(`Licences outside the reviewed list (${problems.length}):\n` + problems.slice(0, 20).join("\n")); process.exitCode = 1; }
}
