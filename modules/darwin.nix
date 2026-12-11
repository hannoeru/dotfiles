# Shared nix-darwin system configuration for all Macs.
# Machine facts come from machines.nix via the `machine` module argument.
{
  pkgs,
  lib,
  machine,
  nanorc,
  skillInputs,
  ...
}:

let
  sharedCasks = [
    "ghostty@tip"
    "google-chrome"
    "google-japanese-ime"
    "input-source-pro"
    "karabiner-elements"
    "slack"
    "abue-ammar/tinycast/tinycast"
    "visual-studio-code"
    "zen"
  ];

  personalCasks = [
    "1password"
    "1password-cli"
    "alt-tab"
    "appcleaner"
    "google-drive"
    "keka"
    "mos"
    "qlmarkdown"
    "quicklook-video"
    "spotify"
    "syntax-highlight"
    "thaw"
  ];

  churnFolders = [
    "Library/Caches"
    "Library/pnpm"
    "Library/Application Support/Claude"
    "Library/Application Support/Codex"
    "Library/Application Support/Cursor"
    "Library/Application Support/Antigravity"
    ".claude"
    ".codex"
    ".cursor"
    ".gemini"
    ".grok"
    ".cache"
    ".npm"
    ".local/share/mise"
    ".vscode"
    ".vscode-insiders"
    "Library/Application Support/Code"
    "Library/Developer/Xcode/DerivedData"
    "Library/Developer/CoreSimulator"
  ];

  personalBackupExclusions = [
    "Downloads"
    "Creative Cloud Files"
    "Music/Music/Media.localized/Music"
    "Applications (Parallels)"
  ];
in
{
  nixpkgs.hostPlatform = "aarch64-darwin";

  # Input is unfree: free for private use, and accepting its license is
  # required to build it. https://input.djr.com/license/
  nixpkgs.config = {
    allowUnfreePredicate = pkg: lib.getName pkg == "input-fonts";
    input-fonts.acceptLicense = true;
  };

  # Installed into /Library/Fonts/Nix Fonts by nix-darwin.
  fonts.packages = with pkgs; [
    input-fonts
    nerd-fonts.meslo-lg
  ];

  # The host name is not managed when unset; the machine keeps its own.
  networking.hostName = machine.hostname or null;
  system.primaryUser = machine.username;
  system.stateVersion = 7;

  users.users.${machine.username} = {
    name = machine.username;
    home = "/Users/${machine.username}";
    shell = pkgs.zsh;
  };
  environment.shells = [ pkgs.zsh ];

  # Keep Touch ID for sudo.
  security.pam.services.sudo_local.touchIdAuth = true;

  # The application firewall is off on a fresh macOS install.
  networking.applicationFirewall = {
    enable = true;
    enableStealthMode = true;
  };

  # Remote Login (sshd): key-only login, Ed25519 host key only.
  # Per-machine toggle (machines.nix); false actively turns sshd off.
  services.openssh = {
    enable = machine.enableSsh;
    hostKeys = [
      {
        type = "ed25519";
        path = "/etc/ssh/ssh_host_ed25519_key";
      }
    ];
    extraConfig = ''
      PasswordAuthentication no
      KbdInteractiveAuthentication no
      PermitRootLogin no
      PubkeyAuthentication yes
      PubkeyAcceptedAlgorithms ssh-ed25519
    '';
  };

  # Nix is installed by the Determinate installer, which manages the
  # daemon itself; nix-darwin must not manage it.
  nix.enable = false;

  # Skip the darwin manual: its options.json build triggers a Nix
  # warning about an unreferenced source path, and the docs are read
  # online anyway.
  documentation.enable = false;

  system.defaults = {
    NSGlobalDomain = {
      AppleInterfaceStyle = "Dark";
      KeyRepeat = 1;
      InitialKeyRepeat = 30;
      AppleKeyboardUIMode = 3;
      AppleShowAllExtensions = true;
      # Key repeat instead of the accent-character popup.
      ApplePressAndHoldEnabled = false;
    };

    dock = {
      tilesize = 16;
      mineffect = "scale";
      minimize-to-application = true;
      autohide = true;
      autohide-delay = 1000.0;
      launchanim = false;
      show-recents = false;
      expose-group-apps = true;
    };

    finder = {
      ShowPathbar = true;
      ShowStatusBar = true;
      FXPreferredViewStyle = "Nlsv";
      _FXSortFoldersFirst = true;
      _FXSortFoldersFirstOnDesktop = true;
      FXDefaultSearchScope = "SCcf";
      FXEnableExtensionChangeWarning = false;
      NewWindowTarget = "Home";
    };

    screencapture = {
      # Absolute path: macOS does not expand ~ in this preference.
      location = "/Users/${machine.username}/Desktop/Screenshots";
    };

    WindowManager.EnableStandardClickToShowDesktop = false;

    controlcenter.BatteryShowPercentage = true;

    menuExtraClock = {
      ShowDate = 1;
      ShowDayOfWeek = true;
      ShowSeconds = true;
    };

    ActivityMonitor.IconType = 5;

    CustomUserPreferences = {
      NSGlobalDomain = {
        AppleLanguages = machine.languages;
        AppleLocale = "ja_JP@currency=JPY";
      };
      "com.apple.dock".no-bouncing = true;
      "com.apple.TimeMachine".DoNotOfferNewDisksForBackup = true;
      "com.apple.SoftwareUpdate" = {
        # Daily, not the factory weekly.
        ScheduleFrequency = 1;
      };
      "com.apple.commerce".AutoUpdateRestartRequired = true;
      "com.google.Chrome".AppleEnableSwipeNavigateWithScrolls = false;
      "com.google.Chrome.canary".AppleEnableSwipeNavigateWithScrolls = false;
      # Only keys whose stored values the app wrote itself. Set the other
      # Rex settings in the app.
      "com.superlogical.rex" = {
        "Workspace.tabStyle" = "vertical";
        "Workspace.sidebarPosition" = "left";
        "Workspace.inactivePaneFadeMode" = "both";
      };
    };
  };

  # Per-host preference without a typed option. Must run inside one of the
  # enumerated activation scripts; custom names are never invoked.
  system.activationScripts.postActivation.text = ''
    uid="$(id -u ${machine.username})"
    launchctl asuser "$uid" sudo -u ${machine.username} \
      defaults -currentHost write com.apple.ImageCapture disableHotPlug -bool true
    # 18 shows the Battery module in the menu bar, 24 hides it.
    launchctl asuser "$uid" sudo -u ${machine.username} \
      defaults -currentHost write com.apple.controlcenter Battery -int 18

    for folder in ${
      lib.escapeShellArgs (churnFolders ++ lib.optionals machine.personal personalBackupExclusions)
    }; do
      path="/Users/${machine.username}/$folder"
      if [ -L "$path" ]; then
        echo "warning: $path is a symlink; exclude its target instead" >&2
        continue
      fi
      [ -d "$path" ] || continue
      if ! /usr/libexec/PlistBuddy -c 'Print :SkipPaths' /Library/Preferences/com.apple.TimeMachine.plist 2>/dev/null \
        | grep -Fxq "    $path"; then
        tmutil addexclusion -p "$path" \
          || echo "warning: could not exclude $path from Time Machine; give the terminal Full Disk Access" >&2
      fi
    done

    for folder in ${lib.escapeShellArgs churnFolders}; do
      path="/Users/${machine.username}/$folder"
      [ -d "$path" ] && [ ! -L "$path" ] || continue
      if [ -n "$(launchctl asuser "$uid" sudo -u ${machine.username} \
        mdfind -onlyin "$path" 'kMDItemContentTypeTree == "public.item"' 2>/dev/null | head -n 1)" ]; then
        echo "warning: Spotlight indexes $path; add it in System Settings > Spotlight > Search Privacy" >&2
      fi
    done
  '';

  homebrew = {
    enable = true;
    taps = [
      {
        name = "abue-ammar/tinycast";
        trusted = true;
      }
    ];
    onActivation = {
      autoUpdate = true;
      upgrade = false;
      cleanup = "none";
    };

    # CLI tools come from nixpkgs; Homebrew keeps only what Nix cannot
    # provide: GUI apps and the keg-only formulae whose paths
    # ~/.envfile adds to PATH. VS Code extensions are not managed here.
    brews = [
      "curl"
      "openssl@3"
      "grep"
    ];

    casks = sharedCasks ++ lib.optionals machine.personal personalCasks;
  };

  home-manager = {
    useGlobalPkgs = true;
    useUserPackages = true;
    backupFileExtension = "backup";
    extraSpecialArgs = { inherit machine nanorc skillInputs; };
    users.${machine.username} = {
      imports = [ ./home ];
    };
  };
}
