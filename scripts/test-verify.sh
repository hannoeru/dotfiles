#!/bin/sh

# Runs scripts/verify.sh in throwaway repositories with a fake `nix` on PATH
# and checks its exit status and evidence files for each case.

set -eu

script_dir="$(cd -P -- "$(dirname -- "$(command -v -- "$0")")" && pwd -P)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failures=0

# setup NAME NIX_BODY: creates a repository with verify.sh and a fake nix
# whose shell body is NIX_BODY, and prints the repository path.
setup() {
  repo="$work/$1"
  mkdir -p "$repo/scripts" "$repo/bin"
  cp "$script_dir/verify.sh" "$repo/scripts/"
  printf '{}\n' > "$repo/flake.lock"
  printf '#!/bin/sh\n%s\n' "$2" > "$repo/bin/nix"
  chmod +x "$repo/bin/nix"
  git -C "$repo" init -q
  git -C "$repo" add -A
  printf '%s' "$repo"
}

# expect STATUS NAME REPO FEATURE...: runs verify.sh with FEATURE and
# expects exit STATUS.
expect() {
  status=$1 name=$2 repo=$3
  shift 3
  if (cd "$repo" && PATH="$repo/bin:$PATH" VERIFY_RUN_ID=run scripts/verify.sh "$@") > "$repo/out.log" 2>&1; then actual=0; else actual=$?; fi
  if [ "$actual" -eq "$status" ]; then
    echo "ok   $name"
  else
    echo "FAIL $name: expected exit $status, got $actual" >&2
    cat "$repo/out.log" >&2
    failures=$((failures + 1))
  fi
}

# expect_file NAME FILE CONTENT: expects FILE to hold exactly CONTENT.
expect_file() {
  if [ "$(cat "$2" 2>/dev/null)" = "$3" ]; then
    echo "ok   $1"
  else
    echo "FAIL $1: $2 holds '$(cat "$2" 2>/dev/null)', expected '$3'" >&2
    failures=$((failures + 1))
  fi
}

repo="$(setup unknown 'exit 0')"
expect 2 "rejects an unknown feature" "$repo" nonsense
[ ! -e "$repo/.verify" ] && echo "ok   writes no evidence for an unknown feature" || { echo "FAIL wrote evidence for an unknown feature" >&2; failures=$((failures + 1)); }

repo="$(setup pass 'exit 0')"
expect 0 "passes when the check passes" "$repo" format
expect_file "records the command" "$repo/.verify/run/format/command.txt" "nix fmt -- --ci"
expect_file "records exit 0" "$repo/.verify/run/format/exit-code.txt" "0"
[ -f "$repo/.verify/run/doctor.txt" ] && [ -f "$repo/.verify/run/git-status.txt" ] && echo "ok   records doctor and git status" || { echo "FAIL missing doctor or git status" >&2; failures=$((failures + 1)); }

repo="$(setup fail 'case "$1" in fmt) echo bad; exit 3;; esac')"
expect 1 "fails when the check fails" "$repo" format
expect_file "records the failing exit code" "$repo/.verify/run/format/exit-code.txt" "3"
expect_file "keeps the check output" "$repo/.verify/run/format/output.log" "bad"

repo="$(setup config 'exit 0')"
expect 0 "builds a named home configuration" "$repo" home:hanlee@ubuntu darwin
expect_file "quotes the home configuration name" "$repo/.verify/run/home-hanlee@ubuntu/command.txt" "nix build --no-link --print-out-paths '.#homeConfigurations.\"hanlee@ubuntu\".activationPackage'"
expect_file "defaults darwin to Han-MBP" "$repo/.verify/run/darwin-Han-MBP/command.txt" "nix build --no-link --print-out-paths '.#darwinConfigurations.\"Han-MBP\".system'"

repo="$(setup lock 'case "$1" in fmt) echo changed > flake.lock;; esac')"
expect 1 "fails when a check changes flake.lock" "$repo" format

[ "$failures" -eq 0 ]
