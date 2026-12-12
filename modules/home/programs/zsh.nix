{
  config,
  lib,
  pkgs,
  ...
}:

let
  # The nixpkgs revision lacks the kg, kd, kgnow and kcgetns aliases.
  ohMyZsh = pkgs.fetchFromGitHub {
    owner = "ohmyzsh";
    repo = "ohmyzsh";
    rev = "d7e1ad2ea36ab84fd724c60b0dde4241c6ed8d1d";
    hash = "sha256-WhBdqH02ClJW/K8040/DQYzCWkmL1VRRbKY01RVGYw4=";
  };

  # Both plugins look for their manuals beside the scripts. The source also retains
  # both licenses (CC BY-NC-SA 4.0 with Hippocratic License terms).
  abbr = pkgs.zsh-abbr.src;

  initScript =
    name: args:
    pkgs.runCommand "zsh-${name}-init.zsh" { } ''
      export HOME="$TMPDIR"
      ${lib.getExe config.programs.${name}.package} ${args} > "$out"
    '';
  zoxideInit = initScript "zoxide" "init zsh ${lib.escapeShellArgs config.programs.zoxide.options}";
  worktrunkInit = initScript "worktrunk" "config shell init zsh";
  starshipInit = initScript "starship" "init zsh --print-full-init";
  direnvInit = initScript "direnv" "hook zsh";
in
{
  programs.zoxide.enableZshIntegration = false;
  programs.worktrunk.enableZshIntegration = false;
  programs.starship.enableZshIntegration = false;

  programs.zsh = {
    enable = true;
    dotDir = "${config.home.homeDirectory}/.config/zsh";

    # Ubuntu's /etc/zsh/zshrc checks this before it runs compinit.
    envExtra = lib.mkIf pkgs.stdenv.hostPlatform.isLinux "skip_global_compinit=1";

    history = {
      path = "$HOME/.zsh_history";
      size = 100000;
      save = 100000;
      saveNoDups = true;
    };

    syntaxHighlighting = {
      enable = true;
      highlighters = [
        "brackets"
        "pattern"
        "line"
      ];
      styles = {
        default = "fg=cyan";
        single-hyphen-option = "fg=cyan";
        double-hyphen-option = "fg=cyan";
        dollar-quoted-argument = "fg=cyan";
        dollar-double-quoted-argument = "fg=blue";
        back-double-quoted-argument = "fg=cyan";
        back-dollar-quoted-argument = "fg=cyan";
        path = "fg=cyan";
        path_pathseparator = "fg=cyan";
        path_prefix = "fg=cyan";
        path_prefix_pathseparator = "fg=cyan";
        reserved-word = "fg=red";
        redirection = "fg=red";
        commandseparator = "fg=red";
        unknown-token = "fg=red";
        globbing = "fg=blue";
        builtin = "fg=blue";
        alias = "fg=blue";
        command = "fg=blue";
        precommand = "fg=blue";
        function = "fg=blue";
        hashed-command = "fg=blue";
        suffix-alias = "fg=blue";
        assign = "fg=yellow";
        arg0 = "fg=yellow";
        back-quoted-argument = "fg=yellow";
        back-quoted-argument-unclosed = "fg=yellow";
        single-quoted-argument = "fg=yellow";
        double-quoted-argument = "fg=yellow";
        comment = "fg=gray";
      };
    };

    initContent = lib.mkMerge [
      (lib.mkOrder 550 ''
        export ZSH="${ohMyZsh}"
        : ''${ZSH_CUSTOM:=$ZSH/custom}
        : ''${ZSH_CACHE_DIR:=''${XDG_CACHE_HOME:-$HOME/.cache}/zsh}
        [[ -d "$ZSH_CACHE_DIR/completions" ]] || mkdir -p "$ZSH_CACHE_DIR/completions"
        fpath=("$ZSH_CACHE_DIR/completions" $fpath)
        ${lib.optionalString pkgs.stdenv.hostPlatform.isDarwin ''
          source "$ZSH/plugins/brew/brew.plugin.zsh"
          fpath+=("$ZSH/plugins/macos")
        ''}
      '')

      (lib.mkOrder 600 ''
        autoload -Uz colors && colors
        zstyle ':omz:alpha:lib:git' async-prompt no
        for file in "$ZSH"/lib/*.zsh; do
          source "$file"
        done
        ${lib.optionalString pkgs.stdenv.hostPlatform.isDarwin ''
          source "$ZSH/plugins/macos/macos.plugin.zsh"
        ''}

        source ${pkgs.zsh-defer}/share/zsh-defer/zsh-defer.plugin.zsh
        zsh-defer source "$ZSH/plugins/kubectl/kubectl.plugin.zsh"
        zsh-defer source ${abbr}/zsh-abbr.plugin.zsh
        zsh-defer source ${abbr}/zsh-job-queue/zsh-job-queue.plugin.zsh
        zsh-defer source ${pkgs.zsh-autosuggestions}/share/zsh-autosuggestions/zsh-autosuggestions.zsh
        zsh-defer source ${pkgs.zsh-history-substring-search}/share/zsh-history-substring-search/zsh-history-substring-search.zsh

        # not covered by programs.zsh.history
        setopt INC_APPEND_HISTORY
        setopt PUSHD_IGNORE_DUPS

        # Move to directories without cd
        setopt autocd

        # Load custom configs
        for file in $HOME/.config/zsh/conf.d/*.zsh; do
          [ -r "$file" ] && source "$file"
        done

        # Load aliases
        if [ -f ~/.aliases ]; then
          source ~/.aliases
        fi

        # Deduplicate paths
        typeset -gU cdpath fpath mailpath path
      '')

      (lib.mkOrder 851 "source ${zoxideInit}")

      (lib.mkOrder 990 ''
        source ${worktrunkInit}
        if [[ "$TERM" != "dumb" && "$TERM" != "linux" ]]; then
          source ${starshipInit}
        fi
      '')

      (lib.mkOrder 1010 "source ${direnvInit}")

      # Rex puts its CLI first on PATH; the startup above reorders PATH.
      # https://www.superlogical.com/rex/docs/automate/cli#nix
      (lib.mkOrder 1500 ''
        if [ -n "$REX_BIN_DIR" ]; then
          export PATH="$REX_BIN_DIR:$PATH"
        fi
      '')
    ];

    profileExtra = ''
      # init homebrew
      if [[ $OSTYPE == darwin* ]]; then
        if [ -e "/opt/homebrew/bin/brew" ]; then
          eval "$(/opt/homebrew/bin/brew shellenv)"
        elif [ -e "/usr/local/bin/brew" ]; then
          eval "$(/usr/local/bin/brew shellenv)"
        fi
      fi

      # export HOMEBREW_NO_ENV_HINTS=true
      if type brew &>/dev/null; then
        FPATH="''${HOMEBREW_PREFIX:-$(brew --prefix)}/share/zsh/site-functions:''${FPATH}"
      fi

      # better defaults
      if [[ $OSTYPE == darwin* ]]; then
        export BROWSER='open'
      fi

      # Preferred editor for local and remote sessions
      if [[ -n $SSH_CONNECTION ]]; then
        export EDITOR='vim'
      else
        if type code >/dev/null 2>&1; then
          export EDITOR='code --wait'
        else
          export EDITOR='nano'
        fi
      fi

      export VISUAL='nano'
      export PAGER='less'

      # Language
      if [ -z "$LANG" ]; then
        export LANG='en_US.UTF-8'
      fi

      # CLI colors
      export CLICOLOR=1
      export LSCOLORS=gxBxhxDxfxhxhxhxhxcxcx

      # Set the default Less options.
      export LESS='-F -g -i -M -R -S -w -X -z-4'
      # Set the Less input preprocessor.
      # Try both `lesspipe` and `lesspipe.sh` as either might exist on a system.
      if (( $#commands[(i)lesspipe(|.sh)] )); then
        export LESSOPEN="| /usr/bin/env $commands[(i)lesspipe(|.sh)] %s 2>&-"
      fi

      # Environment setup
      if [ -f ~/.envfile ]; then
        source ~/.envfile
      fi
    '';
  };
}
