#!/usr/bin/env bash
# Runs supabase/tests/rls_select_merge_check.sql against a throwaway local
# Postgres cluster (needs initdb/pg_ctl/psql on PATH). Never touches prod.
set -euo pipefail
cd "$(dirname "$0")/../.."
DIR=$(mktemp -d)
trap 'pg_ctl -D "$DIR/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
initdb -D "$DIR/data" -U postgres >/dev/null
pg_ctl -D "$DIR/data" -o "-k $DIR -p 54329 -c listen_addresses=''" -l "$DIR/log" start >/dev/null
sleep 1
psql -h "$DIR" -p 54329 -U postgres -d postgres -v ON_ERROR_STOP=1 -f supabase/tests/rls_select_merge_check.sql
