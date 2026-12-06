#!/usr/bin/env python3

import re
import subprocess
import sys
from pathlib import Path

NAME = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
LINK = re.compile(r"\[[^\]]*\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
CATALOGUE_ENTRY = re.compile(r"\.\./\.\./home/skills/([\w.-]+)")
SKILL_ROOTS = ("home/skills", ".agents/skills")


def frontmatter(text):
    if not text.startswith("---\n"):
        return None
    end = text.find("\n---\n", 4)
    if end == -1:
        return None
    fields = {}
    for line in text[4:end].splitlines():
        match = re.match(r"^([\w-]+):\s*(.*)$", line)
        if match:
            fields[match[1]] = match[2].strip().strip("\"'")
    return fields


def check_skill(path):
    fields = frontmatter(path.read_text())
    if fields is None:
        return [f"{path}: missing YAML frontmatter"]
    errors = []
    name = fields.get("name", "")
    if name != path.parent.name:
        errors.append(f"{path}: name '{name}' must equal the directory name '{path.parent.name}'")
    if not NAME.match(name) or len(name) > 64:
        errors.append(f"{path}: name must be lowercase words joined by hyphens, at most 64 characters")
    description = fields.get("description", "")
    if not description or len(description) > 1024:
        errors.append(f"{path}: description must have 1 to 1024 characters")
    return errors


def check_links(path, root):
    errors = []
    in_fence = False
    for number, line in enumerate(path.read_text().splitlines(), 1):
        if line.lstrip().startswith("```"):
            in_fence = not in_fence
        if in_fence:
            continue
        for target in LINK.findall(line):
            if re.match(r"^[a-z][a-z0-9+.-]*:", target) or target.startswith("#") or "<" in target:
                continue
            resolved = (path.parent / target.split("#", 1)[0]).resolve()
            if not resolved.exists():
                errors.append(f"{path}:{number}: link target '{target}' does not exist")
            elif root not in resolved.parents and resolved != root:
                errors.append(f"{path}:{number}: link target '{target}' is outside the repository")
    return errors


def check_catalogue(root):
    catalogue = (root / "modules/home/skills.nix").read_text()
    linked = set(CATALOGUE_ENTRY.findall(catalogue))
    present = {p.name for p in (root / "home/skills").iterdir() if p.is_dir()}
    errors = [f"home/skills/{name}: not linked in modules/home/skills.nix" for name in sorted(present - linked)]
    errors += [f"modules/home/skills.nix: home/skills/{name} does not exist" for name in sorted(linked - present)]
    return errors


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent).resolve()
    tracked = subprocess.run(
        ["git", "-C", str(root), "ls-files", "*.md"], check=True, capture_output=True, text=True
    ).stdout.split()
    errors = []
    for rel in tracked:
        path = root / rel
        if "node_modules" in path.parts:
            continue
        if path.name == "SKILL.md" and rel.startswith(SKILL_ROOTS):
            errors += check_skill(path)
        errors += check_links(path, root)
    if (root / "modules/home/skills.nix").exists():
        errors += check_catalogue(root)
    for error in errors:
        print(error)
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
