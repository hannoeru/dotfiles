#!/usr/bin/env python3

import subprocess
import sys
import tempfile
from pathlib import Path

CHECK = Path(__file__).resolve().parent / "check-agent-docs.py"
SKILL = "---\nname: {name}\ndescription: {description}\n---\n\n# Skill\n"
CATALOGUE = '{\n  "Workflow/good" = ../../home/skills/good;\n}\n'


def run(files):
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        for rel, content in files.items():
            (root / rel).parent.mkdir(parents=True, exist_ok=True)
            (root / rel).write_text(content)
        subprocess.run(["git", "-C", str(root), "init", "-q"], check=True)
        subprocess.run(["git", "-C", str(root), "add", "-A"], check=True)
        return subprocess.run([sys.executable, "-I", str(CHECK), str(root)], capture_output=True, text=True)


def base(**overrides):
    files = {
        "home/skills/good/SKILL.md": SKILL.format(name="good", description="Use when testing.") + "[ref](references/a.md)\n",
        "home/skills/good/references/a.md": "# A\n",
        "modules/home/skills.nix": CATALOGUE,
    }
    files.update(overrides)
    return {k: v for k, v in files.items() if v is not None}


CASES = [
    (0, "accepts a valid repository", base()),
    (1, "rejects a name that differs from the directory", base(**{"home/skills/good/SKILL.md": SKILL.format(name="other", description="x")})),
    (1, "rejects a missing description", base(**{"home/skills/good/SKILL.md": SKILL.format(name="good", description="")})),
    (1, "rejects missing frontmatter", base(**{"home/skills/good/SKILL.md": "# Skill\n"})),
    (1, "rejects a broken relative link", base(**{"docs/a.md": "See [x](../home/skills/missing/SKILL.md).\n"})),
    (0, "ignores links in code fences and URLs", base(**{"docs/a.md": "```\n[x](nope.md)\n```\n[y](https://example.com)\n"})),
    (1, "rejects a skill directory missing from the catalogue", base(**{"home/skills/extra/SKILL.md": SKILL.format(name="extra", description="x")})),
    (1, "rejects a catalogue entry without a directory", base(**{"modules/home/skills.nix": CATALOGUE + '"x" = ../../home/skills/gone;\n'})),
]

failures = 0
for status, name, files in CASES:
    result = run(files)
    if result.returncode == status:
        print(f"ok   {name}")
    else:
        failures += 1
        print(f"FAIL {name}: expected exit {status}, got {result.returncode}\n{result.stdout}{result.stderr}", file=sys.stderr)
sys.exit(1 if failures else 0)
