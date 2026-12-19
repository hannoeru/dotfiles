# Rex host

A member is an interactive Pi session in a local Rex terminal block. A window is a tab. Use Pi codemode for launch, status and verification. Call the Rex CLI through `tools.bash` for layout, input and cleanup. Enable codemode with `pi --tools +codemode` or `defaultTools: ["+codemode"]`. The cowork tools are deferred. Check `await describeTool("cowork_start")` before concluding the tool is missing. If codemode or the extension is unavailable, report which one and work alone.

## Inspect the roster

Use the widget for routine status. For a snapshot, use `return (await tools.cowork_status({})).map(({ role, state }) => [role, state])`. Keep block IDs in the script for further checks. A null launch directory means it was never recorded. Check the live process before reuse. The extension maintains `~/.pi/agent/cowork/rosters/<Commander PID>.json` with the role, assignment, Rex IDs, launch directory and state. It removes the file when the last block closes or Pi exits normally. After a crash, check live IDs before trusting a snapshot. Use `rex block call -b "$REX_BLOCK" process` to find the Commander’s foreground PID.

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

Pass a unique, descriptive `role` and the first `task` to `cowork_start`. Use an absolute task file path for long briefs. Include the report format below.

Launch independent tabs together in one codemode call. Each job needs a role, a complete task and a separate absolute worktree path for concurrent edits. Replace the example values with the prepared briefs and paths.

```js
const jobs = [
  { role: "client", task: clientBrief, cwd: clientPath },
  { role: "server", task: serverBrief, cwd: serverPath },
]
const results = await Promise.allSettled(jobs.map(job => tools.cowork_start(job)))
return results.map((r, i) => {
  if (r.status === "rejected") return { role: jobs[i].role, error: String(r.reason) }
  store("cowork/" + r.value.role, r.value.block)
  return r.value.role
})
```

Treat stored IDs as hints. Check the live roster before acting on one. For stacked splits, await the first launch and pass its `block` as `below` for the next. Await all launches before the script returns. Pi cancels unfinished calls. If a call fails, check the roster before retrying that role. Tell the human what is running and return control. Let the extension deliver reports.

`attached` confirms registration. A fresh `working` status or a report confirms task delivery. If a launch times out or a member stays idle, inspect the block before retrying.

## Worker report

```text
Finish with three lines. Pi forwards them automatically. Do not type into the Commander’s block.
Outcome: <result and any errors>
Blockers: <all unresolved blockers or none>
Evidence: <absolute path or verification result>
```

Put only optional background after a blank line starting with `Details: `. Pi can replace that section with a link. Keep all decisions, errors and blockers in the three lines above. Pi forwards other formats in full.

## Reports, follow-ups and stop

- When idle, the Commander receives up to four reports, one per ready worker before repeats. Verify each result. Batch independent checks with `Promise.allSettled`. Filter file contents and command output in codemode. Keep failures and the evidence needed to assess each result. Open linked details when needed.
- Pi keeps linked reports in `~/.pi/agent/cowork/full-reports/`. When the first worker attaches, Pi removes new-format archives acknowledged more than 30 days ago. Preserve evidence you need longer outside this directory.
- Only the assigned Pi session reports. If the user changes sessions in a worker block, leave the new session alone. Check the roster, process and screen before reusing a member.
- For a silent worker, inspect `program_status`, `process` and `rex capture -b "$block" --trim --unwrap`. Pi's alternate screen shows only visible rows. A blocked dialog needs the human. Do not answer it.
- At the worker's idle Pi prompt, send a follow-up with `rex send -b "$block" "$message" && rex send-key -b "$block" enter`. Check for a newer status or report before retrying. To interrupt a turn, send `rex send-key -b "$block" escape` and inspect the screen.

## Shell tasks and cleanup

Start a slow shell task with `rex run --focus=false --keep-open --json -c "$cwd" -- <command>`. For a live comparison, add `-b "$block" --split=below` before `--`. Check the returned block's `last_exit.exit_code` and output before accepting the result.

Close only the worker block you started with `rex block close "$block"`. Remove its worktree only after preserving the result, as described in [cowork](../SKILL.md). Never stop the server.
