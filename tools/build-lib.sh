#!/bin/sh
# Compile the engine to plain JavaScript for the tools and the server test: tools/build-lib.sh <output folder>
cd "$(dirname "$0")/.." && npx tsc src/engine/index.ts --outDir "$1" --rootDir src --module commonjs --target es2022 --skipLibCheck --strict --ignoreConfig --types node
echo '{"type":"commonjs"}' > "$1/package.json"
