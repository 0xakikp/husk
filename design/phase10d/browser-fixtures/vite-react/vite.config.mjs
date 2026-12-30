// A Vite + React development server for the developer browser's native
// checks (PHASE10D_BROWSER.md). It uses only the repository's shared
// node_modules; nothing is installed. From the repository root:
//
//   ../node_modules/.bin/vite --config design/phase10d/browser-fixtures/vite-react/vite.config.mjs
//
// It listens on 127.0.0.1:5199 only, and keeps Vite's dependency cache in the
// system's temporary folder, never in the repository.
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const cacheDir = join(tmpdir(), "glyph-preview-fixture-vite");
// The shared node_modules folder that holds React, wherever it is.
const modules = dirname(dirname(createRequire(import.meta.url).resolve("react/package.json")));

export default defineConfig({
  root,
  cacheDir,
  plugins: [react()],
  clearScreen: false,
  server: {
    host: "127.0.0.1",
    port: 5199,
    strictPort: true,
    open: false,
    fs: { allow: [root, cacheDir, modules] },
  },
});
