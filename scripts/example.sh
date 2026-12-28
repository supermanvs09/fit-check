#!/bin/sh
# Puts the example dashboard together: the real frontend, with the files of example/ laid over it.
#   scripts/example.sh <empty folder>
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
to=${1:?"Usage: scripts/example.sh <folder>"}
mkdir -p "$to"
(cd "$here/frontend" && tar cf - --exclude=./node_modules --exclude=./.next --exclude=./next-env.d.ts --exclude='*.tsbuildinfo' .) | (cd "$to" && tar xf -)
(cd "$here/example" && tar cf - --exclude=./record.mjs .) | (cd "$to" && tar xf -)
