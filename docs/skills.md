# Managed skills

[`modules/home/skills.nix`](../modules/home/skills.nix) links each skill into `~/.agents/skills/<category>/<name>`, and generates `~/.pi/agent/APPEND_SYSTEM.md` from pinned skill sources.

- Add a repository skill as `home/skills/<name>/SKILL.md`, and map `"<Category>/<name>" = ../../home/skills/<name>;` in `skills.nix`. `scripts/verify.sh docs` fails when the directory, the mapping, the `SKILL.md`, or its frontmatter is missing.
- Add a remote skill as a `flake = false` input in `flake.nix`. Name the input in `skillInputs` there and in the `inherit (skillInputs)` list in `skills.nix`, then map a category path to its subdirectory. `scripts/verify.sh evaluate` fails when a name is missing from one of these lists.
- `.agents/skills/verify-dotfiles` verifies this repository only. Agents read it from the checkout, and `skills.nix` does not link it.
