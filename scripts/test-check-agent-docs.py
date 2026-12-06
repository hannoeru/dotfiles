#!/usr/bin/env python3

import os
import subprocess
import sys
import tempfile
from pathlib import Path

CHECK = Path(__file__).resolve().parent / "check-agent-docs.py"
ENV = {**os.environ, "GIT_CONFIG_GLOBAL": os.devnull, "GIT_CONFIG_NOSYSTEM": "1"}
CATALOGUE = '{\n  "Workflow/good" = ../../home/skills/good;\n}\n'


def skill(name="good", description="Use when testing."):
    return f"---\nname: {name}\ndescription: {description}\n---\n\n# Skill\n"


def run(files, untracked):
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory)
        for rel, content in {**files, **untracked}.items():
            (root / rel).parent.mkdir(parents=True, exist_ok=True)
            (root / rel).write_text(content)
        subprocess.run(["git", "-C", str(root), "init", "-q"], check=True, env=ENV)
        subprocess.run(["git", "-C", str(root), "add", "-f", "--", *files], check=True, env=ENV)
        return subprocess.run([sys.executable, "-I", str(CHECK), str(root)], capture_output=True, text=True, env=ENV)


def base(**overrides):
    files = {
        "home/skills/good/SKILL.md": skill() + "[ref](references/a.md) and [section](references/a.md#part)\n",
        "home/skills/good/references/a.md": "# A\n",
        "modules/home/skills.nix": CATALOGUE,
    }
    files.update(overrides)
    return {rel: content for rel, content in files.items() if content is not None}


CASES = [
    ("accepts a valid repository", base(), {}, None),
    ("rejects a name that differs from the directory", base(**{"home/skills/good/SKILL.md": skill(name="other")}), {}, "must equal the directory name"),
    ("rejects a name with capitals", base(**{"home/skills/Good/SKILL.md": skill(name="Good"), "modules/home/skills.nix": CATALOGUE.replace("good;", "good;\n  x = ../../home/skills/Good;")}), {}, "lowercase words joined by hyphens"),
    ("rejects a name over 64 characters", base(**{f"home/skills/{'a' * 65}/SKILL.md": skill(name="a" * 65), "modules/home/skills.nix": CATALOGUE + f"x = ../../home/skills/{'a' * 65};\n"}), {}, "at most 64 characters"),
    ("rejects a missing description", base(**{"home/skills/good/SKILL.md": skill(description="")}), {}, "1 to 1024 characters"),
    ("rejects a description over 1024 characters", base(**{"home/skills/good/SKILL.md": skill(description="x" * 1025)}), {}, "1 to 1024 characters"),
    ("rejects a block scalar description", base(**{"home/skills/good/SKILL.md": "---\nname: good\ndescription: >\n  Use when testing.\n---\n"}), {}, "not a YAML block scalar"),
    ("rejects missing frontmatter", base(**{"home/skills/good/SKILL.md": "# Skill\n"}), {}, "missing YAML frontmatter"),
    ("rejects frontmatter without a closing line", base(**{"home/skills/good/SKILL.md": "---\nname: good\ndescription: x\n# Skill\n"}), {}, "no closing '---' line"),
    ("checks skills under .agents/skills", base(**{".agents/skills/local/SKILL.md": skill(name="other")}), {}, ".agents/skills/local/SKILL.md: name 'other'"),
    ("does not treat a nested or prefixed SKILL.md as a skill", base(**{"home/skills/good/examples/demo/SKILL.md": "# Demo\n", "home/skills-old/x/SKILL.md": "# Old\n"}), {}, None),
    ("rejects a broken relative link", base(**{"docs/a.md": "See [x](../home/skills/missing/SKILL.md).\n"}), {}, "'../home/skills/missing/SKILL.md' is not a tracked file"),
    ("rejects a link to an untracked file", base(**{"docs/a.md": "See [x](new.md).\n"}), {"docs/new.md": "# New\n"}, "'new.md' is not a tracked file"),
    ("rejects a link with the wrong case", base(**{"docs/a.md": "See [x](A.md).\n", "docs/b.md": "# B\n"}), {}, "'A.md' is not a tracked file"),
    ("rejects a link outside the repository", base(**{"docs/a.md": "See [x](../../etc/hosts).\n"}), {}, "is outside the repository"),
    ("rejects a broken image link", base(**{"docs/a.md": "![shot](shot.png)\n"}), {}, "'shot.png' is not a tracked file"),
    ("rejects a broken reference definition", base(**{"docs/a.md": "See [x][r].\n\n[r]: missing.md\n"}), {}, "'missing.md' is not a tracked file"),
    ("rejects a broken link with a quoted title", base(**{"docs/a.md": "See [x](missing.md 'title').\n"}), {}, "'missing.md' is not a tracked file"),
    ("rejects a broken angle-bracket link", base(**{"docs/a.md": "See [x](<missing file.md>).\n"}), {}, "'missing file.md' is not a tracked file"),
    ("accepts links to tracked directories", base(**{"docs/a.md": "See [skills](../home/skills/good).\n"}), {}, None),
    ("ignores links in code fences, inline code, and URLs", base(**{"docs/a.md": "```\n[x](nope.md)\n```\n~~~\n[y](nope.md)\n~~~\nUse `[z](nope.md)`.\n[w](https://example.com)\n"}), {}, None),
    ("ignores Markdown under node_modules", base(**{"home/.pi/node_modules/x/README.md": "[x](nope.md)\n"}), {}, None),
    ("rejects a skill directory missing from the catalogue", base(**{"home/skills/extra/SKILL.md": skill(name="extra")}), {}, "home/skills/extra: not linked"),
    ("rejects a catalogue entry without a directory", base(**{"modules/home/skills.nix": CATALOGUE + '"x" = ../../home/skills/gone;\n'}), {}, "home/skills/gone does not exist"),
    ("rejects a catalogued directory without SKILL.md", base(**{"home/skills/empty/.keep": "", "modules/home/skills.nix": CATALOGUE + '"x" = ../../home/skills/empty;\n'}), {}, "home/skills/empty: has no SKILL.md"),
]

failures = 0
for name, files, untracked, message in CASES:
    result = run(files, untracked)
    expected = 0 if message is None else 1
    ok = result.returncode == expected and (message is None or message in result.stdout)
    if ok:
        print(f"ok   {name}")
    else:
        failures += 1
        print(f"FAIL {name}: expected exit {expected} with {message!r}, got {result.returncode}\n{result.stdout}{result.stderr}", file=sys.stderr)
sys.exit(1 if failures else 0)
