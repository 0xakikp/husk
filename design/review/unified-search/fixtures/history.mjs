// Writes synthetic zsh extended history for the sandbox only.
//   node history.mjs seed|restore   (refuses without the sandbox marker)
import { existsSync, rmSync, writeFileSync } from "node:fs";

const root = "/private/tmp/glyph-dev-sandbox";
if (!existsSync(`${root}/glyph-sandbox`)) throw new Error("not the Glyph sandbox");
const file = `${root}/home/.zsh_history`;
const mode = process.argv[2];
if (mode === "restore") {
  rmSync(file, { force: true });
} else if (mode === "seed") {
  const now = Math.floor(Date.now() / 1000);
  const minute = 60, hour = 3600, day = 86400;
  const recent = [
    ["git status --short --branch", 2 * minute],
    ["docker ps -a", 8 * minute],
    ["npm run test", 14 * minute],
    ["rg -n \"timeout\" src", 26 * minute],
    ["git log -5 --oneline", 41 * minute],
    ["false", 55 * minute],
    ["kubectl --context relay-fixture --namespace relay get pods --selector app=relay-api --output custom-columns=NAME:.metadata.name,STATUS:.status.phase,NODE:.spec.nodeName --sort-by=.metadata.creationTimestamp", hour],
    ["for name in cache router; do\\\n  printf 'checking %s\\n' \"$name\"\\\n  ls -F \"src/$name\"*\\\ndone", 2 * hour],
    ["git diff -- src/cache/index.ts", 3 * hour],
    ["npm run build -- --mode staging", 5 * hour],
    ["ls -F src", day],
    ["git switch -c fix/empty-result-cache", day + hour],
    ["curl -s http://127.0.0.1:8787/health | jq .", 3 * day],
    ["tail -n 200 logs/relay.log", 6 * day],
  ];
  const older = Array.from({ length: 120 }, (_, i) => [`printf 'relay fixture event ${i + 1}\\n'`, 7 * day + i * hour]);
  writeFileSync(file, [...recent, ...older].reverse().map(([c, ago]) => `: ${now - ago}:0;${c}`).join("\n") + "\n", { mode: 0o600 });
} else throw new Error("seed|restore");
