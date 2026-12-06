#!/usr/bin/env python3

import posixpath
import re
import subprocess
import sys
from pathlib import Path

NAME = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
INLINE_LINK = re.compile(r"!?\[[^\]]*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+(?:\"[^\"]*\"|'[^']*'))?\s*\)")
REFERENCE = re.compile(r"^\s{0,3}\[[^\]]+\]:\s*(<[^>]*>|\S+)")
INLINE_CODE = re.compile(r"(`+)(?:(?!\1).)+\1")
FENCE = re.compile(r"^\s{0,3}(`{3,}|~{3,})")
CATALOGUE_ENTRY = re.compile(r"\.\./\.\./home/skills/([\w.-]+)")
SKILL_ROOTS = {("home", "skills"), (".agents", "skills")}


def frontmatter(text):
    if not text.startswith("---\n"):
        return None, "missing YAML frontmatter"
    end = text.find("\n---\n", 4)
    if end == -1:
        return None, "frontmatter has no closing '---' line"
    fields = {}
    for line in text[4:end].splitlines():
        match = re.match(r"^([\w-]+):\s*(.*)$", line)
        if match:
            fields[match[1]] = match[2].strip()
    return fields, None


def check_skill(rel, text):
    fields, error = frontmatter(text)
    if error:
        return [f"{rel}: {error}"]
    errors = []
    directory = Path(rel).parent.name
    name = fields.get("name", "").strip("\"'")
    if name != directory:
        errors.append(f"{rel}: name '{name}' must equal the directory name '{directory}'")
    if not NAME.match(name) or len(name) > 64:
        errors.append(f"{rel}: name must be lowercase words joined by hyphens, at most 64 characters")
    raw = fields.get("description", "")
    if raw[:1] in (">", "|"):
        errors.append(f"{rel}: description must be one line, not a YAML block scalar")
    description = raw.strip("\"'")
    if not description or len(description) > 1024:
        errors.append(f"{rel}: description must have 1 to 1024 characters")
    return errors


def link_targets(text):
    fence = None
    for number, line in enumerate(text.splitlines(), 1):
        match = FENCE.match(line)
        if match:
            marker = match[1][0] * 3
            if fence is None:
                fence = marker
            elif match[1].startswith(fence):
                fence = None
            continue
        if fence:
            continue
        line = INLINE_CODE.sub("", line)
        for target in INLINE_LINK.findall(line) + REFERENCE.findall(line):
            yield number, target.strip("<>")


def check_links(rel, text, tracked):
    errors = []
    for number, target in link_targets(text):
        if re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I) or target.startswith("#") or not target:
            continue
        path = target.split("#", 1)[0]
        resolved = posixpath.normpath(posixpath.join(posixpath.dirname(rel), path))
        if resolved == ".." or resolved.startswith("../"):
            errors.append(f"{rel}:{number}: link target '{target}' is outside the repository")
        elif resolved not in tracked:
            errors.append(f"{rel}:{number}: link target '{target}' is not a tracked file or directory")
    return errors


def check_catalogue(root, tracked):
    catalogue = (root / "modules/home/skills.nix").read_text()
    linked = set(CATALOGUE_ENTRY.findall(catalogue))
    present = {Path(rel).parts[2] for rel in tracked if rel.startswith("home/skills/") and len(Path(rel).parts) > 3}
    errors = [f"home/skills/{name}: not linked in modules/home/skills.nix" for name in sorted(present - linked)]
    errors += [f"modules/home/skills.nix: home/skills/{name} does not exist" for name in sorted(linked - present)]
    errors += [f"home/skills/{name}: has no SKILL.md" for name in sorted(present) if f"home/skills/{name}/SKILL.md" not in tracked]
    return errors


def main():
    root = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent).resolve()
    files = subprocess.run(["git", "-C", str(root), "ls-files", "-z"], check=True, capture_output=True, text=True).stdout.split("\0")
    files = [rel for rel in files if rel]
    tracked = set(files)
    for rel in files:
        parent = posixpath.dirname(rel)
        while parent and parent not in tracked:
            tracked.add(parent)
            parent = posixpath.dirname(parent)
    errors = []
    for rel in files:
        parts = Path(rel).parts
        if not rel.endswith(".md") or "node_modules" in parts:
            continue
        text = (root / rel).read_text()
        if len(parts) == 4 and parts[3] == "SKILL.md" and parts[:2] in SKILL_ROOTS:
            errors += check_skill(rel, text)
        errors += check_links(rel, text, tracked)
    if "modules/home/skills.nix" in tracked:
        errors += check_catalogue(root, tracked)
    for error in errors:
        print(error)
    if errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
