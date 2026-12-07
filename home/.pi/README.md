# Pi configuration

This directory is deployed to `~/.pi` by the Home Manager configuration.
`modules/home/skills.nix` installs the shared skill catalogue under `~/.agents/skills`.
This directory does not install `agent/prompts`.

## Default instructions

`agent/AGENTS.md` holds the rules that Pi loads in every session. `agent/extensions/command-policy.ts` enforces the rules that a tool can check.

The Kioku Memory rules apply only when Pi has Kioku's MCP tools (`memory_*`).
To connect Kioku, tell Pi `Read https://kioku.maint.workers.dev/setup and set up Kioku for me.`
The setup guide adds the `kioku` server and signs in with OAuth.

## Validate changes

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm typecheck
```

## Extensions

- `agent/extensions/shell/commands.ts` parses shell commands for `git-interceptor.ts` and `command-policy.ts`, and `agent/extensions/shell/git.ts` holds the Git options that it reads. The `shell` directory has no `index.ts`, so Pi does not load it as an extension.
- `agent/extensions/command-policy.ts` blocks shell commands and tool calls that break a rule in its `RULES` table, and returns the rule as the reason. It reuses the parser in `shell/`.
- `agent/extensions/context-md.ts` adds each `CONTEXT.md` from the repository root down to the working directory to the context files, as Pi does for `AGENTS.md`.
- `agent/extensions/git-interceptor.ts` prevents Git commands from opening an interactive editor and blocks Git hook bypass flags.
- `agent/extensions/handoff.ts` creates a focused prompt for a new Pi session.
- `agent/extensions/go.ts` adds `/go` to resume the agent loop without sending any new prompt text to the model.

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
