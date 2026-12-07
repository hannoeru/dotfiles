#!/usr/bin/env python3

import json
import subprocess
import sys
import tempfile
from pathlib import Path

AUDIT = Path(__file__).resolve().parent / "audit-pi-context.py"
LISTING = "<skill>\n<name>used</name>\n</skill>\n<skill>\n<name>unused</name>\n</skill>"


def session(started, first_turn_tokens, extra_sections=""):
    events = [
        {"type": "session", "timestamp": started},
        {"type": "message", "message": {"role": "system", "sections": {"skills": LISTING, "preloaded_skills": "x" * 10 + extra_sections}}},
        {"type": "message", "message": {"role": "user", "content": [{"type": "text", "text": '<skill name="used" location="/s/used/SKILL.md">'}]}},
        {
            "type": "message",
            "message": {
                "role": "assistant",
                "content": [{"type": "toolCall", "name": "read", "arguments": {"path": "/s/used/SKILL.md"}}],
                "usage": {"input": 1, "cacheRead": first_turn_tokens - 1, "cacheWrite": 0, "cost": {"total": 0.5}},
            },
        },
        {
            "type": "message",
            "message": {"role": "assistant", "content": [{"type": "toolCall", "name": "bash", "arguments": {}}], "usage": {"input": 99999, "cost": {"total": 0.25}}},
        },
    ]
    return "\n".join(json.dumps(e) for e in events) + "\n"


def run(files, *args):
    with tempfile.TemporaryDirectory() as directory:
        for rel, content in files.items():
            (Path(directory) / rel).parent.mkdir(parents=True, exist_ok=True)
            (Path(directory) / rel).write_text(content)
        result = subprocess.run([sys.executable, "-I", str(AUDIT), "--sessions", directory, "--json", *args], capture_output=True, text=True)
        assert result.returncode == 0, result.stderr
        return json.loads(result.stdout)


failures = 0


def expect(name, actual, wanted):
    global failures
    if actual == wanted:
        print(f"ok   {name}")
    else:
        print(f"FAIL {name}: got {actual!r}, expected {wanted!r}", file=sys.stderr)
        failures += 1


files = {
    "a/old.jsonl": session("2026-01-01T00:00:00Z", 1000),
    "a/new.jsonl": session("2026-06-01T00:00:00Z", 3000, extra_sections="y" * 5),
    "b/mid.jsonl": session("2026-03-01T00:00:00Z", 2000),
    "b/not-a-session.jsonl": '{"type": "message"}\nnot json\n',
}
report = run(files)
expect("counts only session logs", report["sessions"], 3)
expect("counts every assistant turn with usage", report["turns"], 6)
expect("sums the session cost", report["cost"], 2.25)
expect("takes the median of the first turn only", report["first_turn_tokens_median"], 2000)
expect("measures the sections of the latest session", report["system_sections_chars"]["preloaded_skills"], 15)
expect("counts sessions that used each listed skill", {s["name"]: s["sessions_used"] for s in report["listed_skills"]}, {"used": 3, "unused": 0})
expect("lists the least used skills first", report["listed_skills"][0]["name"], "unused")
expect("counts tool calls", report["tool_calls"], {"read": 3, "bash": 3})

report = run(files, "--since", "2026-02-01")
expect("skips sessions before --since", report["sessions"], 2)
expect("takes the median inside the window", report["first_turn_tokens_median"], 2500)

sys.exit(1 if failures else 0)
