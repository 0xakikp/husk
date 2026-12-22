import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Compile only the renderer factory. Importing the full app registry would
// also activate production session management in this isolated study.
export default {
  resolve: { alias: { "/fonts": resolve("../../public/fonts") } },
  plugins: [
    {
      name: "production-terminal",
      resolveId(id) {
        if (id === "virtual:production-terminal")
          return resolve("production.generated.ts");
        if (id === "virtual:reference.css")
          return resolve("reference.generated.css");
      },
      load(id) {
        if (id === resolve("reference.generated.css")) {
          const path = resolve("../../src/App.css");
          this.addWatchFile(path);
          const css = readFileSync(path, "utf8");
          return [
            ".terminal-host-wrap",
            ".terminal-host",
            ".terminal-host .xterm",
            ".pane-framed > .terminal-host-wrap",
          ]
            .map((selector) => {
              const start = css.indexOf("\n" + selector + " {");
              if (start < 0)
                throw Error("Production terminal styles changed: " + selector);
              return (
                '[data-profile="reference"] ' +
                css.slice(start + 1, css.indexOf("}", start) + 1)
              );
            })
            .join("\n");
        }
        if (id !== resolve("production.generated.ts")) return;
        const path = resolve("../../src/terminal/registry.ts");
        this.addWatchFile(path);
        const factory = readFileSync(path, "utf8").match(
          /function buildTermOptions\(\) \{[\s\S]*?\n\}/,
        )?.[0];
        if (!factory?.includes("const p = getPrefs();"))
          throw Error("Review production terminal factory before continuing");
        return `import {fontStack} from '../../src/styles/fonts'
        import {buildTerminalTheme} from '../../src/styles/terminalTheme'
        export ${factory.replace("buildTermOptions()", "buildTermOptions(p)").replace("const p = getPrefs();", "")}`;
      },
    },
  ],
};
