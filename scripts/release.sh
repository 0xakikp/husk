#!/usr/bin/env bash
# Prepare a reviewed version change only. Never pull, commit, tag or publish.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $# != 1 || ! $1 =~ ^(patch|minor|major|[0-9]+\.[0-9]+\.[0-9]+)$ ]]; then
  echo 'Usage: scripts/release.sh patch|minor|major|x.y.z' >&2
  exit 2
fi
if [[ -n "$(git status --porcelain)" ]]; then
  echo 'Start from a clean release checkout.' >&2
  exit 1
fi
node scripts/prepare-version.mjs "$1"
echo "Review all four files before any separately approved commit or tag."
