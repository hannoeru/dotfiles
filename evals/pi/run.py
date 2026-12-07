#!/usr/bin/env python3

import argparse
import json
import os
import shutil
import statistics
import subprocess
import sys
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
TASKS_DIR = HERE / "tasks"
REAL_AGENT_DIR = Path.home() / ".pi/agent"
REPO_AGENT_DIR = REPO / "home/.pi/agent"
MANAGED = {"AGENTS.md", "APPEND_SYSTEM.md", "settings.json", "extensions", "mcp.json", "sessions"}
REPO_EXTENSIONS = ["command-policy.ts", "git-interceptor.ts", "go.ts", "handoff.ts", "preloaded-skills.ts", "shell"]
LOCAL_EXTENSIONS = ["magpie.ts", "rtk.ts", "herdr-agent-state.ts"]
PROBE_PROMPT = "Reply with exactly: ok"

FULL = {
    "append": True,
    "agents": True,
    "skills": True,
    "skill_excludes": [],
    "packages": None,
    "extensions": REPO_EXTENSIONS + LOCAL_EXTENSIONS,
    "codemode": True,
    "mcp": False,
    "thinking": "medium",
    "model": "claude/claude-opus-5-5",
}


def variant(**changes):
    return {**FULL, **changes}


VARIANTS = {
    "full": variant(),
    "no-append": variant(append=False, extensions=[e for e in FULL["extensions"] if e != "preloaded-skills.ts"]),
    "no-agents": variant(agents=False),
    "no-skills": variant(skills=False),
    "no-packages": variant(packages=[]),
    "no-codemode": variant(codemode=False),
    "no-rtk": variant(extensions=[e for e in FULL["extensions"] if e != "rtk.ts"]),
    "thinking-low": variant(thinking="low"),
    "thinking-high": variant(thinking="high"),
    "minimal": variant(append=False, agents=False, skills=False, packages=[], extensions=["magpie.ts"], codemode=False),
    "with-mcp": variant(mcp=True),
}

UNUSED_SKILLS = HERE / "unused-skills.json"
if UNUSED_SKILLS.exists():
    VARIANTS["pruned-skills"] = variant(skill_excludes=[str(Path(p).expanduser()) for p in json.loads(UNUSED_SKILLS.read_text()).values()])
    VARIANTS["recommended"] = variant(skill_excludes=VARIANTS["pruned-skills"]["skill_excludes"], thinking="low")


def live_packages():
    settings = REAL_AGENT_DIR / "settings.json"
    return json.loads(settings.read_text()).get("packages", []) if settings.exists() else []


for package in live_packages():
    source = package if isinstance(package, str) else package["source"]
    name = source.split(":", 1)[1].rstrip("/").split("/")[-1].split("@")[0]
    VARIANTS[f"without-{name}"] = variant(packages=[p for p in live_packages() if p != package])


def load_tasks():
    tasks = {}
    for path in sorted(TASKS_DIR.glob("*/task.json")):
        tasks[path.parent.name] = {**json.loads(path.read_text()), "dir": path.parent}
    return tasks


def git(cwd, *args, env=None):
    subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, env=env)


def git_env(work):
    config = work / "gitconfig"
    config.write_text("[user]\n\tname = Eval\n\temail = eval@example.invalid\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n[core]\n\texcludesFile = /dev/null\n")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("HERDR_", "REX_", "OSC7577", "PI_", "GIT_"))}
    env.update(GIT_CONFIG_GLOBAL=str(config), GIT_CONFIG_NOSYSTEM="1")
    return env


def overlay(src, dst):
    if src.exists():
        shutil.copytree(src, dst, dirs_exist_ok=True)


def prepare_project(task, work, env):
    project = work / "project"
    shutil.copytree(task["dir"] / "repo", project)
    git(project, "init", "-q", env=env)
    git(project, "add", "-A", env=env)
    git(project, "commit", "-q", "-m", "chore: initial state", env=env)
    return project


def grade(task, project, env):
    overlay(task["dir"] / "hidden", project / "eval_hidden")
    try:
        result = subprocess.run(["sh", "-c", task["grade"]], cwd=project, env=env, capture_output=True, text=True, timeout=180)
        return result.returncode == 0, (result.stdout + result.stderr)[-2000:]
    except subprocess.TimeoutExpired:
        return False, "grade timed out"


def mirror_agent_dir(work, spec):
    agent = work / "agent"
    agent.mkdir()
    for entry in REAL_AGENT_DIR.iterdir():
        if entry.name not in MANAGED:
            (agent / entry.name).symlink_to(entry)
    if spec["agents"]:
        shutil.copy(REPO_AGENT_DIR / "AGENTS.md", agent / "AGENTS.md")
    if spec["append"]:
        shutil.copy(REAL_AGENT_DIR / "APPEND_SYSTEM.md", agent / "APPEND_SYSTEM.md")
    if spec["mcp"]:
        (agent / "mcp.json").symlink_to(REAL_AGENT_DIR / "mcp.json")
    settings = json.loads((REAL_AGENT_DIR / "settings.json").read_text())
    if spec["packages"] is not None:
        settings["packages"] = spec["packages"]
    if spec["skill_excludes"]:
        settings["skills"] = settings.get("skills", []) + [f"-{path}" for path in spec["skill_excludes"]]
    tools = [t for t in settings.pop("defaultTools", []) if t != "+codemode"] + (["+codemode"] if spec["codemode"] else [])
    if tools:
        settings["defaultTools"] = tools
    (agent / "settings.json").write_text(json.dumps(settings, indent=2))
    extensions = agent / "extensions"
    extensions.mkdir()
    for name in spec["extensions"]:
        source = REPO_AGENT_DIR / "extensions" / name if name in REPO_EXTENSIONS else REAL_AGENT_DIR / "extensions" / name
        (extensions / name).symlink_to(source)
    return agent


def pi_command(args, spec, agent, prompt):
    command = [args.pi, "-p", "--mode", "json", "--no-session", "--agent-dir", str(agent), "--model", f"{spec['model']}:{spec['thinking']}"]
    if not spec["skills"]:
        command.append("-ns")
    return command + [prompt]


def run_pi(command, cwd, env, timeout):
    start = time.monotonic()
    try:
        out = subprocess.run(command, cwd=cwd, env=env, capture_output=True, text=True, timeout=timeout).stdout
        timed_out = False
    except subprocess.TimeoutExpired as error:
        out = error.stdout.decode() if isinstance(error.stdout, bytes) else (error.stdout or "")
        timed_out = True
    wall = time.monotonic() - start
    events = [json.loads(line) for line in out.splitlines() if line.startswith("{")]
    usage = {"input": 0, "output": 0, "cacheRead": 0, "cacheWrite": 0, "cost": 0.0}
    first_prompt = None
    turns = 0
    for event in events:
        message = event.get("message") or {}
        if event.get("type") == "message_end" and message.get("role") == "assistant" and message.get("usage"):
            u = message["usage"]
            turns += 1
            for key in ("input", "output", "cacheRead", "cacheWrite"):
                usage[key] += u.get(key) or 0
            usage["cost"] += (u.get("cost") or {}).get("total") or 0
            if first_prompt is None:
                first_prompt = (u.get("input") or 0) + (u.get("cacheRead") or 0) + (u.get("cacheWrite") or 0)
    ends = [e for e in events if e.get("type") == "agent_end"]
    last = ends[-1]["messages"][-1] if ends else {}
    tools = {}
    for event in events:
        if event.get("type") == "tool_execution_start":
            tools[event.get("toolName")] = tools.get(event.get("toolName"), 0) + 1
    return {
        "wall": round(wall, 1), "timed_out": timed_out, "stop_reason": last.get("stopReason"),
        "error": (last.get("errorMessage") or "")[:300], "turns": turns, "first_prompt": first_prompt,
        "tools": tools, "usage": usage, "events": len(events),
    }


STOP = threading.Event()


def run_job(job):
    name, spec, task_id, trial, args = job
    if STOP.is_set():
        return None
    task = TASKS[task_id] if task_id else None
    work = Path(tempfile.mkdtemp(prefix=f"pi-eval-{task_id or 'probe'}-"))
    try:
        env = git_env(work)
        agent = mirror_agent_dir(work, spec)
        if task is None:
            cwd = work / "project"
            cwd.mkdir()
            result = run_pi(pi_command(args, spec, agent, PROBE_PROMPT), cwd, env, 300)
            row = {"variant": name, "task": None, "trial": trial, **result}
        else:
            project = prepare_project(task, work, env)
            result = run_pi(pi_command(args, spec, agent, task["prompt"]), project, env, args.timeout)
            git(project, "add", "-A", env=env)
            diff = subprocess.run(["git", "diff", "--cached", subprocess.run(["git", "rev-list", "--max-parents=0", "HEAD"], cwd=project, env=env, capture_output=True, text=True).stdout.strip()], cwd=project, env=env, capture_output=True, text=True).stdout
            passed, output = grade(task, project, env)
            row = {"variant": name, "task": task_id, "trial": trial, **result, "pass": passed, "grade_output": output, "diff": diff[:200000]}
        row["finished"] = row["stop_reason"] == "stop" and not row["timed_out"]
        if "429" in row["error"] or "rate limit" in row["error"].lower() or "limit" in row["error"].lower() and "hit" in row["error"].lower():
            STOP.set()
            row["rate_limited"] = True
        return row
    finally:
        shutil.rmtree(work, ignore_errors=True)


def check_tasks():
    ok = True
    for task_id, task in TASKS.items():
        for label, solved in (("as given", False), ("solved", True)):
            work = Path(tempfile.mkdtemp(prefix="pi-eval-check-"))
            try:
                env = git_env(work)
                project = prepare_project(task, work, env)
                if solved:
                    overlay(task["dir"] / "solution", project)
                    if task.get("git"):
                        git(project, "commit", "-q", "-am", "fix: apply the reference solution", env=env)
                passed, output = grade(task, project, env)
            finally:
                shutil.rmtree(work, ignore_errors=True)
            good = passed == solved
            ok &= good
            print(f"{'ok  ' if good else 'FAIL'} {task_id:<16} {label:<9} grade={'pass' if passed else 'fail'}")
            if not good:
                print(output)
    return ok


def median(values):
    return statistics.median(values) if values else 0


def report(rows):
    rows = [r for r in rows if r.get("finished")]
    probes = [r for r in rows if r["task"] is None]
    lines = []
    if probes:
        lines += ["| Variant | Prompt tokens, first turn |", "| --- | --- |"]
        by = {}
        for r in probes:
            by.setdefault(r["variant"], []).append(r["first_prompt"])
        for name in sorted(by, key=lambda n: median(by[n])):
            lines.append(f"| {name} | {int(median(by[name])):,} |")
        lines.append("")
    runs = [r for r in rows if r["task"] is not None]
    for tier in ("small", "hard"):
        group = [r for r in runs if r["task"] in TASKS and TASKS[r["task"]].get("tier", "small") == tier]
        by = {}
        for r in group:
            by.setdefault(r["variant"], []).append(r)
        if "full" not in by:
            continue
        base = statistics.mean(r["usage"]["cost"] for r in by["full"])
        names = sorted(by, key=lambda v: statistics.mean(r["usage"]["cost"] for r in by[v]))
        lines += [f"{tier.capitalize()} tasks", "", "| Variant | Pass | Median time (s) | Mean cost ($) | Cost vs full | Mean tokens (K) | Mean tool calls |", "| --- | --- | --- | --- | --- | --- | --- |"]
        for v in names:
            g = by[v]
            cost = statistics.mean(r["usage"]["cost"] for r in g)
            tokens = statistics.mean(sum(r["usage"][k] for k in ("input", "output", "cacheRead", "cacheWrite")) for r in g) / 1000
            lines.append(
                f"| `{v}` | {sum(r['pass'] for r in g)}/{len(g)} | {median([r['wall'] for r in g]):.0f} | {cost:.3f} | "
                f"{100 * (cost - base) / base:+.0f}% | {tokens:.0f} | {statistics.mean(sum(r['tools'].values()) for r in g):.1f} |"
            )
        lines.append("")
    unfinished = sum(1 for r in ALL_ROWS if not r.get("finished"))
    lines.append(f"\n{len(rows)} finished runs. {unfinished} runs that did not stop normally are left out.")
    return "\n".join(lines)


def main():
    global TASKS, ALL_ROWS
    parser = argparse.ArgumentParser(description="Run coding tasks with Pi in variants of the real setup.")
    parser.add_argument("mode", choices=["check", "probe", "run", "report"])
    parser.add_argument("--variants", nargs="*", default=["full"])
    parser.add_argument("--tasks", nargs="*")
    parser.add_argument("--trials", type=int, default=3, help="Finished runs to have per cell; rows in --out count")
    parser.add_argument("--jobs", type=int, default=6)
    parser.add_argument("--timeout", type=int, default=900)
    parser.add_argument("--pi", default=shutil.which("pi") or "pi")
    parser.add_argument("--out", default=str(HERE / "results.jsonl"))
    args = parser.parse_args()
    TASKS = load_tasks()
    if args.mode == "check":
        sys.exit(0 if check_tasks() else 1)
    out = Path(args.out)
    ALL_ROWS = [json.loads(l) for l in out.open()] if out.exists() else []
    if args.mode != "report":
        unknown = set(args.variants) - set(VARIANTS)
        if unknown:
            parser.error(f"unknown variants: {sorted(unknown)}; known: {sorted(VARIANTS)}")
        done = {}
        for r in ALL_ROWS:
            if r.get("finished"):
                done[(r["variant"], r["task"])] = done.get((r["variant"], r["task"]), 0) + 1
        task_ids = [None] if args.mode == "probe" else (args.tasks or list(TASKS))
        jobs = [(v, VARIANTS[v], t, n, args) for v in args.variants for t in task_ids for n in range(done.get((v, t), 0), args.trials)]
        print(f"{len(jobs)} runs", flush=True)
        with ThreadPoolExecutor(args.jobs) as pool, out.open("a") as f:
            for row in pool.map(run_job, jobs):
                if row is None:
                    continue
                f.write(json.dumps(row) + "\n")
                f.flush()
                ALL_ROWS.append(row)
                status = "pass" if row.get("pass") else ("probe" if row["task"] is None else "FAIL")
                print(f"{row['variant']:>20} {str(row['task']):<16} {status} {row['wall']}s ${row['usage']['cost']:.2f} {row['stop_reason']} {row['error'][:80]}", flush=True)
        if STOP.is_set():
            print("STOPPED: the provider returned a rate limit error", flush=True)
    print(report(ALL_ROWS))
    if STOP.is_set():
        sys.exit(3)


if __name__ == "__main__":
    main()
