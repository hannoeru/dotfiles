#!/bin/sh

# Runs the maintainer checks and keeps the evidence of each one in
# .verify/<run-id>/<feature>/{command.txt,output.log,exit-code.txt}.
# Builds never activate a configuration.

set -u

usage() {
  cat <<'EOF'
usage: scripts/verify.sh [feature ...]

features:
  eval              nix flake check --all-systems --no-build
  format            nix fmt -- --ci
  docs              Markdown and agent-doc checks
  pi                pnpm install, test, and typecheck in home/.pi
  scripts           tests of verify.sh and audit-pi-context.py, and test-signing-key.sh
                    on the activation script of this host's personal machine
  home[:<config>]   build homeConfigurations.<config> (default: ephemeral)
  darwin[:<config>] build darwinConfigurations.<config> (default: Han-MBP)

Without features, it runs eval, format, docs, pi, and scripts.
EOF
}

root="$(git rev-parse --show-toplevel)" || exit 2
cd "$root" || exit 2

for feature in "$@"; do
  case "$feature" in
  eval | format | docs | pi | scripts | home | home:?* | darwin | darwin:?*) ;;
  -h | --help)
    usage
    exit 0
    ;;
  *)
    printf 'unknown feature: %s\n' "$feature" >&2
    usage >&2
    exit 2
    ;;
  esac
done
[ "$#" -gt 0 ] || set -- eval format docs pi scripts

run_id="${VERIFY_RUN_ID:-$(date -u +%Y%m%dT%H%M%SZ)-$$}"
run_dir="$root/.verify/$run_id"
mkdir -p "$run_dir"
lock_before="$(git hash-object flake.lock)"

{
  printf 'root=%s\n' "$root"
  printf 'head=%s\n' "$(git rev-parse HEAD)"
  printf 'os=%s\n' "$(uname -s)"
  printf 'arch=%s\n' "$(uname -m)"
  nix --version
  printf 'pnpm=%s\n' "$(command -v pnpm || printf unavailable)"
} >"$run_dir/doctor.txt" 2>&1

failed=0

# $1: feature directory name, $2: command. The command runs in sh -c from the
# repository root, so command.txt holds exactly what ran.
check() {
  dir="$run_dir/$1"
  mkdir -p "$dir"
  printf '%s\n' "$2" >"$dir/command.txt"
  sh -c "$2" >"$dir/output.log" 2>&1
  status=$?
  printf '%s\n' "$status" >"$dir/exit-code.txt"
  if [ "$status" -eq 0 ]; then
    printf 'PASS  %-28s\n' "$1"
  else
    printf 'FAIL  %-28s exit %s, see %s\n' "$1" "$status" "${dir#"$root"/}/output.log"
    failed=1
  fi
}

for feature in "$@"; do
  case "$feature" in
  eval) check eval 'nix flake check --all-systems --no-build' ;;
  format) check format 'nix fmt -- --ci' ;;
  docs) check docs 'scripts/test-check-docs.sh && scripts/check-docs.sh && python3 -I scripts/test-check-agent-docs.py && python3 -I scripts/check-agent-docs.py' ;;
  pi) check pi 'cd home/.pi && pnpm install --frozen-lockfile && pnpm test && pnpm typecheck' ;;
  scripts)
    check scripts 'scripts/test-verify.sh && python3 -I scripts/test-audit-pi-context.py'
    check scripts-signing-key 'scripts/test-signing-key.sh'
    ;;
  home | home:*)
    config="${feature#home}"
    config="${config#:}"
    config="${config:-ephemeral}"
    check "home-$config" "nix build --no-link --print-out-paths '.#homeConfigurations.\"$config\".activationPackage'"
    ;;
  darwin | darwin:*)
    config="${feature#darwin}"
    config="${config#:}"
    config="${config:-Han-MBP}"
    check "darwin-$config" "nix build --no-link --print-out-paths '.#darwinConfigurations.\"$config\".system'"
    ;;
  esac
done

git status --short >"$run_dir/git-status.txt"
if [ "$(git hash-object flake.lock)" != "$lock_before" ]; then
  printf 'FAIL  flake.lock changed during verification\n'
  failed=1
fi
printf 'evidence: %s\n' "${run_dir#"$root"/}"
exit "$failed"
