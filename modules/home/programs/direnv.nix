{ config, ... }:

{
  programs.direnv = {
    enable = true;
    nix-direnv.enable = true;
    enableBashIntegration = true;
    # Use the hook from zsh.nix until Home Manager builds it once per package.
    # https://github.com/nix-community/home-manager/pull/10307
    enableZshIntegration = false;
    config.whitelist.prefix = [ "${config.home.homeDirectory}/projects/" ];
  };
}
