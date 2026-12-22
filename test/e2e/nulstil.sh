#!/bin/bash
set -e
cd /home/claude/deskflow
P="psql -h /tmp/pg -p 5433 -U postgres -q"
pkill -f "postgrest conf" || true
$P -c "drop database if exists e2e" -c "create database e2e" 2>/dev/null
$P -d e2e -f supabase/tests/00_supabase_stub.sql
for f in supabase/migrations/*.sql; do $P -d e2e -1 -v ON_ERROR_STOP=1 -f $f >/dev/null; done
psql -h /tmp/pg -p 5433 -U postgres -q -d e2e -v ON_ERROR_STOP=1 -f /home/claude/deskflow/test/e2e/seed.sql >/dev/null
(cd /tmp/pgrst && setsid nohup ./postgrest conf > /tmp/pgrst/log 2>&1 < /dev/null &)
sleep 2
