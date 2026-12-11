# dotfiles

Nix-managed dotfiles using [nix-darwin](https://github.com/nix-darwin/nix-darwin) and [home-manager](https://github.com/nix-community/home-manager).

## Machines

Defined once in `machines.nix`; the key is the flake configuration name.


| Configuration                      | Machine                                             |
| ---------------------------------- | --------------------------------------------------- |
| `darwinConfigurations.Han-MBP`     | Personal MacBook Pro                                |
| `darwinConfigurations.work`        | Work MacBook Pro                                    |
| `homeConfigurations.hanlee@ubuntu` | Personal Linux                                      |
| `homeConfigurations.ephemeral`    | Ephemeral machines (containers, devcontainers, WSL) |


Linux configurations also exist with an `-aarch64` suffix (e.g. `ephemeral-aarch64`) for ARM.

## Install

```
git clone https://github.com/hannoeru/dotfiles ~/dotfiles
~/dotfiles/scripts/bootstrap.sh
```

## Apply changes

macOS:

```
sudo darwin-rebuild switch --flake ~/dotfiles#Han-MBP
sudo darwin-rebuild switch --flake ~/dotfiles#work
```

`darwin-version --configuration-revision` prints the commit of this repository
that the running system was built from. A `-dirty` suffix means that the
checkout had uncommitted changes.

Linux (x86_64):

```
nix run ~/dotfiles#home-manager -- switch -b backup --flake ~/dotfiles#ephemeral
```

Linux (aarch64):

```
nix run ~/dotfiles#home-manager -- switch -b backup --flake ~/dotfiles#ephemeral-aarch64
```

Update inputs:

```
nix flake update
```

## Containers on macOS

Nix installs Colima and Docker on both Mac configurations. The Docker package
includes the `docker compose` and `docker buildx` plugins. Linux keeps its existing
Docker package without the Colima service.

Home Manager starts Colima at login. Colima runs Docker in a Linux virtual machine
with Apple's Virtualization framework and VirtioFS file sharing. The first start
needs network access to download the virtual machine image. Colima selects the
`colima` Docker context when it starts.

After you apply the macOS configuration, inspect the service and Docker plugins:

```sh
colima status
docker context show
docker info
docker compose version
docker buildx version
docker run --rm hello-world
```

To start Colima before the next login, run `colima start`. Service logs are in
`~/.local/state/colima/default.log`. Nix does not install OrbStack or load its shell
integration. An existing OrbStack installation and its data remain unchanged.
Stop OrbStack before you start Colima to avoid competing Docker contexts.

## Development

```
nix fmt                          # format and lint Nix files (nixfmt, deadnix, statix)
nix run .#darwin-rebuild         # pinned darwin-rebuild
scripts/verify.sh [feature ...]  # run checks and keep evidence in .verify/
scripts/test-verify.sh           # test verify.sh
scripts/check-docs.sh            # fail on Markdown that narrates history
scripts/test-check-docs.sh       # test check-docs.sh
scripts/check-agent-docs.py      # fail on invalid skills, broken links, or unlinked skills
scripts/test-check-agent-docs.py # test check-agent-docs.py
scripts/audit-pi-context.py      # measure Pi's fixed prompt and skill and tool use from session logs
scripts/test-audit-pi-context.py # test audit-pi-context.py
```

A scheduled workflow opens a pull request every Monday to update `flake.lock`.
The same workflow then dispatches the `check` workflow on the pull request
branch, because GitHub does not run `pull_request` checks for a pull request
opened with the default workflow token.

The `check` workflow builds every configuration on pull requests that change
a file other than Markdown. The `docs` workflow checks Markdown on every pull
request. Neither runs again after a merge to `main`.

See [Managed skills](docs/skills.md).

## Dev container

`containers/devcontainer/Dockerfile` builds a base image (Ubuntu + Nix + this
repo's `ephemeral` configuration) and CI publishes it to
`ghcr.io/hannoeru/devcontainer` for amd64 and arm64. A push to `main` rebuilds
the image only when it changes a file other than Markdown or a Pi test.
`.devcontainer/devcontainer.json` uses
that image, so any repository can adopt the same environment by referencing
it. mise runtimes are not pre-installed in the image; mise installs each one
on first use.

## Layout

- `machines.nix` — all machine definitions (single source of truth)
- `modules/darwin.nix` — shared nix-darwin system config
- `modules/home/` — shared home-manager config (`programs/` holds one module per program)
- `home/` — dotfiles applied verbatim to `$HOME`
- `containers/devcontainer/` — devcontainer base image
- `scripts/bootstrap.sh` — fresh machine bootstrap

## Notes

- GUI apps come from Homebrew (managed by nix-darwin); manually installed packages are left alone. Fonts come from Nix through `fonts.packages` in `modules/darwin.nix`.
- Language runtimes (node, python, ...) come from [mise](https://mise.jdx.dev); run `mise install` after first activation (bootstrap does this), or rely on mise's auto-install on first use (the devcontainer does).
- direnv with nix-direnv is enabled in Bash and Zsh. The whitelist uses the absolute home path with a `/projects/` suffix to automatically approve `.envrc` files under `~/projects`, including cloned repositories. The trailing slash excludes names such as `~/projects-other`. Files elsewhere are blocked unless explicitly approved with `direnv allow`; the whitelist is not a strict path restriction.
- Personal Homebrew apps, including 1Password and its CLI, follow `personal` in `machines.nix`.
- `onePassword` in `machines.nix` defaults to `true` and controls the SSH agent config, Git signing include, and secret lookups, not app installation. The work Mac sets it to `false`. When enabled, personal secrets (git signing key, SSH config) come from the [1Password CLI](https://developer.1password.com/docs/cli/) during activation; if it is missing, they are skipped. Run the switch a second time after installing it.
- Git signs commits with `ssh-keygen` and a copy of the `sshSigningKeyItem` key at `~/.ssh/git-signing` (mode 600), which activation fetches from 1Password. Commits ask for no approval, so agents can commit while 1Password is locked. Git signs through `gpg.ssh.program`, a wrapper that runs `ssh-keygen` without `SSH_AUTH_SOCK`. Otherwise `ssh-keygen` asks the 1Password agent first, because that agent holds the same key, and the signature fails while the agent is locked. GitHub has the key as a signing key, not as a login key. Use a key for `sshSigningKeyItem` that no server accepts for login, because any program that runs as you can read the file.
- `churnFolders` in `modules/darwin.nix` lists cache and coding-agent folders, and `personalBackupExclusions` lists folders that personal Macs do not back up. Each switch adds every existing folder of both lists to Time Machine's fixed-path exclusions (`tmutil addexclusion -p`), which needs Full Disk Access for the terminal. macOS has no supported command for Spotlight's Search Privacy list, so the switch warns about each `churnFolders` folder that Spotlight still indexes. Add those folders in System Settings > Spotlight > Search Privacy.
- Rex reads key bindings from `home/.config/rex/init.lua`. It uses macOS-style `cmd` keys, such as `cmd+,` for Settings and `cmd+t` for a new tab. Rex does not watch the file. After a switch, run `rex config reload`. `modules/darwin.nix` sets only the Rex app settings with a known stored format. `modules/home/programs/rex.nix` replaces Rex's custom themes with the Ghostty Vitesse themes at each switch, in the format that Rex's theme import writes, and selects them for dark and light appearance. Add other themes there, not in Rex Settings. Set the font, cursor, padding, Option key, and copy on select in Rex Settings.
- Rex resumes Claude Code, Codex, and OpenCode after a restart with its built-in Program Resume (OSC 7577). Pi 1.7.0 and newer report their resume command too, and `init.lua` adds the `resume.trust.pi` rule that lets Rex run `pi --session <uuid>`.
- Clean the Nix store occasionally: `nix-collect-garbage --delete-older-than 30d`.

