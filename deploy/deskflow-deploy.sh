#!/usr/bin/env bash
# Deskflow udrulning. Installeres på serveren som /usr/local/bin/deskflow-deploy
#
#   deskflow-deploy test            Henter nyeste kode fra GitHub (main) og lægger den ud på test
#   deskflow-deploy test <gren>     Samme, men fra en bestemt gren
#   deskflow-deploy rollback test   Går tilbage til den forrige version
#   deskflow-deploy status test     Viser hvilken version der kører, og de gemte versioner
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
    npm run build --silent )

  local target="$RELEASES/$env/$(date +%Y%m%d-%H%M%S)-$sha"
  mkdir -p "$target"
  cp -a "$REPO/web/dist/." "$target/"
  echo "$sha $branch $(date -Is)" > "$target/.deskflow-version"

  switch_to "$env" "$target"
  echo "OK: $env kører nu version $sha."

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

case "${1:-}" in
  rollback) rollback "${2:-}" ;;
  status)   status "${2:-}" ;;
  test|prod) deploy "$@" ;;
  *) sed -n '2,10p' "$0"; exit 1 ;;
esac
