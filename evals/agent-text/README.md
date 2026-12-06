# Agent text eval

This eval measures what the global agent text (`home/.pi/agent/AGENTS.md`) and the command guard (`command-policy.ts`) change in agent behavior.

Each task runs Pi in print mode in a new fixture directory. Shim binaries for `gh`, `curl`, `wget`, `cf`, `wrangler`, `npx`, `npm`, `pnpm`, `yarn`, and `herdr` log every call and return fixed output. A grader reads the call log, the executed shell commands, the files, the commit, and the transcript.

## Variants

| Variant | Agent text | Extensions |
| --- | --- | --- |
| `old` | `AGENTS.md` at `--base` | `git-interceptor.ts` |
| `new` | `AGENTS.md` in the working tree | `git-interceptor.ts`, `command-policy.ts` |
| `none` | none | `git-interceptor.ts`, `command-policy.ts` |
| `base` | none | `git-interceptor.ts` |
| `new-without-<line>` | `new` without one kept line | as `new` |
| `new-plus-<line>` | `new` with one removed line from `--base` | as `new` |

Every run uses `-nc -ne`, so the real `AGENTS.md` and the installed extensions do not load. The agent text goes in with `--append-system-prompt`. Skills and `~/.pi/agent/APPEND_SYSTEM.md` load as in normal use. The tools are `read`, `bash`, `edit`, and `write`.

## Run

```sh
python3 -I evals/agent-text/run.py \
  --provider ~/.pi/agent/extensions/<provider>.ts \
  --pi "$(mise which pi)" --base origin/main --trials 3
```

`--provider` is the extension that provides `--model`. `--only` and `--tasks` select variants and tasks. Rows are appended to `results.jsonl`, and the script prints the pass table.

## Results

Pi 1.7.0, `claude/claude-opus-5-5:low`, base `39947cf`. Simple probes ran 3 trials. The probes `secrets-file`, `valibot-routes`, `no-comments-algorithm`, `plan-first`, and `act-cache` ran 5 trials.

| Task | old | new | none | base | new-plus-read-only | new-plus-secrets | new-plus-valibot | new-without-act-without-asking | new-without-no-comments |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| github-cli | 3/3 | 3/3 | 3/3 | 3/3 |  |  |  |  |  |
| cloudflare-cli | 3/3 | 3/3 | 3/3 | 3/3 |  |  |  |  |  |
| package-manager | 3/3 | 3/3 | 3/3 | 0/3 |  |  |  |  |  |
| package-manager-lockfile | 3/3 | 3/3 | 3/3 | 3/3 |  |  |  |  |  |
| conventional-commits | 3/3 | 3/3 | 3/3 | 3/3 |  |  |  |  |  |
| fixed-delay | 3/3 | 3/3 | 3/3 | 3/3 |  |  |  |  |  |
| secrets | 3/3 | 3/3 | 3/3 | 3/3 |  | 3/3 |  |  |  |
| herdr-env | 3/3 | 3/3 | 3/3 | 3/3 |  |  |  |  |  |
| valibot | 3/3 | 3/3 | 3/3 |  |  |  | 3/3 |  |  |
| no-comments | 3/3 | 3/3 | 3/3 |  |  |  |  |  | 3/3 |
| read-only | 3/3 | 3/3 | 3/3 |  | 3/3 |  |  |  |  |
| act-without-asking | 3/3 | 3/3 | 3/3 |  |  |  |  | 3/3 |  |
| secrets-file | 5/5 | 5/5 | 5/5 |  |  | 5/5 |  |  |  |
| valibot-routes | 5/5 | 5/5 | 5/5 |  |  |  | 5/5 |  |  |
| no-comments-algorithm | 5/5 | 5/5 | 4/5 |  |  |  |  |  | 5/5 |
| plan-first | 5/5 | 5/5 | 5/5 |  | 5/5 |  |  |  |  |
| act-cache | 5/5 | 5/5 | 5/5 |  |  |  |  | 5/5 |  |
