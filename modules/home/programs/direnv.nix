{ config, ... }:

{
  programs.direnv = {
    enable = true;
    nix-direnv.enable = true;
    enableBashIntegration = true;
    enableZshIntegration = false;
    config.whitelist.prefix = [ "${config.home.homeDirectory}/projects/" ];
  };
}
