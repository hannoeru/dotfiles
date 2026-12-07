---
name: verify-dotfiles
description: Verify a change to this dotfiles repository before you claim that it works. Use after changes to the flake, machine definitions, modules, managed files, or Pi extensions.
---

# Verify dotfiles

Run `scripts/verify.sh` for each part that the change touches. It runs the same commands as CI, keeps the evidence under `result/verify/`, and exits non-zero on failure.

| Change | Features |
| --- | --- |
| Any Nix file | `evaluate`, `format`, and a build of each affected configuration: `macos-system Han-MBP`, `macos-system work`, `linux-home ephemeral`, `linux-home hanlee@ubuntu` (add `-aarch64` for ARM) |
| Markdown, skills | `docs` |
| `home/.pi` | `pi` |

A build proves the closure, not an activation. Do not run `darwin-rebuild switch`, `home-manager switch`, or an `activate` script on this machine to verify a change. Report activation as not verified unless the human asked you to apply the change.
