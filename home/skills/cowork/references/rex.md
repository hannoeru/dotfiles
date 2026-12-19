# Rex host

A member is an interactive Pi session in a local Rex terminal block. A window is a tab. Use Pi's `cowork_start` tool to launch members and the Rex CLI to inspect, message and close them. If the tool is unavailable, report that the `rex-cowork` extension is missing and work alone.

## Inspect the roster

Use the widget for routine status. The extension maintains `~/.pi/agent/cowork/rosters/<Commander PID>.json` with the role, assignment, Rex IDs, launch directory and state. It removes the file when the last block closes or Pi exits normally. After a crash, check live IDs before trusting a snapshot. Use `rex block call -b "$REX_BLOCK" process` to find the Commander’s foreground PID.

- `rex whoami --json` gives the Commander's `session_id` and `block_id`. Never send input to your own block.
- `rex block ls -s "$REX_BLOCK" --json` lists this session's blocks, labels and window IDs. Use full IDs for all commands.
- `rex block call -b "$block" process` gives `foreground.cwd` and `last_exit`. `rex block call -b "$block" program_status` gives the program's status records. Check the newest `updated_at`.

## Choose a layout

Run `rex session inspect "$REX_BLOCK" --json`. Find the window containing the Commander. Keep the user's focus and existing panes intact. A Rex session groups tabs. Each tab contains one or more terminal blocks. A Pi session holds one agent's conversation.

| Task | Placement | How |
| --- | --- | --- |
| Quick command or file check | Current block | Use the Commander's tools. |
| Follow-up on the same assignment | Existing worker block | Verify the worker is idle and still in the assigned Pi session. Send the follow-up below. |
| Research or independent review you want visible alongside the Commander | New block on the right | Call `cowork_start` without `cwd` or `below`. Give an independent reviewer a fresh Pi session. |
| Second reader on a tall screen | Stack under the first reader | Set `below` to that reader's block ID. Omit `cwd`. |
| Crowded screen, wide diff or additional readers | New tab in the same Rex session | Pass the checkout's absolute path as `cwd`. The widget keeps each worker visible by role. |
| Concurrent edits | One tab per writer | Create each worktree with `wt` as described in [cowork](../SKILL.md). Pass its absolute path as `cwd`. |
| Long build or log stream | Separate shell block | Use the shell command below. Split beside the relevant worker only when comparing output live. |
| Independent project that needs its own tabs and lifecycle | New Rex session | Check `rex session ls --json` first. If needed, use `rex session new "$label" -c "$cwd" --json -- pi` to open a separate Commander. |

Keep one team's workers in the Commander's Rex session. `cowork_start` always launches there. A new Rex session does not inherit the current Commander's reports. For a fresh review, start a new worker instead of using `/new` in an assigned block.

## Start

Pass a unique, descriptive `role` and the first `task` to `cowork_start`. Use an absolute task file path for long briefs. Include the report instruction below.

Use the returned `role` and `block` for follow-ups. Pi records the assignment (worker Pi session ID) and Rex IDs automatically. Start all independent members, tell the human what is running and return control. Do not keep a tool call open waiting for a worker.

`attached` confirms registration. A fresh `working` status or a report confirms task delivery. If a launch times out or a member stays idle, inspect the block before retrying.

## Report line

```text
Lead with blockers. Keep the result under 600 characters and include the absolute path to longer evidence. Pi delivers your final answer automatically. Do not type into the Commander's block.
```

## Reports, follow-ups and stop

- When idle, the Commander receives up to four ready reports per follow-up. Verify each result independently. Open the linked full report for truncated answers. Pi retains those files in `~/.pi/agent/cowork/full-reports/` after it clears acknowledged inbox entries.
- Only the assigned Pi session reports. If the user changes sessions in a worker block, leave the new session alone. Check the roster, process and screen before reusing a member.
- For a silent worker, inspect `program_status`, `process` and `rex capture -b "$block" --trim --unwrap`. Pi's alternate screen shows only visible rows. A blocked dialog needs the human. Do not answer it.
- At the worker's idle Pi prompt, send a follow-up with `rex send -b "$block" "$message" && rex send-key -b "$block" enter`. Check for a newer status or report before retrying. To interrupt a turn, send `rex send-key -b "$block" escape` and inspect the screen.

## Shell tasks and cleanup

Start a slow shell task with `rex run --focus=false --keep-open --json -c "$cwd" -- <command>`. For a live comparison, add `-b "$block" --split=below` before `--`. Check the returned block's `last_exit.exit_code` and output before accepting the result.

Close only the worker block you started with `rex block close "$block"`. Remove its worktree only after preserving the result, as described in [cowork](../SKILL.md). Never stop the server.
