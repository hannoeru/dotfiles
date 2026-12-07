#!/bin/sh

# Usage: scripts/verify.sh FEATURE [ARG]...
#   evaluate             nix flake check, then instantiate every configuration
#   format               nix fmt -- --ci
#   docs                 Markdown and agent doc checks with their tests
#   pi                   Pi extension tests and type check
#   linux-home CONFIG    build homeConfigurations.CONFIG.activationPackage
#   macos-system CONFIG  build darwinConfigurations.CONFIG.system
# Each run writes command.txt, output.log, exit-code.txt, and for builds
# store-path.txt under result/verify/$VERIFY_RUN_ID/FEATURE.

set -eu

script_dir="$(cd -P -- "$(dirname -- "$(command -v -- "$0")")" && pwd -P)"
root="$(cd -P "$script_dir/.." && pwd -P)"
cd "$root"

feature="${1:-}"
[ -n "$feature" ] || { sed -n '3,11p' "$0" | sed 's/^# \{0,1\}//' >&2; exit 2; }
shift
case "$feature" in
  evaluate | format | docs | pi | linux-home | macos-system) ;;
  *) echo "verify: unknown feature '$feature'" >&2; exit 2 ;;
esac

run_id="${VERIFY_RUN_ID:-$(date -u +%Y%m%dT%H%M%SZ)-$$}"
dir="$root/result/verify/$run_id/$feature${1:+-$1}"
mkdir -p "$dir"

record() {
  printf '%s\n' "$*" >"$dir/command.txt"
  if "$@" >"$dir/output.log" 2>&1; then status=0; else status=$?; fi
  printf '%s\n' "$status" >"$dir/exit-code.txt"
  cat "$dir/output.log"
  return "$status"
}

closure() {
  store_path="$(grep '^/nix/store/' "$dir/output.log" | tail -n 1)"
  if [ ! -x "$store_path/activate" ]; then
    echo "verify: $store_path has no activate script" >&2
    return 1
  fi
  find "$store_path" -maxdepth 1 -mindepth 1 -print >"$dir/store-path.txt"
  echo "verify: built $store_path. A build proves the closure, not an activation."
}

case "$feature" in
  evaluate)
    record sh -c '
      set -e
      nix flake check --all-systems --no-build
      for kind in darwinConfigurations homeConfigurations; do
        attr=system
        [ "$kind" = homeConfigurations ] && attr=activationPackage
        for name in $(nix eval --json ".#$kind" --apply builtins.attrNames | tr -d "[]\"" | tr , " "); do
          nix eval --raw ".#$kind.\"$name\".$attr.drvPath" >/dev/null
          echo "instantiated $kind.$name"
        done
      done
    '
    ;;
  format)
    if ! record nix fmt -- --ci; then
      echo "verify: the formatter rewrote these files:" >&2
      git diff --stat >&2
      exit 1
    fi
    ;;
  docs)
    record sh -c 'scripts/test-check-docs.sh && scripts/check-docs.sh && python3 -I scripts/test-check-agent-docs.py && python3 -I scripts/check-agent-docs.py'
    ;;
  pi)
    record sh -c 'cd home/.pi && pnpm install --frozen-lockfile && pnpm test && pnpm typecheck'
    ;;
  linux-home | macos-system)
    config="${1:?verify: $feature needs a configuration name}"
    if [ "$feature" = linux-home ]; then
      target=".#homeConfigurations.\"$config\".activationPackage"
    else
      target=".#darwinConfigurations.\"$config\".system"
    fi
    record nix build --no-link --print-out-paths "$target"
    closure
    ;;
esac
