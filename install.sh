#!/bin/sh
# Install the session-caffeinate OpenCode plugin for the current user.
#
# From a repository checkout this copies the src files (or links the src
# directory) into the OpenCode plugins directory. Run on its own, for example
# piped from curl, it installs the plugin files from the latest GitHub release.
#
# Usage:
#   ./install.sh              install the plugin into the OpenCode config directory
#   ./install.sh --link       symlink this checkout's src directory (for development)
#   ./install.sh --uninstall  remove the installed plugin
#
# Environment:
#   OPENCODE_CONFIG_DIR              OpenCode config directory
#                                    (default: ${XDG_CONFIG_HOME:-$HOME/.config}/opencode)
#   OPENCODE_CAFFEINATE_RELEASE_URL  Release asset URL used when not run from a checkout

set -eu

PLUGIN_ID="session-caffeinate"
PLUGIN_FILES="index.ts inhibitor.ts manager.ts rpc.ts service.ts tracker.ts tui.ts tui-update.ts update.ts updater.ts version.ts"
DEFAULT_RELEASE_URL="https://github.com/henrygraesberg/opencode-caffeinate/releases/latest/download/session-caffeinate.tar.gz"
RELEASE_URL="${OPENCODE_CAFFEINATE_RELEASE_URL:-$DEFAULT_RELEASE_URL}"
CONFIG_DIR="${OPENCODE_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode}"
PLUGINS_DIR="$CONFIG_DIR/plugins"
TARGET="$PLUGINS_DIR/$PLUGIN_ID"

usage() {
  cat <<EOF
Install, update, or remove the session-caffeinate OpenCode plugin.

Usage:
  ./install.sh              install the plugin into the OpenCode config directory
  ./install.sh --link       symlink this checkout's src directory (for development)
  ./install.sh --uninstall  remove the installed plugin
  ./install.sh --help       show this help

Run from a checkout to copy (or link) its src files. Run on its own, for
example piped from curl, to install the plugin files from the latest GitHub
release.

Options:
  --release-url <url>  Release asset to download when not run from a checkout
                       (default: $DEFAULT_RELEASE_URL)

Environment:
  OPENCODE_CONFIG_DIR              Override the OpenCode config directory
                                   (default: \${XDG_CONFIG_HOME:-\$HOME/.config}/opencode)
  OPENCODE_CAFFEINATE_RELEASE_URL  Same as --release-url
EOF
}

mode="copy"
while [ $# -gt 0 ]; do
  case "$1" in
    --link) mode="link"; shift ;;
    --uninstall) mode="uninstall"; shift ;;
    --release-url)
      if [ $# -lt 2 ]; then
        echo "install.sh: --release-url requires a URL" >&2
        exit 1
      fi
      RELEASE_URL="$2"
      shift 2
      ;;
    --release-url=*) RELEASE_URL="${1#--release-url=}"; shift ;;
    -h|--help) usage; exit 0 ;;
    *)
      echo "install.sh: unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [ "$mode" = "uninstall" ]; then
  if [ -e "$TARGET" ] || [ -L "$TARGET" ]; then
    rm -rf -- "$TARGET"
    echo "Removed $TARGET"
  else
    echo "Nothing to remove at $TARGET"
  fi
  exit 0
fi

case "$(uname -s)" in
  Darwin|Linux|MINGW*|MSYS*|CYGWIN*) ;;
  *)
    echo "install.sh: note: sleep inhibition is only implemented for macOS, Linux, and Windows; systems will not be kept awake here." >&2
    ;;
esac

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

is_checkout=1
for file in $PLUGIN_FILES; do
  if [ ! -f "$SCRIPT_DIR/src/$file" ]; then
    is_checkout=0
    break
  fi
done

if [ "$is_checkout" = "1" ] && [ "$SCRIPT_DIR" = "$TARGET" ]; then
  echo "install.sh: $TARGET is this checkout; nothing to do." >&2
  exit 1
fi

if [ "$is_checkout" = "1" ]; then
  mkdir -p "$PLUGINS_DIR"
  rm -rf -- "$TARGET"

  if [ "$mode" = "link" ]; then
    ln -s -- "$SCRIPT_DIR/src" "$TARGET"
    echo "Linked $TARGET -> $SCRIPT_DIR/src"
  else
    mkdir -p "$TARGET"
    for file in $PLUGIN_FILES; do
      cp -- "$SCRIPT_DIR/src/$file" "$TARGET/$file"
    done
    echo "Installed $TARGET"
  fi
else
  if [ "$mode" = "link" ]; then
    echo "install.sh: --link only works when run from a repository checkout" >&2
    exit 1
  fi

  if ! command -v tar >/dev/null 2>&1; then
    echo "install.sh: tar is required to unpack the release archive" >&2
    exit 1
  fi
  if ! command -v curl >/dev/null 2>&1 && ! command -v wget >/dev/null 2>&1; then
    echo "install.sh: curl or wget is required to download $RELEASE_URL" >&2
    exit 1
  fi

  TMP_DIR=$(mktemp -d)
  trap 'rm -rf -- "$TMP_DIR"' 0
  trap 'exit 1' 1 2 15
  ARCHIVE="$TMP_DIR/session-caffeinate.tar.gz"

  echo "Downloading $RELEASE_URL"
  if command -v curl >/dev/null 2>&1; then
    if ! curl -fsSL "$RELEASE_URL" -o "$ARCHIVE"; then
      echo "install.sh: failed to download $RELEASE_URL" >&2
      exit 1
    fi
  else
    if ! wget -qO "$ARCHIVE" "$RELEASE_URL"; then
      echo "install.sh: failed to download $RELEASE_URL" >&2
      exit 1
    fi
  fi

  mkdir -p "$PLUGINS_DIR"
  rm -rf -- "$TARGET"
  mkdir -p "$TARGET"

  if ! tar -xzf "$ARCHIVE" -C "$TARGET"; then
    rm -rf -- "$TARGET"
    echo "install.sh: failed to extract the release archive from $RELEASE_URL" >&2
    exit 1
  fi

  for file in $PLUGIN_FILES; do
    if [ ! -f "$TARGET/$file" ]; then
      rm -rf -- "$TARGET"
      echo "install.sh: $RELEASE_URL does not contain $file" >&2
      exit 1
    fi
  done
  echo "Installed $TARGET"
fi

echo "OpenCode discovers plugins in $PLUGINS_DIR automatically. Check with: opencode plugin list"
