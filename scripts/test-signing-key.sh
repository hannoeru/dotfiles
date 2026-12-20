#!/bin/sh

# Builds the signing-key activation script of this host's personal machine,
# with the store paths it calls, and runs scripts/test-signing-key.py on it.

set -eu

case "$(uname -s)-$(uname -m)" in
Darwin-arm64) machine='darwinConfigurations."Han-MBP"' home='config.home-manager.users.hanlee' ;;
Linux-x86_64) machine='homeConfigurations."hanlee@ubuntu"' home='config' ;;
Linux-aarch64) machine='homeConfigurations."hanlee@ubuntu-aarch64"' home='config' ;;
*)
  echo "no signing-key fixture for $(uname -s)-$(uname -m)" >&2
  exit 1
  ;;
esac

cd "$(git rev-parse --show-toplevel)"
# getFlake needs --impure to read the working tree, so staged changes count.
let="let machine = (builtins.getFlake (toString ./.)).$machine; in"
fixture="$(nix build --no-link --print-out-paths --impure --expr \
  "$let machine.pkgs.writeText \"signing-key\" machine.$home.home.activation.signingKey.data")"
# The script uses [[ -v ]], which the bash 3.2 of macOS does not have.
bash="$(nix build --no-link --print-out-paths --impure --expr "$let machine.pkgs.bash.out")"
PATH="$bash/bin:$PATH" exec python3 -I scripts/test-signing-key.py "$fixture"
