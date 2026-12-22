#!/bin/bash
# Create the neutral "relay" evidence project (same files as the CORE study,
# design/native/src/main.rs) as a real Git repository with one local change.
#   fixture.sh DIR   → prints DIR/relay
set -euo pipefail
dest="${1:?usage: fixture.sh DIR}/relay"
rm -rf "$dest"; mkdir -p "$dest/src/cache" "$dest/tests" "$dest/scripts"
cd "$dest"
printf 'export function route(key: string) {\n  const hit = lookup(key)\n  if (hit) return hit\n  return resolve(key)\n}\n' > src/router.ts
printf 'export const cache = new Map()\n' > src/cache/index.ts
printf '// Revalidate expired entries\n' > src/cache/stale-while-revalidate.ts
printf '// Test fixture\n' > tests/router.test.ts
printf '# Relay\nTemporary local workspace\n' > README.md
cat > scripts/test <<'SH'
printf '\033[36mRelay\033[0m   /   local fixture suite\n\n'
for test in cache router server; do printf '  \033[32m✓\033[0m tests/%s.test.ts\n' $test; done
printf '\n  36 passed   ·   3 files   ·   fixture\n'
SH
git init -q -b main
git -c user.name=Fixture -c user.email=fixture@example.invalid add -A
git -c user.name=Fixture -c user.email=fixture@example.invalid commit -qm "Relay fixture"
printf '  // cache-aside\n' >> src/cache/index.ts
echo "$dest"
