#!/usr/bin/env bash
# Deskflow backup. Installeres på serveren som /usr/local/bin/deskflow-backup (link til denne fil).
#
#   deskflow-backup koer                  Tager en kopi af den rigtige database, låser den og lægger den i SharePoint
#   deskflow-backup gendan test [fil]     Lægger den nyeste kopi (eller <fil>) ind i testprojektet deskflow-test
#   deskflow-backup liste                 Viser kopierne i SharePoint
#   deskflow-backup ny-kode               Laver en ny kode til nye kopier (den gamle gemmes med dato)
#   deskflow-backup laas-op <fil> <ud>    Låser en kopi op (fx før gendannelse et andet sted)
#
# Kører af sig selv hver nat kl. 3 (deskflow-backup.timer) og den 1. i hver måned kl. 4
# med en prøve-gendannelse i deskflow-test (deskflow-gendan-test.timer). Resultatet logges i
# tabellen backup_log og vises for administrator på forsiden.
set -euo pipefail

ENVDIR="${DESKFLOW_ENVDIR:-/etc/deskflow}"
KODE="$ENVDIR/backup.key"
HER="$(cd "$(dirname "$(readlink -f "$0")")" && pwd)"
PY="${BACKUP_PYTHON:-/opt/deskflow/studio-venv/bin/python}"
SP="$PY $HER/sharepoint.py"
BEHOLD="${BACKUP_BEHOLD:-30}"

die() { echo "FEJL: $*" >&2; exit 1; }
# Midlertidig mappe (med den ulåste kopi). Slettes altid, også ved fejl.
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
url() {
  local f="$ENVDIR/$1-db.env"; [[ -f "$f" ]] || die "Filen $f findes ikke."
  sed -n 's/^DATABASE_URL=//p' "$f" | head -n1 | sed "s/^[\"']//; s/[\"']$//"
}
# Skriver en linje i backup_log i den rigtige database (fejler aldrig selve backuppen)
log() { # type ok besked stoerrelse fil
  psql "$(url prod)" -X -q -v t="$1" -v ok="$2" -v b="$3" -v s="${4:-}" -v f="${5:-}" >/dev/null 2>&1 <<'SQL' || echo "Bemærk: kunne ikke skrive i backup_log" >&2
insert into public.backup_log (type, ok, besked, stoerrelse, fil)
values (:'t', :'ok'::boolean, :'b', nullif(:'s', '')::bigint, nullif(:'f', ''));
SQL
}
laas_op() { gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$KODE" -o "$2" -d "$1"; }

koer() {
  [[ -f "$KODE" ]] || die "Koden $KODE findes ikke. Se deploy/backup/README.md."
  local navn="deskflow-backup-$(TZ=Europe/Copenhagen date +%Y-%m-%d-%H%M%S).dump.gpg"
  # Kun Deskflows egne skemaer (data, brugere og listen over databaseændringer), ikke Supabases interne
  if ! pg_dump "$(url prod)" -Fc -n public -n auth -n deskflow_meta -f "$tmp/db.dump" 2>"$tmp/fejl"; then
    log backup false "pg_dump fejlede: $(tail -c 300 "$tmp/fejl")"; die "pg_dump fejlede: $(cat "$tmp/fejl")"
  fi
  gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$KODE" --symmetric --cipher-algo AES256 -o "$tmp/$navn" "$tmp/db.dump" \
    || { log backup false "Kunne ikke låse kopien"; die "gpg fejlede"; }
  local str; str="$(stat -c %s "$tmp/$navn")"
  if ! $SP upload "$tmp/$navn" 2>"$tmp/fejl"; then
    log backup false "Upload til SharePoint fejlede: $(tail -c 300 "$tmp/fejl")" "$str" "$navn"; die "$(cat "$tmp/fejl")"
  fi
  $SP ryd "$BEHOLD" || true
  log backup true "OK" "$str" "$navn"
  echo "OK: $navn ($(numfmt --to=iec "$str"))"
}

gendan() {
  local env="${1:-}" fil="${2:-}"
  [[ "$env" == "test" ]] || die "Prøve-gendannelse kan kun lægges i test. Den rigtige database gendannes i Supabase (se README)."
  if [[ -z "$fil" ]]; then fil="$($SP hent-nyeste "$tmp")" || { log gendannelse false "Kunne ikke hente kopien fra SharePoint"; die "Kunne ikke hente kopien."; }; fi
  laas_op "$fil" "$tmp/db.dump" 2>"$tmp/fejl" || { log gendannelse false "Kunne ikke låse kopien op (forkert kode?)" "" "$(basename "$fil")"; die "Kunne ikke låse $fil op."; }
  local DB; DB="$(url "$env")"
  # Ryd testprojektets data. Skemaet public lægges ind på ny, brugerne udskiftes.
  psql "$DB" -X -q -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
set client_min_messages = warning;
drop schema if exists deskflow_meta cascade;
create schema deskflow_meta;
drop schema if exists public cascade;
create schema public;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to authenticated, service_role;
alter default privileges in schema public grant all on sequences to authenticated, service_role;
alter default privileges in schema public grant execute on functions to authenticated, service_role;
delete from auth.users;
SQL
  local fejl=0
  # Først brugerne (resten af databasen henviser til dem), så skemaerne public og deskflow_meta
  pg_restore -d "$DB" --no-owner --data-only -n auth -t users "$tmp/db.dump" 2>"$tmp/r1" || fejl=1
  pg_restore -l "$tmp/db.dump" > "$tmp/indhold"
  if grep -q "TABLE DATA auth identities" "$tmp/indhold"; then
    pg_restore -d "$DB" --no-owner --data-only -n auth -t identities "$tmp/db.dump" 2>>"$tmp/r1" || fejl=1
  fi
  pg_restore -d "$DB" --no-owner -n public -n deskflow_meta "$tmp/db.dump" 2>"$tmp/r2" || fejl=1
  psql "$DB" -X -q -v ON_ERROR_STOP=1 -f "$HER/auth_triggere.sql" >/dev/null 2>>"$tmp/r2" || fejl=1
  local tal; tal="$(psql "$DB" -X -At -c "select format('%s brugere, %s kunder, %s aftaler, %s uploads',
      (select count(*) from public.profiler), (select count(*) from public.kunder), (select count(*) from public.aftaler), (select count(*) from public.uploads))" 2>/dev/null || echo "kunne ikke tælle")"
  if (( fejl )); then
    log gendannelse false "Gendannelsen gav fejl: $(cat "$tmp/r1" "$tmp/r2" | grep -i error | head -3 | tail -c 400) · $tal" "" "$(basename "$fil")"
    cat "$tmp/r1" "$tmp/r2" >&2; die "Gendannelsen gav fejl (se ovenfor). Testprojektet kan være halvt gendannet."
  fi
  log gendannelse true "OK · $tal" "" "$(basename "$fil")"
  echo "OK: $(basename "$fil") er lagt ind i $env ($tal)"
}

ny_kode() {
  if [[ -f "$KODE" ]]; then mv "$KODE" "$KODE.$(date +%Y%m%d-%H%M)"; echo "Den gamle kode er gemt som $(ls -1t "$KODE".* | head -1). Den skal bruges til at låse ældre kopier op."; fi
  umask 077; openssl rand -base64 32 | tr -d '\n' > "$KODE"; chmod 600 "$KODE"
  echo "Ny kode lavet: $KODE"
  echo "Vis den med:  cat $KODE   (gem den i din adgangskodemanager, og send den aldrig i chatten)"
}

case "${1:-}" in
  koer) koer ;;
  gendan) gendan "${2:-}" "${3:-}" ;;
  liste) $SP liste ;;
  ny-kode) ny_kode ;;
  laas-op) [[ $# -eq 3 ]] || die "Brug: deskflow-backup laas-op <fil.dump.gpg> <ud.dump>"; laas_op "$2" "$3"; echo "OK: $3" ;;
  *) sed -n '2,13p' "$0"; exit 1 ;;
esac
