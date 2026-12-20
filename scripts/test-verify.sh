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

# stub_scripts REPO UNAME_S UNAME_M: adds the signing-key helper, passing
# stubs for the Python tests and test-verify.sh, and a fake uname for the host.
stub_scripts() {
  cp "$script_dir/test-signing-key.sh" "$1/scripts/"
  printf '#!/bin/sh\necho test-verify ran\n' > "$1/scripts/test-verify.sh"
  chmod +x "$1/scripts/test-verify.sh"
  printf 'print("audit ran")\n' > "$1/scripts/test-audit-pi-context.py"
  printf 'import sys\nprint("fixture:", open(sys.argv[1]).read())\n' > "$1/scripts/test-signing-key.py"
  printf '#!/bin/sh\ncase "$1" in -s) echo %s;; -m) echo %s;; esac\n' "$2" "$3" > "$1/bin/uname"
  chmod +x "$1/bin/uname"
}

# Records each call and builds the fixture as a file in the repository.
fake_nix='echo "$*" >> nix.log
case "$*" in
*writeText*) echo activation-script > fixture; echo "$PWD/fixture";;
*) echo /nix/store/x-bash;;
esac'

repo="$(setup scripts "$fake_nix")"
stub_scripts "$repo" Darwin arm64
expect 0 "passes the scripts feature" "$repo" scripts
expect_file "runs the script tests" "$repo/.verify/run/scripts/output.log" "test-verify ran
audit ran"
expect_file "tests the built signing-key fixture" "$repo/.verify/run/scripts-signing-key/output.log" "fixture: activation-script"
grep -q 'darwinConfigurations."Han-MBP"' "$repo/nix.log" && echo "ok   uses Han-MBP on macOS" || { echo "FAIL did not use Han-MBP on macOS" >&2; failures=$((failures + 1)); }

repo="$(setup scripts-linux "$fake_nix")"
stub_scripts "$repo" Linux aarch64
expect 0 "passes the scripts feature on Linux" "$repo" scripts
grep -q 'homeConfigurations."hanlee@ubuntu-aarch64"' "$repo/nix.log" && echo "ok   uses hanlee@ubuntu-aarch64 on aarch64 Linux" || { echo "FAIL did not use hanlee@ubuntu-aarch64 on aarch64 Linux" >&2; failures=$((failures + 1)); }

repo="$(setup scripts-host 'exit 0')"
stub_scripts "$repo" Darwin x86_64
expect 1 "fails the signing-key test on a host without a fixture" "$repo" scripts
expect_file "names the host without a fixture" "$repo/.verify/run/scripts-signing-key/output.log" "no signing-key fixture for Darwin-x86_64"

repo="$(setup scripts-build 'echo "error: fixture build failed" >&2; exit 4')"
stub_scripts "$repo" Darwin arm64
expect 1 "fails when the fixture does not build" "$repo" scripts
expect_file "keeps the build error and skips the signing-key test" "$repo/.verify/run/scripts-signing-key/output.log" "error: fixture build failed"
expect_file "keeps the other script tests passing" "$repo/.verify/run/scripts/exit-code.txt" "0"

repo="$(setup default "$fake_nix")"
stub_scripts "$repo" Darwin arm64
expect 1 "runs the default features" "$repo"
for feature in eval format docs pi scripts scripts-signing-key; do
  [ -f "$repo/.verify/run/$feature/exit-code.txt" ] && echo "ok   default runs $feature" || { echo "FAIL default did not run $feature" >&2; failures=$((failures + 1)); }
done

repo="$(setup lock 'case "$1" in fmt) echo changed > flake.lock;; esac')"
expect 1 "fails when a check changes flake.lock" "$repo" format

[ "$failures" -eq 0 ]
