# Keep the name ls for native completion and Oh My Zsh's sudo shortcut.
if (( $+aliases[ls] )); then
  unalias ls
fi

function ls {
  local -a defaults=(-g --icons=auto) args
  local arg flag sort_by
  local -i reverse=0 operands=0

  for arg in "$@"; do
    if (( operands )); then
      args+=("$arg")
      continue
    fi
    case $arg in
      --) operands=1; args+=(--) ;;
      --reverse) reverse=1 ;;
      --sort|--sort=*) sort_by=explicit; args+=("$arg") ;;
      --*|-) args+=("$arg") ;;
      -*)
        for flag in ${(s::)arg[2,-1]}; do
          case $flag in
            [1aAdlR]) args+=("-$flag") ;;
            F) args+=(--classify=always) ;;
            h) args+=(--binary) ;;
            r) reverse=1 ;;
            # eza -t selects a timestamp field. Track ls-style sorting upstream.
            # https://github.com/eza-community/eza/pull/1915
            t) sort_by=age ;;
            S) sort_by=size ;;
            *) command ls "$@"; return ;;
          esac
        done
        ;;
      *) args+=("$arg") ;;
    esac
  done

  case $sort_by in
    '') defaults+=(--group-directories-first) ;;
    age) defaults+=(--sort=age) ;;
    # eza sorts by size smallest first. ls -S puts the largest first.
    size) defaults+=(--sort=size); reverse=$(( !reverse )) ;;
  esac
  (( reverse )) && defaults+=(--reverse)
  command eza "${defaults[@]}" "${args[@]}"
}
