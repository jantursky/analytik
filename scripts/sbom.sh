#!/usr/bin/env bash
# Writes a CycloneDX SBOM of the library with the dependencies a consumer gets: installs the packed tarball into an
# empty project and lets npm describe it. Usage: scripts/sbom.sh <output file>  (run `bun run build:lib` first)
# With AUDIT=1 it also fails on a known high or critical advisory in what a consumer installs.
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
out=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

tarball=$(cd "$root/packages/analytik" && npm pack --silent --pack-destination "$work")
cd "$work"
npm init -y > /dev/null
# The library has no dependencies of its own; a consumer brings the peers (all optional), so they are part of the picture.
peers=$(node -e "console.log(Object.entries(require(process.argv[1]).peerDependencies).map(([n,v])=>n+'@'+v.split(' || ').pop()).join(' '))" "$root/packages/analytik/package.json")
# shellcheck disable=SC2086
npm install --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error "./$tarball" $peers
if [ "${AUDIT:-}" = 1 ]; then npm audit --omit=dev --audit-level=high; fi
npm sbom --sbom-format cyclonedx --omit dev --sbom-type application > "$out"
node -e "const j=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')); if(j.bomFormat!=='CycloneDX'||!j.components?.length) process.exit(1); console.log('SBOM: '+j.components.length+' components')" "$out"
