#!/bin/sh
# Installs `loopar`, the command that installs and updates Loopar, for this user:
#
#   curl -fsSL https://loopar.build/install | sh
#   curl -fsSL https://loopar.build/install | sh -s my-project     and a Loopar with it
#
# It goes in ~/.loopar, with the Bun it runs on, and is added to the terminal's
# PATH. Only curl, git and tar are needed; nothing asks for sudo. Again brings
# the last version (as `loopar upgrade`).
#
# From a checkout (sh install.sh), `loopar` is the one of that folder.
set -eu

BUN=1.5.0
SOURCE="${LOOPAR_MANAGER:-https://github.com/alphabitech/loopar-studio.git}"
NPM="${LOOPAR_BUN_FROM:-https://registry.npmjs.org}"
HERE="${LOOPAR_HOME:-$HOME/.loopar}"
DIR="$HERE/bin"

say() { printf '%s\n' "$*"; }
fail() { printf 'loopar was not installed: %s\n' "$*" >&2; exit 1; }
has() { command -v "$1" >/dev/null 2>&1; }

bring_bun() {
  case "$(uname -s)" in
    Darwin) os=darwin ;;
    Linux) os=linux ;;
    *) fail "there is no Loopar for $(uname -s). On Windows, use it inside WSL." ;;
  esac
  case "$(uname -m)" in
    arm64 | aarch64) kind=aarch64 ;;
    x86_64 | amd64) kind=x64 ;;
    *) fail "there is no Bun for $(uname -m)." ;;
  esac
  # A terminal that runs as Intel on an Apple chip.
  if [ "$os-$kind" = darwin-x64 ] && [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || echo 0)" = 1 ]; then kind=aarch64; fi
  if [ "$os" = linux ] && ls /lib/ld-musl-* >/dev/null 2>&1; then kind="$kind-musl"; fi
  # Processors from before 2013 need the one without AVX2.
  case "$kind" in x64*)
    if [ "$os" = linux ]; then grep -qi avx2 /proc/cpuinfo || kind="$kind-baseline"
    else sysctl -n machdep.cpu.leaf7_features 2>/dev/null | grep -qi avx2 || kind="$kind-baseline"; fi ;;
  esac

  name="bun-$os-$kind"
  curl -fsSL "$NPM/@oven/$name/$BUN" -o "$tmp/bun.json" || fail "$NPM can't be reached."
  want=$(sed -n 's/.*"shasum":"\([0-9a-f]*\)".*/\1/p' "$tmp/bun.json")
  url="$NPM/@oven/$name/-/$name-$BUN.tgz"
  if [ -t 2 ]; then curl -fL --progress-bar "$url" -o "$tmp/bun.tgz" || fail "Bun couldn't be downloaded."
  else curl -fsSL "$url" -o "$tmp/bun.tgz" || fail "Bun couldn't be downloaded."; fi
  if has sha1sum; then got=$(sha1sum "$tmp/bun.tgz" | cut -d' ' -f1); else got=$(shasum -a 1 "$tmp/bun.tgz" | cut -d' ' -f1); fi
  [ -n "$want" ] && [ "$want" = "$got" ] || fail "the Bun that came isn't the one that was published."
  tar -xzf "$tmp/bun.tgz" -C "$tmp"
  chmod +x "$tmp/package/bin/bun"
  [ "$("$tmp/package/bin/bun" --version)" = "$BUN" ] || fail "Bun doesn't run on this machine."
  mkdir -p "$HERE/bun/$BUN"
  mv -f "$tmp/package/bin/bun" "$HERE/bun/$BUN/bun"
}

main() {
  has curl || fail "it needs curl."
  has tar || fail "it needs tar."
  has git || fail "it needs git, that is what brings Loopar."
  mkdir -p "$DIR"
  # Beside where it goes: moving it there is one step.
  tmp=$(mktemp -d "$HERE/.new-XXXXXX")
  trap 'rm -rf "$tmp"' EXIT

  if [ ! -x "$HERE/bun/$BUN/bun" ]; then say "Bringing Bun $BUN, that Loopar runs on..."; bring_bun; fi

  case "$0" in */install.sh) own=$(cd "$(dirname "$0")" && pwd) ;; *) own="" ;; esac
  if [ -n "$own" ] && [ -f "$own/manager/loopar.ts" ]; then code="$own/manager"
  else
    say "Bringing loopar..."
    git clone --quiet --depth 1 "$SOURCE" "$tmp/manager" || fail "$SOURCE can't be reached."
    [ -f "$tmp/manager/manager/loopar.ts" ] || fail "$SOURCE doesn't have it."
    [ ! -e "$HERE/manager" ] || mv "$HERE/manager" "$tmp/before"
    mv "$tmp/manager" "$HERE/manager"
    code="$HERE/manager/manager"
  fi
  version=$("$HERE/bun/$BUN/bun" --no-env-file --config=/dev/null "$code/loopar.ts" --version) || fail "it doesn't run on this machine."

  # As manager/src/own.ts writes it.
  cat > "$DIR/loopar.new" <<END
#!/bin/sh
# Loopar's manager. \`loopar help\` tells what it does; \`loopar upgrade\` writes this again.
exec "$HERE/bun/$BUN/bun" --no-env-file --config=/dev/null "$code/loopar.ts" "\$@"
END
  chmod +x "$DIR/loopar.new"
  mv -f "$DIR/loopar.new" "$DIR/loopar"
  say "✓ loopar $version"

  case "${SHELL:-}" in
    */zsh) rc="${ZDOTDIR:-$HOME}/.zshrc" ;;
    */bash) rc="$HOME/.bashrc"; [ "$(uname -s)" = Darwin ] && rc="$HOME/.bash_profile" ;;
    */fish) rc="${XDG_CONFIG_HOME:-$HOME/.config}/fish/config.fish" ;;
    *) rc="$HOME/.profile" ;;
  esac
  case "$rc" in *.fish) line="fish_add_path --move \"$DIR\"" ;; *) line="export PATH=\"$DIR:\$PATH\"" ;; esac
  other=$(command -v loopar || true)
  ready=
  if [ -n "$other" ] && [ "$(cat "$other" 2>/dev/null | head -c 4096 | cksum)" = "$(cksum < "$DIR/loopar")" ]; then ready=1
  else
    [ -z "$other" ] || say "! \"loopar\" was another program until now: $other"
    if ! grep -qsF "$line" "$rc"; then
      mkdir -p "$(dirname "$rc")"
      printf '\n# Loopar\n%s\n' "$line" >> "$rc"
      say "✓ Added to $rc"
    fi
  fi

  if [ $# -gt 0 ]; then say ""; "$DIR/loopar" install "$@" </dev/null; fi
  say ""
  if [ -z "$ready" ]; then
    say "Open a new terminal, or run this in this one:"
    say "  $line"
  fi
  [ $# -gt 0 ] || say "A new Loopar:  loopar install my-project     The ones there are:  loopar"
}

# At the end, so that half a download does nothing.
main "$@"
