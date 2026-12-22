import { defineConfig } from "vite";
import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { readFileSync } from "fs";

// @ts-expect-error process is a nodejs global
const host = process.env.TAURI_DEV_HOST;

// Read version from package.json for Sentry release tagging
const pkg = JSON.parse(readFileSync("./package.json", "utf-8"));

// https://vite.dev/config/
export default defineConfig(async () => ({
  plugins: [react(), tailwindcss()],

  /* Let Rollup follow React.lazy/dynamic-import boundaries. The former broad
     vendor buckets made optional Monaco, AI, 2FA, and settings code shared with
     the entry and therefore module-preloaded every one of them at startup. */

  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },

  resolve: {
    alias: [
      { find: "@", replacement: fileURLToPath(new URL("./src", import.meta.url)) },
      /* Glyph Dev builds only (scripts/glyph-dev.sh): clipboard access goes
         through a shim that can switch to the sandbox profile's local
         clipboard. Production builds resolve the real plugin. */
      // @ts-expect-error process is a nodejs global
      ...(process.env.VITE_GLYPH_DEV_PROFILE === "1"
        ? [{
            find: /^@tauri-apps\/plugin-clipboard-manager$/,
            replacement: fileURLToPath(new URL("./src/clipboard/sandboxClipboard.ts", import.meta.url)),
          }]
        : []),
    ],
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1430,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1431,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
