# Pi configuration

This directory is deployed to `~/.pi` by the Home Manager configuration.
The shared skills catalogue installs portable skills under `~/.agents/skills`.
`verify-dotfiles` is not one of them. It stays in this checkout at
`.agents/skills/verify-dotfiles`.
`analyze-issue`, `deslop`, `review-pr`, and `wrap-up` are Workflow skills in
the shared skills catalogue. This directory does not install `agent/prompts`.

## Default instructions

`agent/AGENTS.md` holds the engineering, GitHub, Herdr, safety, and Kioku Memory rules, and the table of rules that a tool checks.

The Kioku Memory rules apply only when Pi has Kioku's MCP tools (`memory_*`).
To connect Kioku, tell Pi `Read https://kioku.maint.workers.dev/setup and set up Kioku for me.`
The setup guide adds the `kioku` server and signs in with OAuth.

Home Manager generates `~/.pi/agent/APPEND_SYSTEM.md` from the pinned
poteto-mode skill in `modules/home/skills.nix`.
Pi receives Poteto Mode before the first model request in every session.
The Herdr skill is a normal catalogue skill at
`~/.agents/skills/Terminal/herdr`. When `HERDR_ENV=1`, Pi also receives its
body before the first model request.
It loads their task-specific references only when needed.

Update the skill inputs in `flake.nix` and `flake.lock` to change the preloaded versions.
Relative references use the source paths in the generated prompt.
Poteto Mode applies by default, but explicit mode off takes precedence.

The preloaded-skills extension reads the generated file when the extension loads.
Before each run, it places those instructions in a dedicated system-prompt section.
Inside Herdr, it adds the body of the loaded `herdr` skill to that section and
removes `herdr` from the skill list, so the prompt does not hold it twice.
It removes the Poteto Mode text from the append section to avoid duplication.
A trusted project's `.pi/APPEND_SYSTEM.md` keeps its normal precedence.
The dedicated section preserves the skill bodies alongside the project instructions.

## Validate changes

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm typecheck
```

## Extensions

- `agent/extensions/shell/commands.ts` parses shell commands for `git-interceptor.ts` and `command-policy.ts`, and `agent/extensions/shell/git.ts` holds the Git options that it reads. The `shell` directory has no `index.ts`, so Pi does not load it as an extension.
- `agent/extensions/command-policy.ts` blocks shell commands and tool calls that break a rule in its `RULES` table, and returns the rule as the reason. It reuses the parser in `shell/`.
- `agent/extensions/git-interceptor.ts` prevents Git commands from opening an interactive editor and blocks Git hook bypass flags.
- `agent/extensions/handoff.ts` creates a focused prompt for a new Pi session.
- `agent/extensions/go.ts` adds `/go` to resume the agent loop without sending any new prompt text to the model.
- `agent/extensions/preloaded-skills.ts` preserves the generated skill instructions when a project supplies its own append file.

## Themes

- `agent/themes/vitesse-dark.json` provides the Vitesse dark palette.
- `agent/themes/vitesse-light.json` provides the Vitesse light palette.

Pi follows the terminal appearance through its built-in automatic theme selection.
It does not poll macOS System Events.
To use the Vitesse pair, set `theme` in `~/.pi/agent/settings.json`:

```json
{
  "theme": "vitesse-light/vitesse-dark"
}
```

Keep the other settings in that file. The light theme comes first.
Pi changes themes when the terminal reports an appearance change.
The terminal or terminal multiplexer must pass these notifications to Pi.
If the terminal reports no appearance or colors, Pi uses `COLORFGBG`, then dark.

To test the pair for one session without changing saved settings:

```sh
pi --use-theme vitesse-light/vitesse-dark
```

After deploying this checkout with Home Manager or nix-darwin, run `/reload`
in each existing Pi session when it is idle. New sessions use the deployed
configuration.
