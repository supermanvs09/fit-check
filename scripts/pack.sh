#!/bin/sh
# Makes the three packages from what is committed or ready to be:  scripts/pack.sh <folder>
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
mkdir -p "${1:?Usage: scripts/pack.sh <folder>}"; to=$(cd "$1" && pwd)
work=$(mktemp -d)
copy() { (cd "$here/$1" && git ls-files -z --cached --others --exclude-standard . | tar cf - --null -T - ) | (cd "$2" && tar xf -); }
for p in backend frontend example; do mkdir "$work/nhi-$p"; done
copy backend "$work/nhi-backend"
copy frontend "$work/nhi-frontend"
copy frontend "$work/nhi-example"
copy example "$work/nhi-example"
rm "$work/nhi-example/record.mjs"
for p in backend frontend example; do rm -f "$to/nhi-$p.zip"; (cd "$work" && zip -qr -X "$to/nhi-$p.zip" "nhi-$p"); done
ls -l "$to"/nhi-*.zip
echo "unpacked in $work"
