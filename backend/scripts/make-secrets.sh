#!/bin/sh
# Fills the empty secrets in .env. A value that is there already stays.
set -eu
cd "$(dirname "$0")/.."
[ -f .env ] || cp .env.example .env
chmod 600 .env
fill() {
  if grep -q "^$1=$" .env; then
    v=$2
    awk -v k="$1" -v v="$v" 'index($0, k "=") == 1 && length($0) == length(k) + 1 { print k "=" v; next } { print }' .env > .env.new
    cat .env.new > .env && rm .env.new
    echo "$1 made"
  fi
}
fill POSTGRES_PASSWORD "$(openssl rand -hex 24)"
fill APP_DB_PASSWORD "$(openssl rand -hex 24)"
fill NHI_JWT_SECRET "$(openssl rand -hex 32)"
fill NHI_FIELD_KEY "$(openssl rand -base64 32)"
