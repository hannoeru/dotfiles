import pathlib, sys

root = pathlib.Path(sys.argv[1])
skill = root / "home/skills/changelog/SKILL.md"
skill.parent.mkdir(parents=True)
skill.write_text("""---
name: changelog
description: Add an entry for the current change to CHANGELOG.md in the Keep a Changelog format. Use when a change needs a changelog entry.
---

# Changelog entry

1. Open `CHANGELOG.md`. Create it with a `# Changelog` heading and an `## [Unreleased]` section when it does not exist.
2. Under `## [Unreleased]`, use one of `### Added`, `### Changed`, `### Deprecated`, `### Removed`, `### Fixed`, or `### Security`.
3. Write one line for users that says what changed, newest first.
""")
nix = root / "modules/home/skills.nix"
s = nix.read_text()
anchor = '    "Workflow/wrap-up" = ../../home/skills/wrap-up;\n'
assert s.count(anchor) == 1
nix.write_text(s.replace(anchor, anchor + '    "Workflow/changelog" = ../../home/skills/changelog;\n'))
