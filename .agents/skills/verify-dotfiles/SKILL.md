---
name: verify-dotfiles
description: Verify this dotfiles repository through its Nix, Home Manager, nix-darwin, and Pi command-line paths. Use after changes to the flake, machine definitions, modules, managed files, bootstrap flow, or Pi extensions, and before claiming that a dotfiles change works.
---

# Verify dotfiles

Run `scripts/verify.sh` from the repository root and pick the features that the change touches. Run `scripts/verify.sh --help` for the list. Without arguments, it runs the default features that `--help` lists. The `scripts` feature tests the signing-key activation script of the host's own personal machine: `Han-MBP` on a Mac and `hanlee@ubuntu` on Linux. A Mac run does not test the `hanlee@ubuntu` script. CI tests that script. Add `darwin[:<config>]` or `home[:<config>]` when a machine configuration changes. Each changed machine needs its own build. A build of one configuration does not prove another.

The script exits 0 only when every feature passes and `flake.lock` did not change. It prints one line for each feature. It keeps `command.txt`, `output.log`, and `exit-code.txt` for each feature, plus `doctor.txt` and `git-status.txt`, in `.verify/<run-id>/`. Read the `output.log` of a failed feature before you change code.

Add new source files to Git first. Nix does not see untracked files.

## Proof levels

Report evaluation, build, activation, and runtime proof as separate levels.

- A passing `eval` proves that every flake output evaluates. It builds nothing.
- A passing `home` or `darwin` build proves that Nix produced the closure. It does not prove activation. `output.log` holds the store path.
- A `home` build of an `aarch64-linux` or `x86_64-linux` configuration fails on a Mac without a Linux builder. Report it as unreachable. Do not report it as a failure of the change.
- Activation proof needs a disposable target: a Linux container or VM for `home`, and a disposable or explicitly authorized Mac for `darwin`. Run the README's `switch` command there, then inspect the managed files, the login shell, and one managed executable. Without such a target, report activation as unreachable and name the missing target.

Do not run `scripts/bootstrap.sh`, `home-manager switch`, `darwin-rebuild switch`, or an activation script on the current machine during verification. Personal configurations can read 1Password data. Use `ephemeral` when the target must not read personal secrets.
