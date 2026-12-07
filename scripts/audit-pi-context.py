#!/usr/bin/env python3
"""Measure the fixed prompt that Pi sends, and what sessions use, from Pi session logs.

usage: audit-pi-context.py [--sessions DIR] [--since YYYY-MM-DD] [--json]
"""

import argparse
import json
import re
import statistics
import sys
from collections import Counter
from pathlib import Path

SKILL_NAME = re.compile(r"<skill>.*?<name>(.*?)</name>", re.S)
SKILL_ITEM = re.compile(r"<skill>.*?</skill>", re.S)
SKILL_USE = re.compile(r'<skill name="([^"]+)"|/([A-Za-z0-9_.-]+)/SKILL\.md')


def read_session(path):
    """Returns (start timestamp, events) or None for a file that is not a session log."""
    events = []
    with path.open(encoding="utf-8") as lines:
        for line in lines:
            try:
                events.append(json.loads(line))
            except json.JSONDecodeError:
                continue
    if not events or events[0].get("type") != "session":
        return None
    return events[0]["timestamp"], events


def audit(sessions_dir, since):
    first_turn, sections = [], None
    turns, cost, skills, tools, used_skills = 0, 0.0, [], Counter(), Counter()
    latest = ""
    count = 0
    for path in sorted(Path(sessions_dir).glob("*/*.jsonl")):
        session = read_session(path)
        if session is None or session[0] < since:
            continue
        started, events = session
        count += 1
        seen_first, used = False, set()
        for event in events:
            if event.get("type") != "message":
                continue
            message = event["message"]
            role = message.get("role")
            if role == "system" and message.get("sections") and started >= latest:
                latest = started
                sections = {k: len(v if isinstance(v, str) else json.dumps(v)) for k, v in message["sections"].items()}
                listing = message["sections"].get("skills", "")
                skills = [(m.group(1), len(item)) for item in SKILL_ITEM.findall(listing) for m in [SKILL_NAME.search(item)]]
            content = message.get("content")
            text = json.dumps(content) if role in ("user", "assistant") else ""
            used.update(a or b for a, b in SKILL_USE.findall(text))
            if role == "assistant":
                for part in content or []:
                    if part.get("type") == "toolCall":
                        tools[part["name"]] += 1
                usage = message.get("usage")
                if usage:
                    turns += 1
                    cost += usage.get("cost", {}).get("total", 0)
                    if not seen_first:
                        seen_first = True
                        first_turn.append(usage.get("input", 0) + usage.get("cacheRead", 0) + usage.get("cacheWrite", 0))
        used_skills.update(used)
    return {
        "since": since,
        "sessions": count,
        "turns": turns,
        "cost": round(cost, 2),
        "first_turn_tokens_median": int(statistics.median(first_turn)) if first_turn else 0,
        "system_sections_chars": sections or {},
        "listed_skills": [{"name": n, "chars": c, "sessions_used": used_skills[n]} for n, c in sorted(skills, key=lambda s: used_skills[s[0]])],
        "tool_calls": dict(tools.most_common()),
    }


def render(report):
    out = [
        f"since {report['since']}: {report['sessions']} sessions, {report['turns']} turns, ${report['cost']}",
        f"median first-turn prompt: {report['first_turn_tokens_median']} tokens",
        "",
        "system prompt sections (latest session), chars:",
    ]
    sections = report["system_sections_chars"]
    out += [f"  {v:>7}  {k}" for k, v in sorted(sections.items(), key=lambda kv: -kv[1])]
    out.append(f"  {sum(sections.values()):>7}  total")
    out += ["", "listed skills, by sessions that used them:"]
    out += [f"  {s['sessions_used']:>4} uses  {s['chars']:>5} chars  {s['name']}" for s in report["listed_skills"]]
    out += ["", "tool calls:"]
    out += [f"  {v:>7}  {k}" for k, v in report["tool_calls"].items()]
    return "\n".join(out)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--sessions", default=str(Path.home() / ".pi/agent/sessions"))
    parser.add_argument("--since", default="0000-00-00")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    if not Path(args.sessions).is_dir():
        sys.exit(f"no session directory: {args.sessions}")
    report = audit(args.sessions, args.since)
    print(json.dumps(report, indent=2) if args.json else render(report))


if __name__ == "__main__":
    main()
