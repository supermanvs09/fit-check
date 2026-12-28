#!/bin/sh
# Runs once, when the database is created. The application owns its database
# and is not a superuser.
set -e
psql -v ON_ERROR_STOP=1 -v pw="$APP_DB_PASSWORD" --username "$POSTGRES_USER" --dbname postgres <<'SQL'
create role nhi login password :'pw' nosuperuser nocreatedb nocreaterole;
create database nhi owner nhi;
SQL
