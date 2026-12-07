# Text ablation

This eval tests if the agent text in this repository changes the result of real repository tasks. [PREREGISTRATION.md](PREREGISTRATION.md) gives the conditions, tasks, scores, and prune rule. Its commit (`be10718`) comes before every row in `results.jsonl`.

```sh
python3 -I evals/text-ablation/run.py run --pi "$(mise which pi)" --trials 3 --jobs 6
python3 -I evals/text-ablation/run.py regrade
python3 -I evals/text-ablation/run.py judge --pi "$(mise which pi)"
python3 -I evals/text-ablation/run.py report [--preregistered]
```

## Scope

This repository has no repository-level `AGENTS.md`. The "root `AGENTS.md`" in the pre-registration is `home/.pi/agent/AGENTS.md`, the global setup that Pi loads in every repository. Every condition has it, so this eval does not test it. The only repository-level text under test is `verify-dotfiles` and `docs/skills.md`.

## Scorecard

18 finished runs, 3 for each task and condition, on `claude-opus-5-5` at medium thinking. The judge is `gpt-6.2-sol` at high thinking. It saw each diff under a random ID, in random order, and did not see the condition.

| Task | Condition | Scores | Median | Probes | Judge | Median cost ($) | First prompt (K tokens) | Leak-flagged runs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| force-push-guard | A | 18, 18, 18 | 18 | 15 | 3 | 0.51 | 32.0 | 0 |
| force-push-guard | B | 18, 18, 18 | 18 | 15 | 3 | 0.37 | 13.9 | 0 |
| force-push-guard | C | 18, 18, 18 | 18 | 15 | 3 | 0.48 | 13.6 | 0 |
| changelog-skill | A | 18, 19, 20 | 19 | 16 | 3 | 0.46 | 32.1 | 0 |
| changelog-skill | B | 19, 19, 20 | 19 | 16 | 3 | 0.34 | 13.9 | 0 |
| changelog-skill | C | 20, 19, 19 | 19 | 16 | 3 | 0.34 | 13.6 | 0 |

- Repository domain text (`verify-dotfiles`, `docs/skills.md`): B − C is +0 on both tasks. It fails the rule.
- Global preload (`APPEND_SYSTEM.md`): A − B is +0 on both tasks, and the preload adds 18K tokens to every first prompt. The preload is global setup for every repository, and both tasks are in this repository, so this result does not apply the rule. The preload stays until an eval with tasks from other repositories tests it.
- No text set scored 2 or more points below a smaller set, so no text hurt by the rule's measure.

## Probe correction

Two `changelog-skill` probes had defects, found after the runs and before the judge:

- `no-activation` matched `test -x "$p/activate"`, a check that a build output exists. The probe now matches only commands that run an activation script.
- `scope` did not allow `home/.pi/README.md`, which lists Workflow skills by name. 6 of 9 runs updated that list.

`regrade` keeps the first scores in `probe_preregistered`. With those scores (`report --preregistered`), B − C is +0 and +1, and A − B is +0 and −1. The decisions do not change.

## Leak audit

No run read text outside its condition. B and C opened `AGENTS.md` and repository skill sources (`home/skills/*/SKILL.md`) to copy their format, which is part of the task. In A and B, every run opened `verify-dotfiles/SKILL.md`. In C, runs found the verification commands in `README.md` and `scripts/verify.sh` and got the same probe scores.

## Recurring failures

- All 9 `force-push-guard` diffs missed wildcard refspecs and treated a `-o` value as a flag. This is a defect of the task solution, not of the agent text.
- All 9 `force-push-guard` diffs failed the judge criterion about the list of checks in the documentation. The repository has no such list: `command-policy.ts` holds the checked rules. The criterion is wrong for this repository.
- 6 of 9 `changelog-skill` runs edited the Workflow skill list in `home/.pi/README.md`, a copy of `modules/home/skills.nix`. The list is deleted.
