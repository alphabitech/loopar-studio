#!/bin/sh
# Installs Loopar Studio, the program `loopar`, for this user:
#
#   curl -fsSL https://github.com/alphabitech/loopar-studio/releases/latest/download/install.sh | sh
#
# It goes in ~/.loopar/bin, which is added to the terminal's PATH. Loopar runs
# on Bun: if it isn't here, it is installed too, with its own installer.
# Nothing asks for sudo. Again brings the last version (as `loopar upgrade`).
set -eu

FROM="${LOOPAR_DOWNLOAD:-https://github.com/alphabitech/loopar-studio/releases/latest/download}"
DIR="${LOOPAR_HOME:-$HOME/.loopar}/bin"

say() { printf '%s\n' "$*"; }
fail() { printf 'Loopar Studio was not installed: %s\n' "$*" >&2; exit 1; }
has() { command -v "$1" >/dev/null 2>&1; }

main() {
  has curl || fail "it needs curl."
  has tar || fail "it needs tar."
  case "$(uname -s)" in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    *) fail "there is none made for $(uname -s). On Windows, use it inside WSL." ;;
  esac
  case "$(uname -m)" in
    arm64 | aarch64) arch=arm64 ;;
    x86_64 | amd64) arch=x64 ;;
    *) fail "there is none made for $(uname -m)." ;;
  esac
  # A terminal that runs as Intel on an Apple chip.
  if [ "$os-$arch" = darwin-x64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = 1 ]; then arch=arm64; fi
  if [ "$os" = linux ] && [ -f /etc/alpine-release ]; then fail "Alpine (musl) isn't supported: use a Linux with glibc (Debian, Ubuntu, Fedora…)."; fi

  name="loopar-$os-$arch.tar.gz"
  tmp=$(mktemp -d)
  trap 'rm -rf "$tmp"' EXIT
  say "Bringing Loopar Studio for $os $arch..."
  curl -fsSL "$FROM/SHA256SUMS" -o "$tmp/SHA256SUMS" || fail "$FROM can't be reached, or has no version published yet."
  if [ -t 2 ]; then curl -fL --progress-bar "$FROM/$name" -o "$tmp/$name" || fail "it couldn't be downloaded."
  else curl -fsSL "$FROM/$name" -o "$tmp/$name" || fail "it couldn't be downloaded."; fi

  want=$(awk -v n="$name" '$2 == n { print $1 }' "$tmp/SHA256SUMS")
  if has sha256sum; then got=$(sha256sum "$tmp/$name" | cut -d' ' -f1); else got=$(shasum -a 256 "$tmp/$name" | cut -d' ' -f1); fi
  [ -n "$want" ] && [ "$want" = "$got" ] || fail "what came isn't what was published."

  tar -xzf "$tmp/$name" -C "$tmp"
  mkdir -p "$DIR"
  chmod +x "$tmp/loopar"
  version=$("$tmp/loopar" --version) || fail "it doesn't run on this machine."
  # Over the one in use, if there is one: whoever has it open keeps the old one.
  mv -f "$tmp/loopar" "$DIR/loopar.new" && mv -f "$DIR/loopar.new" "$DIR/loopar"
  say "✓ Loopar Studio $version in $DIR/loopar"

  if ! has bun && [ ! -x "$HOME/.bun/bin/bun" ]; then
    say "Loopar runs on Bun, and it isn't here. Installing it (https://bun.sh)…"
    if has bash && has unzip; then curl -fsSL https://bun.sh/install | bash || true
    else say "! Its installer needs bash and unzip."; fi
    [ -x "$HOME/.bun/bin/bun" ] || has bun || say "! Bun couldn't be installed. Do it by hand:  curl -fsSL https://bun.sh/install | bash"
  fi
  for bun in "$(command -v bun || true)" "$HOME/.bun/bin/bun"; do
    [ -n "$bun" ] && [ -x "$bun" ] || continue
    if "$bun" --version | awk -F. '{ exit !($1 > 1 || ($1 == 1 && $2 >= 5)) }'; then old=; break; fi
    old=$("$bun" --version)
  done
  [ -z "${old:-}" ] || say "! Bun $old is here, and Loopar needs 1.5: \"loopar install\" brings it up to date."
  has git || say "! git isn't installed, and it is what brings a Loopar: install it before \"loopar install\"."

  case "${SHELL:-}" in
    */zsh) rc="${ZDOTDIR:-$HOME}/.zshrc" ;;
    */bash) rc="$HOME/.bashrc"; [ "$os" = darwin ] && rc="$HOME/.bash_profile" ;;
    */fish) rc="${XDG_CONFIG_HOME:-$HOME/.config}/fish/config.fish" ;;
    *) rc="$HOME/.profile" ;;
  esac
  case "$rc" in *.fish) line="fish_add_path --move \"$DIR\"" ;; *) line="export PATH=\"$DIR:\$PATH\"" ;; esac
  other=$(command -v loopar || true)
  if [ "$other" = "$DIR/loopar" ]; then say "" && say "Open it with:  loopar"; return; fi
  [ -z "$other" ] || say "! \"loopar\" was another program until now: $other"
  if ! grep -qsF "$line" "$rc"; then
    mkdir -p "$(dirname "$rc")"
    printf '\n# Loopar Studio\n%s\n' "$line" >> "$rc"
    say "✓ Added to $rc"
  fi
  say ""
  say "Open a new terminal, or run this in this one:"
  say "  $line"
  say "Then:  loopar"
}

# At the end, so that half a download does nothing.
main
