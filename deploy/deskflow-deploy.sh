#!/usr/bin/env bash
# Deskflow udrulning. Installeres på serveren som /usr/local/bin/deskflow-deploy
#
#   deskflow-deploy test            Henter nyeste kode fra GitHub (main) og lægger den ud på test
#   deskflow-deploy test <gren>     Samme, men fra en bestemt gren
#   deskflow-deploy rollback test   Går tilbage til den forrige version
#   deskflow-deploy status test     Viser hvilken version der kører, og de gemte versioner
#   deskflow-deploy migrate test    Kører nye databaseændringer (supabase/migrations) mod test
#   deskflow-deploy migrate-status test   Viser hvilke databaseændringer der mangler
#   deskflow-deploy import test FIL.sql   Lægger en importfil ind (fx kunder fra annoncesystem.dk). Alt eller intet.
#
# Hver version gemmes i sin egen mappe. Den aktive version er et link, der skiftes på én gang,
# så siden aldrig er halvt opdateret. De seneste 5 versioner gemmes.
set -euo pipefail

ROOT="${DESKFLOW_ROOT:-/opt/deskflow}"
REPO="$ROOT/repo"
RELEASES="$ROOT/releases"
SERVE="${DESKFLOW_SERVE:-/srv/deskflow}"
ENVDIR="${DESKFLOW_ENVDIR:-/etc/deskflow}"
KEEP=5

die() { echo "FEJL: $*" >&2; exit 1; }
check_env_name() { [[ "$1" =~ ^(test|prod)$ ]] || die "Miljø skal være 'test' eller 'prod', ikke '$1'."; }

current() { readlink -f "$SERVE/$1" 2>/dev/null || true; }

switch_to() { # miljø, mappe
  mkdir -p "$SERVE"
  ln -sfn "$2" "$SERVE/.$1.new"
  mv -Tf "$SERVE/.$1.new" "$SERVE/$1"
}

deploy() {
  local env="$1" branch="${2:-main}"
  check_env_name "$env"
  [[ -f "$ENVDIR/$env.env" ]] || die "Miljøfilen $ENVDIR/$env.env findes ikke."
  [[ -d "$REPO/.git" ]] || die "Kodearkivet findes ikke i $REPO. Se deploy/README.md."

  echo "Henter kode fra GitHub (gren: $branch) …"
  git -C "$REPO" fetch --quiet origin "$branch"
  git -C "$REPO" checkout --quiet --force "origin/$branch"
  local sha; sha="$(git -C "$REPO" rev-parse --short HEAD)"

  echo "Bygger version $sha …"
  ( cd "$REPO/web"
    npm ci --silent --no-audit --no-fund
    set -a; . "$ENVDIR/$env.env"; set +a
    DESKFLOW_VERSION="$sha" npm run build --silent )

  local target="$RELEASES/$env/$(date +%Y%m%d-%H%M%S)-$sha"
  mkdir -p "$target"
  cp -a "$REPO/web/dist/." "$target/"
  echo "$sha $branch $(date -Is)" > "$target/.deskflow-version"

  switch_to "$env" "$target"
  echo "OK: $env kører nu version $sha."

  # Serverens API (e-conomic). Køres kun, hvis tjenesten er sat op (se deploy/README.md).
  if [[ -d "$REPO/server" ]]; then
    mkdir -p "$ROOT/api/$env"
    cp -a "$REPO/server/." "$ROOT/api/$env/"
    if systemctl list-unit-files "deskflow-api@.service" >/dev/null 2>&1 && [[ -f "$ENVDIR/$env-api.env" ]]; then
      systemctl restart "deskflow-api@$env" && echo "OK: API ($env) genstartet."
    else
      echo "Bemærk: API'et til e-conomic er ikke sat op endnu (se deploy/README.md, afsnittet om e-conomic)."
    fi
  fi

  # Studio: billedtjenesten. Køres kun, hvis tjenesten er sat op (se deploy/README.md).
  if [[ -d "$REPO/studio/api" ]]; then
    mkdir -p "$ROOT/studio/$env"
    cp -a "$REPO/studio/api/." "$ROOT/studio/$env/"
    if [[ -f "/etc/systemd/system/deskflow-studio@.service" && -f "$ENVDIR/$env-studio.env" ]]; then
      if ! cmp -s "$REPO/studio/api/requirements.txt" "$ROOT/studio/.requirements-$env"; then
        "$ROOT/studio-venv/bin/pip" install -q -r "$REPO/studio/api/requirements.txt" && cp "$REPO/studio/api/requirements.txt" "$ROOT/studio/.requirements-$env"
      fi
      systemctl restart "deskflow-studio@$env" && echo "OK: Studio ($env) genstartet."
    else
      echo "Bemærk: Studios billedtjeneste er ikke sat op endnu (se deploy/README.md, afsnittet om Studio)."
    fi
  fi

  # Ryd op: behold de seneste $KEEP
  ls -1d "$RELEASES/$env"/*/ 2>/dev/null | sort | head -n -"$KEEP" | xargs -r rm -rf
}

rollback() {
  local env="$1"; check_env_name "$env"
  local cur; cur="$(current "$env")"
  local prev; prev="$(ls -1d "$RELEASES/$env"/*/ 2>/dev/null | sed 's:/$::' | sort | grep -B1 -Fx "$cur" | head -n1 || true)"
  [[ -n "$prev" && "$prev" != "$cur" ]] || die "Der er ingen tidligere version at gå tilbage til."
  switch_to "$env" "$prev"
  echo "OK: $env kører nu $(basename "$prev")."
}

status() {
  local env="$1"; check_env_name "$env"
  local cur; cur="$(current "$env")"
  echo "Aktiv: ${cur:-(ingen)}"
  [[ -n "$cur" && -f "$cur/.deskflow-version" ]] && echo "        $(cat "$cur/.deskflow-version")"
  echo "Gemte versioner:"
  ls -1d "$RELEASES/$env"/*/ 2>/dev/null | sed 's:/$::' | sort | while read -r d; do
    [[ "$d" == "$cur" ]] && echo "  * $(basename "$d")" || echo "    $(basename "$d")"
  done
}

# ── Databaseændringer ────────────────────────────────────────
db_url() {
  local f="$ENVDIR/$1-db.env"
  [[ -f "$f" ]] || die "Filen $f med databaseforbindelsen findes ikke. Se deploy/README.md."
  # Læses som ren tekst (ikke som shell), så specialtegn i adgangskoden ikke giver problemer
  local url; url="$(sed -n 's/^DATABASE_URL=//p' "$f" | head -n1 | sed "s/^[\"']//; s/[\"']$//")"
  [[ -n "$url" ]] || die "DATABASE_URL mangler i $f."
  echo "$url"
}

psql_db() { PGCONNECT_TIMEOUT=15 psql "$DB" -X -q -v ON_ERROR_STOP=1 "$@"; }

pending_migrations() {
  psql_db -c "set client_min_messages = warning; create schema if not exists deskflow_meta;
    create table if not exists deskflow_meta.migreringer (fil text primary key, koert timestamptz not null default now());" >/dev/null
  local done; done="$(psql_db -At -c "select fil from deskflow_meta.migreringer")"
  for f in "$REPO"/supabase/migrations/*.sql; do
    [[ -e "$f" ]] || continue
    grep -Fxq "$(basename "$f")" <<<"$done" || echo "$f"
  done
}

migrate() {
  local env="$1" only_status="${2:-}"; check_env_name "$env"
  command -v psql >/dev/null || die "psql mangler. Kør: apt-get install -y postgresql-client"
  DB="$(db_url "$env")"
  echo "Henter kode fra GitHub (gren: main) …"
  git -C "$REPO" fetch --quiet origin main
  git -C "$REPO" checkout --quiet --force origin/main
  psql_db -c "select 1" >/dev/null 2>/tmp/deskflow-db-fejl || {
    if grep -q "password authentication failed" /tmp/deskflow-db-fejl; then
      die "Forkert databaseadgangskode i $ENVDIR/$env-db.env."
    fi
    cat /tmp/deskflow-db-fejl >&2
    die "Kan ikke forbinde til databasen ($env). Tjek adressen i $ENVDIR/$env-db.env."
  }
  rm -f /tmp/deskflow-db-fejl
  local list; list="$(pending_migrations)" || die "Kunne ikke læse listen over kørte databaseændringer."
  if [[ -z "$list" ]]; then echo "OK: databasen ($env) er opdateret. Ingen nye ændringer."; return; fi
  echo "Nye databaseændringer til $env:"; sed 's:.*/:  :' <<<"$list"
  [[ -n "$only_status" ]] && return
  if [[ "$env" == "prod" ]]; then
    read -r -p "Dette ændrer den RIGTIGE database. Skriv JA for at fortsætte: " svar
    [[ "$svar" == "JA" ]] || die "Afbrudt. Intet er ændret."
  fi
  while read -r f; do
    local name; name="$(basename "$f")"
    echo "Kører $name …"
    psql_db --single-transaction -c "set client_min_messages = warning" -f "$f" \
      -c "insert into deskflow_meta.migreringer (fil) values ('$name')" \
      || die "$name fejlede. Den er rullet helt tilbage, så databasen er uændret."
  done <<<"$list"
  echo "OK: databasen ($env) er opdateret."
}

# ── Import af data (fx deploy/import/annoncesystem_import.py) ──
import_fil() {
  local env="$1" fil="${2:-}"; check_env_name "$env"
  [[ -n "$fil" && -f "$fil" ]] || die "Angiv importfilen, fx: deskflow-deploy import $env /root/annoncesystem_2026.sql"
  command -v psql >/dev/null || die "psql mangler. Kør: apt-get install -y postgresql-client"
  DB="$(db_url "$env")"
  head -n 2 "$fil"
  if [[ "$env" == "prod" ]]; then
    read -r -p "Dette lægger data ind i den RIGTIGE database. Skriv RIGTIGE KUNDER for at fortsætte: " svar
    [[ "$svar" == "RIGTIGE KUNDER" ]] || die "Afbrudt. Intet er ændret."
  fi
  echo "Lægger $(basename "$fil") ind i $env …"
  psql_db --single-transaction -f "$fil" || die "Importen fejlede. Den er rullet helt tilbage, så databasen er uændret."
  echo "OK: importen er lagt ind i $env."
}

case "${1:-}" in
  import)   import_fil "${2:-}" "${3:-}" ;;
  migrate)  migrate "${2:-}" ;;
  migrate-status) migrate "${2:-}" status ;;
  rollback) rollback "${2:-}" ;;
  status)   status "${2:-}" ;;
  test|prod) deploy "$@" ;;
  *) sed -n '2,12p' "$0"; exit 1 ;;
esac
