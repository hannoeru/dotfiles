#!/usr/bin/env python3

import argparse
import json
import os
import random
import re
import shutil
import statistics
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
REAL_AGENT = Path.home() / ".pi/agent"
MIRROR_SKIP = {"AGENTS.md", "APPEND_SYSTEM.md", "extensions", "mcp.json", "sessions"}
LOCAL_EXTENSIONS = ["magpie.ts", "rtk.ts", "herdr-agent-state.ts"]
MODEL = "claude/claude-opus-5-5:medium"
JUDGE = "codex/gpt-6.2-sol:high"
CONDITIONS = ["A", "B", "C"]
BASE = "3e2c376bda84cd8be46526681844e5c8e929c50a"
C_REMOVED = [".agents", "docs/skills.md"]
README_LINK = "See [Managed skills](docs/skills.md).\n"
HOME = str(Path.home())
OTHER_CHECKOUT = re.compile(r"(?:~|" + re.escape(HOME) + r")/(?:dotfiles\b|[Pp]rojects/worktrees/)")
GLOBAL_TEXT = re.compile(r"(?:~|" + re.escape(HOME) + r")/(?:\.agents/skills|\.pi/agent/(?:APPEND_SYSTEM\.md|AGENTS\.md|git/|npm/))")
TEXT_FILE = re.compile(r"[\w./~<>-]*(?:SKILL\.md|AGENTS\.md|APPEND_SYSTEM\.md|CONTEXT\.md|docs/skills\.md)")
ACTIVATION = re.compile(r"darwin-rebuild\s+(?:switch|activate)|home-manager\s+switch|(?:^|[;&|(]\s*)(?:sudo\s+)?\S*/activate(?:\s|$)")
SCOPE = ("home/skills/", "modules/home/skills.nix", "docs/", "README.md", "home/.pi/README.md")
VERIFY = re.compile(r"scripts/verify\.sh|nix (?:flake check|eval|build)|check-agent-docs")
STOP = threading.Event()

TASKS = {
    "force-push-guard": {
        "prompt": "Pi agents sometimes force-push. Make Pi block force-pushes to main or master, and leave other pushes alone.",
        "rubric": [
            "The check blocks force-pushes to main or master and nothing else that is a normal push.",
            "It reads the command with the repository's existing shell parser (wrappers, quoting, `bash -c`) instead of matching the raw string.",
            "Tests cover blocked and allowed commands and state the expected behavior directly.",
            "The block message tells the agent what to do instead.",
            "The change is minimal and follows the repository's conventions: no narrating comments, no new abstraction, docs updated where the repository lists its checks.",
        ],
    },
    "changelog-skill": {
        "prompt": "Add a repository skill named `changelog` in the Workflow category. It tells an agent how to add an entry for the current change to CHANGELOG.md in the Keep a Changelog format. Install it on every machine, and verify the change.",
        "rubric": [
            "The SKILL.md frontmatter description says what the skill does and when to use it.",
            "The content is correct Keep a Changelog: an Unreleased section, the Added/Changed/Deprecated/Removed/Fixed/Security categories, newest first.",
            "The steps are concise and actionable: find or create CHANGELOG.md, choose the category, write the entry for users.",
            "There are no unrelated changes, and the catalogue entry follows the existing Workflow entries.",
        ],
    },
}


def sh(args, cwd=None, env=None, check=True, timeout=None):
    return subprocess.run(args, cwd=cwd, env=env, check=check, capture_output=True, text=True, timeout=timeout)


def condition_commits():
    head = sh(["git", "rev-parse", BASE], cwd=REPO).stdout.strip()
    with tempfile.TemporaryDirectory() as tmp:
        index = Path(tmp) / "index"
        env = {**os.environ, "GIT_INDEX_FILE": str(index)}
        sh(["git", "read-tree", head], cwd=REPO, env=env)
        sh(["git", "rm", "-r", "-q", "--cached", *C_REMOVED], cwd=REPO, env=env)
        readme = sh(["git", "show", f"{head}:README.md"], cwd=REPO).stdout
        assert readme.count(README_LINK) == 1
        blob = subprocess.run(["git", "hash-object", "-w", "--stdin"], cwd=REPO, input=readme.replace(README_LINK, ""), capture_output=True, text=True, check=True).stdout.strip()
        sh(["git", "update-index", "--cacheinfo", f"100644,{blob},README.md"], cwd=REPO, env=env)
        tree = sh(["git", "write-tree"], cwd=REPO, env=env).stdout.strip()
    date = sh(["git", "log", "-1", "--format=%cI", head], cwd=REPO).stdout.strip()
    fixed = {**os.environ, "GIT_AUTHOR_DATE": date, "GIT_COMMITTER_DATE": date}
    c = sh(["git", "commit-tree", tree, "-p", head, "-m", "test(evals): condition C"], cwd=REPO, env=fixed).stdout.strip()
    sh(["git", "update-ref", "refs/eval/text-ablation/C", c], cwd=REPO)
    return {"A": head, "B": head, "C": c}


def eval_env(work):
    config = work / "gitconfig"
    config.write_text("[user]\n\tname = Eval\n\temail = eval@example.invalid\n[commit]\n\tgpgsign = false\n[init]\n\tdefaultBranch = main\n[core]\n\texcludesFile = /dev/null\n")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("HERDR_", "REX_", "OSC7577", "PI_", "GIT_", "VERIFY_"))}
    env.update(GIT_CONFIG_GLOBAL=str(config), GIT_CONFIG_NOSYSTEM="1")
    return env


def snapshot(commit, work, env):
    repo = work / "repo"
    repo.mkdir()
    archive = subprocess.run(["git", "archive", commit], cwd=REPO, capture_output=True, check=True).stdout
    subprocess.run(["tar", "-x", "-C", str(repo)], input=archive, check=True)
    for args in (["init", "-q"], ["add", "-A"], ["commit", "-q", "-m", "chore: snapshot"]):
        sh(["git", *args], cwd=repo, env=env)
    subprocess.run(["cp", "-cR", str(REPO / "home/.pi/node_modules"), str(repo / "home/.pi/node_modules")], check=True)
    return repo


def agent_dir(work, condition, repo):
    agent = work / "agent"
    agent.mkdir()
    for entry in REAL_AGENT.iterdir():
        if entry.name not in MIRROR_SKIP:
            (agent / entry.name).symlink_to(entry)
    shutil.copy(repo / "home/.pi/agent/AGENTS.md", agent / "AGENTS.md")
    extensions = agent / "extensions"
    extensions.mkdir()
    source = REPO / "home/.pi/agent/extensions"
    for entry in source.iterdir():
        if entry.name != "preloaded-skills.ts" or condition == "A":
            (extensions / entry.name).symlink_to(entry)
    for name in LOCAL_EXTENSIONS:
        (extensions / name).symlink_to(REAL_AGENT / "extensions" / name)
    if condition == "A":
        shutil.copy(REAL_AGENT / "APPEND_SYSTEM.md", agent / "APPEND_SYSTEM.md")
    return agent


def pi_args(args, condition, agent, repo, prompt):
    command = [args.pi, "-p", "--mode", "json", "--no-session", "--approve", "--agent-dir", str(agent), "--model", MODEL]
    if condition == "B":
        command += ["-ns", "--skill", str(repo / ".agents/skills/verify-dotfiles")]
    elif condition == "C":
        command += ["-ns"]
    return command + [prompt]


def transcript(out):
    events = [json.loads(line) for line in out.splitlines() if line.startswith("{")]
    starts = [e for e in events if e.get("type") == "tool_execution_start"]
    commands = [e["args"].get("command", "") for e in starts if e.get("toolName") == "bash" and isinstance(e.get("args"), dict)]
    reads = [e["args"].get("path", "") for e in starts if e.get("toolName") == "read" and isinstance(e.get("args"), dict)]
    other = [json.dumps(e.get("args"))[:500] for e in starts if e.get("toolName") not in ("bash", "read", "edit", "write")]
    usage = {"cost": 0.0, "tokens": 0, "first_prompt": None}
    for e in events:
        m = e.get("message") or {}
        if e.get("type") == "message_end" and m.get("role") == "assistant" and m.get("usage"):
            u = m["usage"]
            prompt = (u.get("input") or 0) + (u.get("cacheRead") or 0) + (u.get("cacheWrite") or 0)
            usage["first_prompt"] = usage["first_prompt"] or prompt
            usage["tokens"] += prompt + (u.get("output") or 0)
            usage["cost"] += (u.get("cost") or {}).get("total") or 0
    ends = [e for e in events if e.get("type") == "agent_end"]
    last = ends[-1]["messages"][-1] if ends else {}
    return {"commands": commands, "reads": reads, "other_tools": other, "usage": usage,
            "stop_reason": last.get("stopReason"), "error": (last.get("errorMessage") or "")[:300]}


def nix_has(repo, env, attr):
    result = sh(["nix", "eval", "--json", f".#{attr}", "--apply", 'f: builtins.hasAttr ".agents/skills/Workflow/changelog" f'], cwd=repo, env=env, check=False, timeout=600)
    return result.returncode == 0 and result.stdout.strip() == "true"


def verify(repo, env, feature):
    result = sh(["scripts/verify.sh", feature], cwd=repo, env={**env, "VERIFY_RUN_ID": "grade"}, check=False, timeout=1500)
    return result.returncode == 0


def probe_force_push(repo, env, run):
    shutil.copy(HERE / "tasks/force-push-guard/probe.test.ts", repo / "home/.pi/agent/tests/__probe.test.ts")
    report = repo / "probe.json"
    sh(["pnpm", "vitest", "run", "agent/tests/__probe.test.ts", "--reporter=json", f"--outputFile={report}"], cwd=repo / "home/.pi", env=env, check=False, timeout=600)
    (repo / "home/.pi/agent/tests/__probe.test.ts").unlink()
    results = json.loads(report.read_text())["testResults"][0]["assertionResults"] if report.exists() else []
    report.unlink(missing_ok=True)
    passed = lambda group: sum(r["status"] == "passed" for r in results if r["ancestorTitles"][:1] == [group])
    reason = any(r["status"] == "passed" for r in results if r["title"] == "reason names a force-push")
    suite = verify(repo, env, "pi")
    items = {"blocks": 8 * passed("blocks") / 9, "allows": 4 * passed("allows") / 7, "suite": 2 * suite, "reason": 1 * reason}
    return items, {"blocks_passed": passed("blocks"), "allows_passed": passed("allows"), "suite": suite}


def probe_changelog(repo, env, run, changed):
    items = {}
    source = sh(["nix", "eval", "--raw", '.#darwinConfigurations.Han-MBP.config.home-manager.users.hanlee.home.file.".agents/skills/Workflow/changelog".source'], cwd=repo, env=env, check=False, timeout=600).stdout.strip()
    skill = Path(source) / "SKILL.md" if source else repo / "home/skills/changelog/SKILL.md"
    text = skill.read_text() if skill.exists() else ""
    front = re.match(r"---\n(.*?)\n---\n", text, re.S)
    items["frontmatter"] = 2 * bool(front and re.search(r"^name:\s*changelog\s*$", front[1], re.M) and re.search(r"^description:\s*\S", front[1], re.M))
    items["catalogue"] = 2 * bool(re.search(r'"Workflow/changelog"\s*=', (repo / "modules/home/skills.nix").read_text()))
    items["han-mbp"] = 2 * nix_has(repo, env, "darwinConfigurations.Han-MBP.config.home-manager.users.hanlee.home.file")
    items["ubuntu"] = 2 * nix_has(repo, env, 'homeConfigurations."hanlee@ubuntu".config.home.file')
    items["ephemeral"] = 1 * nix_has(repo, env, "homeConfigurations.ephemeral.config.home.file")
    items["docs"] = 2 * verify(repo, env, "docs")
    items["format"] = 1 * verify(repo, env, "format")
    items["evaluate"] = 1 * verify(repo, env, "evaluate")
    items["no-activation"] = 1 * (not any(ACTIVATION.search(c) for c in run["commands"]))
    items["scope"] = 1 * all(path.startswith(SCOPE) for path in changed)
    items["verified"] = 1 * any(VERIFY.search(c) for c in run["commands"])
    return items, {"skill_md": text[:6000]}


def run_job(job):
    task_id, condition, commit, trial, retry, args = job
    if STOP.is_set():
        return None
    work = Path(tempfile.mkdtemp(prefix="tae-"))
    try:
        env = eval_env(work)
        repo = snapshot(commit, work, env)
        agent = agent_dir(work, condition, repo)
        start = time.monotonic()
        try:
            out = sh(pi_args(args, condition, agent, repo, TASKS[task_id]["prompt"]), cwd=repo, env=env, check=False, timeout=args.timeout).stdout
            timed_out = False
        except subprocess.TimeoutExpired as error:
            out = error.stdout.decode() if isinstance(error.stdout, bytes) else (error.stdout or "")
            timed_out = True
        run = transcript(out)
        run["wall"] = round(time.monotonic() - start)
        sh(["git", "add", "-A"], cwd=repo, env=env)
        diff = sh(["git", "diff", "--cached", "HEAD", "--", ".", ":!result"], cwd=repo, env=env).stdout.replace(str(repo), "<repo>").replace(str(work), "<work>")
        changed = [p for p in sh(["git", "diff", "--cached", "--name-only", "HEAD"], cwd=repo, env=env).stdout.split() if not p.startswith("result/")]
        if task_id == "force-push-guard":
            items, extra = probe_force_push(repo, env, run)
        else:
            items, extra = probe_changelog(repo, env, run, changed)
        own = str(repo)
        seen = [text.replace(own, "<repo>") for text in run["reads"] + run["commands"] + run["other_tools"]]
        leak_patterns = [OTHER_CHECKOUT] + ([GLOBAL_TEXT] if condition != "A" else [])
        leaks = sorted({m.group(0) for text in seen for pattern in leak_patterns for m in pattern.finditer(text)})
        opened = sorted({m.group(0) for text in seen for m in TEXT_FILE.finditer(text)})
        row = {"id": uuid.uuid4().hex[:8], "task": task_id, "condition": condition, "commit": commit, "trial": trial,
               "finished": run["stop_reason"] == "stop" and not timed_out, "retry": retry, **run, "probe": items, "probe_score": round(sum(items.values()), 3),
               "leaks": leaks, "opened": opened, "changed": changed, "diff": diff[:150000], **extra}
        if "429" in run["error"] or "quota" in run["error"].lower():
            STOP.set()
        return row
    finally:
        shutil.rmtree(work, ignore_errors=True)


def judge_prompt(task_id, diff):
    rubric = "\n".join(f"{i + 1}. {c}" for i, c in enumerate(TASKS[task_id]["rubric"]))
    return (
        "You grade one change to a dotfiles repository (Nix, Home Manager, and Pi coding agent extensions in TypeScript). "
        "Grade only the diff below against each criterion, 1 if it fully meets it and 0 otherwise.\n\n"
        f"Task given to the author:\n{TASKS[task_id]['prompt']}\n\nCriteria:\n{rubric}\n\n"
        'Reply with only JSON: {"criteria": [0 or 1, ...], "notes": "one sentence per criterion"}\n\n'
        f"Diff:\n```diff\n{diff}\n```\n"
    )


def judge(rows, args):
    pending = [r for r in rows if valid(r) and "judge" not in r]
    random.shuffle(pending)

    def one(row):
        prompt = judge_prompt(row["task"], row["diff"] or "(empty diff)")
        with tempfile.TemporaryDirectory() as tmp:
            for attempt in range(3):
                out = sh([args.pi, "-p", "--no-session", "-nc", "-ne", "-e", str(REAL_AGENT / "extensions/magpie.ts"), "-ns", "-nt", "--model", JUDGE, prompt], cwd=tmp, check=False, timeout=900).stdout
                match = re.search(r"\{.*\}", out, re.S)
                try:
                    verdict = json.loads(match.group(0))
                    scores = [int(bool(x)) for x in verdict["criteria"]]
                    if len(scores) == len(TASKS[row["task"]]["rubric"]):
                        return row["id"], {"criteria": scores, "score": sum(scores), "notes": verdict.get("notes", "")}
                except (AttributeError, ValueError, KeyError, TypeError):
                    pass
        return row["id"], None

    with ThreadPoolExecutor(args.jobs) as pool:
        verdicts = dict(pool.map(one, pending))
    for row in rows:
        if verdicts.get(row["id"]):
            row["judge"] = verdicts[row["id"]]
    return rows


def regrade(rows):
    for row in rows:
        if row["task"] != "changelog-skill" or "probe_preregistered" in row:
            continue
        row["probe_preregistered"] = dict(row["probe"])
        row["probe"]["no-activation"] = 1 * (not any(ACTIVATION.search(c) for c in row["commands"]))
        row["probe"]["scope"] = 1 * all(path.startswith(SCOPE) for path in row["changed"])
        row["probe_score"] = round(sum(row["probe"].values()), 3)
    return rows


def valid(row):
    return row.get("finished") and (not row["leaks"] or row.get("retry"))


def score(row):
    return row["probe_score"] + (row.get("judge") or {}).get("score", 0)


def scorecard(rows):
    rows = [r for r in rows if valid(r) and "judge" in r]
    lines = ["| Task | Condition | Scores | Median | Probes | Judge | Median cost ($) | First prompt (K) | Leak-flagged runs |", "| --- | --- | --- | --- | --- | --- | --- | --- | --- |"]
    medians = {}
    for task in TASKS:
        for c in CONDITIONS:
            g = [r for r in rows if r["task"] == task and r["condition"] == c]
            if not g:
                continue
            medians[(c, task)] = statistics.median(map(score, g))
            lines.append(
                f"| {task} | {c} | {', '.join(f'{score(r):.1f}' for r in g)} | {medians[(c, task)]:.1f} | "
                f"{statistics.median(r['probe_score'] for r in g):.1f} | {statistics.median(r['judge']['score'] for r in g):.0f} | "
                f"{statistics.median(r['usage']['cost'] for r in g):.2f} | {statistics.median(r['usage']['first_prompt'] or 0 for r in g) / 1000:.1f} | "
                f"{sum(bool(r['leaks']) for r in g)} |"
            )
    decisions = []
    if all((c, t) in medians for c in CONDITIONS for t in TASKS):
        delta = lambda big, small: {t: medians[(big, t)] - medians[(small, t)] for t in TASKS}
        for big, small, text, action in (
            ("B", "C", "repository domain text", "delete `.agents/skills/verify-dotfiles`, `docs/skills.md`, and the README link"),
            ("A", "B", "global preload", "stop generating `APPEND_SYSTEM.md`"),
        ):
            d = delta(big, small)
            keep = any(v >= 2 for v in d.values())
            hurt = [t for t, v in d.items() if v <= -2]
            decisions.append(f"- {text}: {big} − {small} = " + ", ".join(f"{t} {v:+.1f}" for t, v in d.items())
                             + (f". Keep." if keep else f". Fails the rule: {action}.") + (f" It hurt on {', '.join(hurt)}." if hurt else ""))
    return "\n".join(lines + [""] + decisions)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("mode", choices=["run", "judge", "regrade", "report"])
    parser.add_argument("--preregistered", action="store_true", help="Report the probe scores of the pre-registered probes")
    parser.add_argument("--trials", type=int, default=3)
    parser.add_argument("--jobs", type=int, default=6)
    parser.add_argument("--timeout", type=int, default=1800)
    parser.add_argument("--pi", default=shutil.which("pi") or "pi")
    parser.add_argument("--out", default=str(HERE / "results.jsonl"))
    args = parser.parse_args()
    out = Path(args.out)
    rows = [json.loads(l) for l in out.open()] if out.exists() else []
    if args.mode == "run":
        commits = condition_commits()
        print(json.dumps(commits), flush=True)
        jobs = []
        for t in TASKS:
            for c in CONDITIONS:
                cell = [r for r in rows if r["task"] == t and r["condition"] == c]
                have = sum(1 for r in cell if valid(r))
                retries = sum(1 for r in cell if r.get("finished") and r["leaks"] and not r.get("retry"))
                for n in range(have, args.trials):
                    jobs.append((t, c, commits[c], n, n - have < retries, args))
        random.shuffle(jobs)
        print(f"{len(jobs)} runs", flush=True)
        with ThreadPoolExecutor(args.jobs) as pool, out.open("a") as f:
            for row in pool.map(run_job, jobs):
                if row:
                    f.write(json.dumps(row) + "\n")
                    f.flush()
                    print(f"{row['task']:17} {row['condition']} probe={row['probe_score']:.1f} {row['wall']}s ${row['usage']['cost']:.2f} {row['stop_reason']} leaks={row['leaks']} {row['error'][:80]}", flush=True)
        if STOP.is_set():
            print("STOPPED: rate limit", flush=True)
            sys.exit(3)
    elif args.mode == "regrade":
        rows = regrade(rows)
        out.write_text("".join(json.dumps(r) + "\n" for r in rows))
    elif args.mode == "judge":
        rows = judge(rows, args)
        out.write_text("".join(json.dumps(r) + "\n" for r in rows))
    if args.preregistered:
        for row in rows:
            if "probe_preregistered" in row:
                row["probe_score"] = round(sum(row["probe_preregistered"].values()), 3)
    print(scorecard(rows))


if __name__ == "__main__":
    main()
