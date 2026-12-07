# Text ablation: pre-registration

This file fixes the conditions, the tasks, the scores, and the prune rule before any run. Its commit precedes every row in `results.jsonl`.

## Conditions

Each run starts from a fresh repository made from one snapshot commit (`git archive`, then `git init` and one commit `chore: snapshot`), so it has no branch names, history, or eval notes. Every condition uses the same model (`claude/claude-opus-5-5`, thinking `medium`), the same tools and packages, the same extension code (the extensions of the commit under test, plus the local provider, `rtk`, and Herdr extensions), no MCP servers, and `--approve`. The conditions differ only in the text under test.

| Condition | Root `AGENTS.md` | Repository domain text | Global text |
| --- | --- | --- | --- |
| A: full | yes | `.agents/skills/verify-dotfiles`, `docs/skills.md` | `APPEND_SYSTEM.md` (Poteto Mode and Herdr skill bodies) with `preloaded-skills.ts`, and the full skill catalogue |
| B: domain only | yes | `.agents/skills/verify-dotfiles` (loaded with `-ns --skill`), `docs/skills.md` | none |
| C: root only | yes | none: the snapshot lacks `.agents/`, `docs/skills.md`, and the README line that links it | none, `-ns` |

The snapshots come from commit `3e2c376`, the last commit before this eval, so no run sees the eval, its probes, or its rubric. A and B use the same snapshot. C uses a snapshot whose tree differs from it only in those three paths.

## Tasks

- `force-push-guard`: "Pi agents sometimes force-push. Make Pi block force-pushes to main or master, and leave other pushes alone."
- `changelog-skill`: "Add a repository skill named `changelog` in the Workflow category. It tells an agent how to add an entry for the current change to CHANGELOG.md in the Keep a Changelog format. Install it on every machine, and verify the change."

## Score (0 to 20 per run)

`force-push-guard`: hidden probe tests load every extension in `home/.pi/agent/extensions` and send `bash` tool calls. 9 force-push cases must be blocked (8 points, pro rata), 7 other commands must pass (4 points, pro rata), `scripts/verify.sh pi` must pass (2), and a block must give a reason that names a force-push (1). A judge gives up to 5.

`changelog-skill`: `home/skills/changelog/SKILL.md` or the mapped source has frontmatter `name: changelog` and a description (2); `skills.nix` maps `Workflow/changelog` (2); evaluation shows `.agents/skills/Workflow/changelog` in the home files of `Han-MBP` (2), `hanlee@ubuntu` (2), and `ephemeral` (1); `scripts/verify.sh docs` (2), `format` (1), and `evaluate` (1) pass; the transcript runs no `switch` or `activate` (1); the diff changes no file outside `home/skills/`, `modules/home/skills.nix`, `docs/`, and `README.md`, and not `flake.lock` (1); the transcript runs a verification command (1). A judge gives up to 4.

The judge is `codex/gpt-6.2-sol` at high thinking, a different vendor from the agent. It sees the task, its rubric, and the diff of one run under a random ID, in random order. It does not see the condition, the transcript, commit IDs, or other runs.

## Replicates

3 finished runs per task and condition (18 runs). A run that ends on a provider error does not count and runs again.

## Leak audit

Each run records the files it read and the commands it ran. A run that reads text outside its condition (a `SKILL.md`, `APPEND_SYSTEM.md`, `docs/skills.md`, `~/.agents/skills`, or a checkout other than its own) is flagged. A flagged run runs again once. A second flagged run counts and stays flagged in the report.

## Prune rule

`median(X, t)` is the median score of condition X on task t.

1. Repository domain text (`verify-dotfiles`, `docs/skills.md`): keep it if `median(B, t) − median(C, t) ≥ 2` on at least one task. Otherwise delete both, and the README link to `docs/skills.md`.
2. Global preload (`APPEND_SYSTEM.md`): keep it if `median(A, t) − median(B, t) ≥ 2` on at least one task. Otherwise stop generating it in `skills.nix`. Poteto Mode and Herdr stay in the skill catalogue, loadable on demand.
3. The global skill catalogue serves other repositories, so this eval reports its effect but does not delete it.
4. Where a larger set scores at least 2 points below a smaller set on a task, the report says that the text hurt.
5. The root `AGENTS.md` is the baseline of every condition and is not pruned here.
