#!/bin/sh

# Runs the macOS path of scripts/bootstrap.sh with stub commands and
# checks that it applies the system through the pinned darwin-rebuild
# switch, which registers the system profile generation. Shell functions
# take precedence over PATH, so no real nix, sudo, mise, or curl runs.

set -eu

script_dir="$(cd -P -- "$(dirname -- "$(command -v -- "$0")")" && pwd -P)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failures=0

stubs='
nix() { echo "nix $*" | sed "s|$flake_dir|<flake>|g" >> "$LOG"; }
mise() { echo "mise $*" >> "$LOG"; }
brew() { echo "brew $*" >> "$LOG"; }
sudo() { echo "sudo must not run: $*" >> "$LOG"; return 1; }
curl() { echo "curl must not run: $*" >> "$LOG"; return 1; }
uname() { echo Darwin; }
scutil() { echo Han-MBP; }
'
expected="nix run <flake>#darwin-rebuild -- switch --sudo --flake <flake>#Han-MBP
mise install"

for shell in sh dash; do
  command -v "$shell" >/dev/null 2>&1 || continue
  log="$work/$shell.log"
  mkdir -p "$work/home"
  : > "$log"
  if HOME="$work/home" LOG="$log" "$shell" -c "$stubs"'. "$0"' \
    "$script_dir/bootstrap.sh" > "$work/out.log" 2>&1 &&
    [ "$(cat "$log")" = "$expected" ]; then
    echo "ok   $shell: darwin bootstrap switches through pinned darwin-rebuild --sudo"
  else
    echo "FAIL $shell: expected these commands:" >&2
    printf '%s\n' "$expected" >&2
    echo "got:" >&2
    cat "$log" "$work/out.log" >&2
    failures=$((failures + 1))
  fi
done

[ "$failures" -eq 0 ]
