{ machine, pkgs, ... }:

let
  gh-pr-artifact = pkgs.buildGoModule (finalAttrs: {
    pname = "gh-pr-artifact";
    version = "0.5.1";

    src = pkgs.fetchFromGitHub {
      owner = "github";
      repo = "gh-pr-artifact";
      tag = "v${finalAttrs.version}";
      hash = "sha256-dhGbMOHe7HMd13Tw+r9sNnRVd/uQ0Awl8AHurOLXfho=";
    };

    vendorHash = "sha256-LBa/sMpbPbgMGct6BkKrjWm6QEHM/9PDikChx+ZNSKs=";
    ldflags = [ "-X=main.version=v${finalAttrs.version}" ];
  });
in
{
  programs.gh = {
    enable = true;
    gitCredentialHelper.enable = true;
    extensions = with pkgs; [
      gh-actions-lock
      gh-poi
      gh-pr-artifact
      gh-stack
    ];
    settings = {
      git_protocol = "https";
      expiring_credentials = "enabled";
      editor = if machine.os == "darwin" then "code --wait" else "nano";
      aliases = {
        co = "pr checkout";
      };
    };
  };
}
