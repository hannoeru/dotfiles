# Pi coding eval

This eval measures what each part of the Pi setup costs and whether it changes how well Pi solves coding tasks.

Each run copies a task repository into a temporary folder, makes one Git commit, and runs `pi -p` on the task prompt with one variant of the setup. When Pi stops, the grader copies the hidden tests into `eval_hidden/` and runs the task's `grade` command. The agent never sees the hidden tests.

## Tasks

`tasks/<id>/` has `task.json` (`prompt`, `grade`, optional `tier: "hard"` and `git: true`), `repo/` (the starting state), `hidden/` (the hidden tests), and `solution/` (a reference fix). `check` proves that each grade fails on `repo/` and passes with `solution/`. CI runs it.

| Task | Kind |
| --- | --- |
| `semver-bug` | Fix SemVer precedence, including prereleases (JS) |
| `csv-report` | Implement a CSV summary from a spec (Python) |
| `lru-ttl` | Implement an LRU cache with TTL (TypeScript) |
| `rename-api` | Rename a function across modules and tests (JS) |
| `config-merge` | Find a shared-state bug from a symptom (Python) |
| `line-counts` | Write a POSIX shell script |
| `dup-pairs-perf` | Make an O(n²) function fast (JS) |
| `tlv-spec` | Implement a binary format from a protocol doc (Python) |
| `query-parse` | Fix URL query parsing edge cases (JS) |
| `fix-and-commit` | Fix a bug and commit it with Git (Python) |
| `invoice-search` | Hard: find a one-character alias bug among 50 unrelated files (JS) |
| `expr-eval` | Hard: write an expression evaluator with short-circuit and error columns (Python) |
| `cents-migration` | Hard: move prices from float dollars to integer cents across code, types, tests, and data (TypeScript) |

## Variants

Each run gets its own agent folder that links every entry of `~/.pi/agent` except the parts the variant controls: `AGENTS.md` (from this repository), `APPEND_SYSTEM.md`, `settings.json`, `extensions/`, and `mcp.json`. `full` is the live setup without MCP servers.

| Variant | Change from `full` |
| --- | --- |
| `minimal` | No `AGENTS.md`, `APPEND_SYSTEM.md`, skills, packages, or codemode; only the model provider extension |
| `no-append` | No `APPEND_SYSTEM.md` (Poteto Mode and Herdr) and no `preloaded-skills.ts` |
| `no-agents` | No global `AGENTS.md` |
| `no-skills` | `--no-skills` |
| `pruned-skills` | Excludes the skills in `unused-skills.json`, which no session in the 60 days before the run used |
| `no-packages` | No Pi packages |
| `without-<package>` | Without one package |
| `no-codemode` | Without the codemode tool |
| `no-rtk` | Without `rtk.ts` |
| `with-mcp` | With `mcp.json` |
| `thinking-low`, `thinking-high` | Another thinking level than `medium` |
| `recommended` | `pruned-skills` with `thinking-low` |

## Run

```sh
python3 -I evals/pi/run.py check
python3 -I evals/pi/run.py probe --variants full no-skills --trials 2 --out evals/pi/probe.jsonl
python3 -I evals/pi/run.py run --variants full thinking-low --trials 3
python3 -I evals/pi/run.py report
```

`probe` sends one short prompt and records the prompt size of the first turn. `run` runs every task. `--trials` is the number of finished runs to have per variant and task; rows in `--out` count, so a stopped run resumes. A run that stops on a provider error does not count, and a rate-limit error stops the whole run. Each row stores the usage, the tool calls, the grade output, and the diff of the run.

## Results

Pi 1.8.0, `claude/claude-opus-5-5`, December 2026. Small tasks ran 3 times per variant. Hard tasks ran 5 times, or 3 for `pruned-skills` and `recommended`.

Small tasks

| Variant | Pass | Median time (s) | Mean cost ($) | Cost vs full | Mean tokens (K) | Mean tool calls |
| --- | --- | --- | --- | --- | --- | --- |
| `minimal` | 30/30 | 26 | 0.079 | -68% | 27 | 3.4 |
| `no-append` | 29/30 | 30 | 0.180 | -28% | 126 | 4.0 |
| `no-skills` | 30/30 | 35 | 0.184 | -27% | 136 | 4.6 |
| `recommended` | 30/30 | 20 | 0.202 | -20% | 146 | 3.3 |
| `pruned-skills` | 30/30 | 31 | 0.213 | -15% | 168 | 4.1 |
| `thinking-low` | 30/30 | 22 | 0.216 | -14% | 143 | 3.1 |
| `no-agents` | 30/30 | 32 | 0.227 | -10% | 171 | 4.0 |
| `no-packages` | 30/30 | 31 | 0.229 | -9% | 154 | 4.6 |
| `no-codemode` | 30/30 | 33 | 0.248 | -1% | 183 | 4.4 |
| `full` | 30/30 | 36 | 0.251 | +0% | 196 | 4.5 |
| `no-rtk` | 29/30 | 33 | 0.253 | +0% | 193 | 4.4 |
| `thinking-high` | 29/30 | 50 | 0.299 | +19% | 244 | 6.0 |

Hard tasks

| Variant | Pass | Median time (s) | Mean cost ($) | Cost vs full | Mean tokens (K) | Mean tool calls |
| --- | --- | --- | --- | --- | --- | --- |
| `minimal` | 15/15 | 23 | 0.119 | -60% | 33 | 3.5 |
| `no-append` | 14/15 | 27 | 0.216 | -27% | 146 | 4.7 |
| `recommended` | 9/9 | 21 | 0.221 | -25% | 137 | 3.0 |
| `no-skills` | 15/15 | 29 | 0.230 | -22% | 142 | 4.8 |
| `thinking-low` | 15/15 | 20 | 0.254 | -14% | 186 | 3.7 |
| `pruned-skills` | 9/9 | 34 | 0.272 | -8% | 194 | 5.2 |
| `full` | 14/15 | 32 | 0.295 | +0% | 216 | 4.5 |


453 finished runs. 0 runs that did not stop normally are left out.

Prompt size of the first turn (`probe`):

| Variant | Prompt tokens, first turn |
| --- | --- |
| minimal | 4,433 |
| no-skills | 24,821 |
| no-append | 25,940 |
| no-packages | 28,197 |
| pruned-skills | 34,010 |
| no-agents | 34,177 |
| without-pi-agent-browser-native | 34,303 |
| without-text-to-cad | 34,469 |
| without-pi-web-access | 34,505 |
| without-pi-fff | 34,941 |
| no-codemode | 35,479 |
| no-rtk | 36,673 |
| without-pi-extension | 36,673 |
| without-rex-sdk | 36,673 |
| full | 36,678 |
| without-pi-aliases | 36,678 |
| without-pi-thinking-steps | 36,678 |
| with-mcp | 38,908 |

What the results show:

- Every variant except `minimal` solved about all tasks, so on this task set the setup changes speed and cost, not the pass rate. The three failures in other variants are one `config-merge` miss each and two `expr-eval` runs that evaluated an operand that `or` should skip.
- `minimal` solves the coding tasks too, at a third of the cost. It has none of the workflow rules, skills, and tools the setup exists for, and these tasks do not exercise them.
- Low thinking cut the median time by 40% and the cost by 14% without a failure. High thinking cost 19% more and was slower.
- Unused skills cost prompt tokens on every turn. Excluding the 14 that the `skills` setting reaches cut the cost by 8–15%. The other 6 come from the `text-to-cad` package and need a filter on the package entry.
- `rtk` and codemode made no measurable difference to cost on these tasks.
