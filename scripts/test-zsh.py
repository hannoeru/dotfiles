#!/usr/bin/env python3
"""Test the generated zsh startup of Darwin configurations.

Usage: scripts/test-zsh.py [CONFIG ...]

Builds the Home Manager generation of each darwinConfigurations entry
(default: all). The generation is part of the system closure, so after a
system build this is a cache hit. Each case starts Apple zsh (/bin/zsh) and
the generated Nix zsh in a PTY. It uses a temporary home, a synthetic fixture
and a minimal environment.
"""

import json
import os
import pty
import select
import struct
import subprocess
import sys
import tempfile
import termios
import time
import fcntl
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
MARKERS = "AGENT AI_AGENT PI_CODING_AGENT CLAUDECODE CODEX_SHELL CODEX_SANDBOX CURSOR_AGENT GEMINI_CLI".split()
SETTLED = "__zsh_test_settled__"
PASSED = "__zsh_test_passed__"
TIMEOUT = 30

# Runs inside the shell under test. MODE is human or agent. SETTLED is set
# after the deferred startup tasks ran.
TEST_ZSH = r"""
fail() { print -u2 -r -- "FAIL: $*"; exit 1 }
pass() { print -r -- __zsh_test_passed__; exit 0 }
same() { cmp -s actual expected || { diff actual expected >&2; fail "$@" } }
cd "$HOME/fixture" || fail cd

[[ $options[pushdignoredups] == on ]] || fail "generated zshrc not loaded"

if [[ $MODE == human ]]; then
  [[ $(whence -w ls) == 'ls: function' ]] || fail "ls is not the eza function"
  (( $+aliases[ll] )) || fail "missing ~/.aliases"
  if [[ -n $SETTLED ]]; then
    (( $+aliases[k] )) || fail "missing deferred kubectl aliases"
  fi

  # Single-letter flags map to eza flags, after the eza defaults.
  for opt in -l -la -lA -ld -1 -lar -R --git --icons=never; do
    ls $opt files > actual || fail "ls $opt"
    eza -g --icons=auto --group-directories-first $opt files > expected
    same "ls $opt"
  done
  ls -lathr files > actual
  eza -lag --icons=auto --binary --sort=age --reverse files > expected
  same "ls -lathr"
  ls -lah files > actual
  eza -lag --icons=auto --binary --group-directories-first files > expected
  same "ls -lah"
  ls -lt -- files > actual
  eza -lg --icons=auto --sort=age -- files > expected
  same "ls -lt --"
  ls --sort age files > actual
  eza -g --icons=auto --sort age files > expected
  same "ls --sort age"
  ls -F files > actual
  eza -g --icons=auto --group-directories-first --classify=always files > expected
  same "ls -F"
  (cd files && ls -- -dash) > actual
  (cd files && eza -g --icons=auto --group-directories-first -- -dash) > expected
  same "ls -- -dash"

  # Time and size order match native ls.
  for opt in -1t -1tr; do
    ls $opt --no-quotes files > actual
    /bin/ls $opt files > expected
    same "ls $opt"
  done
  for opt in -1S -1Sr; do
    ls $opt sizes > actual
    /bin/ls $opt sizes > expected
    same "ls $opt"
  done

  # Flags without an eza equivalent fall back to native ls.
  for opt in -s -i -n -G '-l -s' -lu; do
    ls ${=opt} files > actual
    /bin/ls ${=opt} files > expected
    same "fallback ls $opt"
  done

  # Oh My Zsh's _ alias runs sudo with the original ls arguments.
  sudo() { [[ "$*" == 'ls -lt .' ]] || fail "sudo got: $*" }
  eval '_ ls -lt .' || fail "_ ls"
  unfunction sudo
else
  [[ $(whence -w ls) == 'ls: command' ]] || fail "ls is not native"
  (( ${#aliases} + ${#galiases} + ${#saliases} == 0 )) || fail "aliases: $(alias)"
  for opt in -lt -lat -ltr -la -t -r -S -s; do
    ls $opt files > actual
    /bin/ls $opt files > expected
    same "native ls $opt"
  done
fi

# Tab after "ls -" runs the ls completion. Needs zle, so only in a prompt.
if [[ -n $SETTLED ]]; then
  autoload +X _ls || fail "no _ls"
  functions[_test_ls]=$functions[_ls]
  _ls() { _ls_called=1; _test_ls "$@" }
  zle-line-init() {
    LISTMAX=1000 BUFFER='ls -' CURSOR=4
    zle expand-or-complete
    (( _ls_called && _lastcomp[nmatches] > 0 )) || fail "Tab completion"
    pass
  }
  zle -N zle-line-init
  return
fi
pass
"""


def nix(*args):
    p = subprocess.run(["nix", *args], cwd=REPO, capture_output=True, text=True)
    if p.returncode:
        sys.exit(f"nix {' '.join(args)} failed:\n{p.stderr}")
    return p.stdout


def generations(configs):
    users = json.loads(nix("eval", "--json", ".#darwinConfigurations",
                           "--apply", "builtins.mapAttrs (_: c: c.config.system.primaryUser)"))
    configs = configs or sorted(users)
    if unknown := set(configs) - set(users):
        sys.exit(f"unknown Darwin configurations: {' '.join(sorted(unknown))}")
    attrs = [f".#darwinConfigurations.{c}.config.home-manager.users.{users[c]}.home.activationPackage"
             for c in configs]
    paths = nix("build", "--no-link", "--print-out-paths", *attrs).split()
    assert len(paths) == len(configs), paths
    return zip(configs, map(Path, paths))


def make_home(root, generation):
    files = generation / "home-files"
    home = root / "home"
    zdotdir = home / ".config/zsh"
    zdotdir.mkdir(parents=True)
    (home / ".aliases").symlink_to(files / ".aliases")
    (zdotdir / "conf.d").symlink_to(files / ".config/zsh/conf.d")
    # The generated .zshenv points ZDOTDIR at the real home. Load only .zshrc.
    # zsh-defer sends task stdout to /dev/null, so write the marker to the tty.
    (zdotdir / ".zshrc").write_text(
        f'source "{files}/.config/zsh/.zshrc"\n'
        f"[[ -n $SETTLE ]] && zsh-defer -mp -c 'print -r -- {SETTLED} > /dev/tty'\n")
    # Oh My Zsh skips the kubectl plugin and its aliases without kubectl.
    (home / "bin").mkdir()
    (home / "bin/kubectl").write_text("#!/bin/sh\n")
    (home / "bin/kubectl").chmod(0o755)
    (home / "test.zsh").write_text(TEST_ZSH)

    fixture = home / "fixture"
    files_dir = fixture / "files"
    files_dir.mkdir(parents=True)
    for i, name in enumerate(["last", "a file", "-dash", ".hidden", "dir"]):
        path = files_dir / name
        if name == "dir":
            path.mkdir()
        else:
            path.write_bytes(b"x" * (100 + 1999 * i))
        os.utime(path, (1_000_000_000 + i, 1_000_000_000 + i))
    sizes = fixture / "sizes"
    sizes.mkdir()
    for i, name in enumerate(["a", "c", "b"]):
        (sizes / name).write_bytes(b"x" * (1 + 100 * i))
    return home


def run(shell, home, env, settled, terminal=True):
    """Run test.zsh in a new shell. Returns (exit code, output)."""
    if settled:
        args, env = [shell, "-i"], {**env, "SETTLE": "1"}
    else:
        args = [shell, "-ic", 'source "$HOME/test.zsh"']
    if not terminal:
        p = subprocess.run(args, cwd=home, env=env, stdin=subprocess.DEVNULL,
                           capture_output=True, timeout=TIMEOUT)
        return p.returncode, p.stdout + p.stderr

    pid, fd = pty.fork()
    if not pid:
        os.chdir(home)
        os.execve(shell, args, env)
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", 50, 160, 0, 0))
    out = b""
    deadline = time.monotonic() + TIMEOUT
    while (left := deadline - time.monotonic()) > 0:
        if not select.select([fd], [], [], left)[0]:
            continue
        try:
            chunk = os.read(fd, 65536)
        except OSError:
            break
        if not chunk:
            break
        out += chunk
        if settled and SETTLED.encode() in out:
            settled = False
            os.write(fd, b'SETTLED=1 source "$HOME/test.zsh"\n')
    else:
        os.kill(pid, 9)
        out += b"\n[timeout]"
    code = os.waitstatus_to_exitcode(os.waitpid(pid, 0)[1])
    os.close(fd)
    return code, out


def cases():
    yield "human", "human", {}, False, True
    yield "human settled", "human", {}, True, True
    yield "pi settled", "agent", {"AI_AGENT": "pi", "PI_CODING_AGENT": "true"}, True, True
    yield "no tty", "agent", {}, False, False
    for marker in MARKERS:
        yield marker, "agent", {marker: "1"}, False, True


def main():
    failures = 0
    for config, generation in generations(sys.argv[1:]):
        for shell in ["/bin/zsh", str(generation / "home-path/bin/zsh")]:
            with tempfile.TemporaryDirectory() as tmp:
                home = make_home(Path(tmp).resolve(), generation)
                env = {
                    "HOME": str(home),
                    "ZDOTDIR": str(home / ".config/zsh"),
                    "PATH": f"{home}/bin:{generation}/home-path/bin:/usr/bin:/bin:/usr/sbin:/sbin",
                    "TERM": "xterm-256color",
                    "LANG": "en_US.UTF-8",
                    "USER": os.environ.get("USER", "runner"),
                    "TMPDIR": tmp,
                    **{f"XDG_{k}_HOME": str(home / d) for k, d in
                       [("CONFIG", ".config"), ("CACHE", ".cache"), ("DATA", ".local/share"), ("STATE", ".local/state")]},
                }
                for name, mode, extra, settled, terminal in cases():
                    code, out = run(shell, home, {**env, "MODE": mode, **extra}, settled, terminal)
                    label = f"{config} {shell} {name}"
                    if code == 0 and PASSED.encode() in out:
                        print(f"ok   {label}", flush=True)
                    else:
                        failures += 1
                        tail = out[-1500:].decode(errors="replace")
                        print(f"FAIL {label}: exit {code}\n{tail}", file=sys.stderr, flush=True)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
