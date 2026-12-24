#!/bin/sh
# Install the opencode-caffeinate OpenCode plugin for the current user.
#
# From a repository checkout this copies (or links) the checkout into the
# OpenCode plugins directory. Run on its own, for example piped from curl, it
# clones the repository there instead.
#
# Usage:
#   ./install.sh              copy the plugin into the OpenCode config directory
#   ./install.sh --link       symlink this checkout's src directory (for development)
#   ./install.sh --uninstall  remove the installed plugin
#
# Environment:
#   OPENCODE_CONFIG_DIR      OpenCode config directory
#                            (default: ${XDG_CONFIG_HOME:-$HOME/.config}/opencode)
#   OPENCODE_CAFFEINATE_REPO  Git URL to clone when not run from a checkout

set -eu

PLUGIN_ID="session-caffeinate"
PLUGIN_FILES="index.ts inhibitor.ts manager.ts tracker.ts"
DEFAULT_REPO_URL="https://github.com/henrygraesberg/opencode-caffeinate.git"
REPO_URL="${OPENCODE_CAFFEINATE_REPO:-$DEFAULT_REPO_URL}"
CONFIG_DIR="${OPENCODE_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode}"
PLUGINS_DIR="$CONFIG_DIR/plugins"
TARGET="$PLUGINS_DIR/$PLUGIN_ID"

usage() {
  cat <<EOF
Install, update, or remove the session-caffeinate OpenCode plugin.

Usage:
  ./install.sh              copy the plugin into the OpenCode config directory
  ./install.sh --link       symlink this checkout's src directory (for development)
  ./install.sh --uninstall  remove the installed plugin
  ./install.sh --help       show this help

Run from a checkout to copy (or link) that checkout's src files. Run on its own, for
example piped from curl, to clone the repository into the plugins directory.

Options:
  --repo <url>  Git URL to clone when not run from a checkout
                (default: $DEFAULT_REPO_URL)

Environment:
  OPENCODE_CONFIG_DIR      Override the OpenCode config directory
                           (default: \${XDG_CONFIG_HOME:-\$HOME/.config}/opencode)
  OPENCODE_CAFFEINATE_REPO  Same as --repo
EOF
}

mode="copy"
while [ $# -gt 0 ]; do
  case "$1" in
    --link) mode="link"; shift ;;
    --uninstall) mode="uninstall"; shift ;;
    --repo)
      if [ $# -lt 2 ]; then
        echo "install.sh: --repo requires a URL" >&2
        exit 1
      fi
      REPO_URL="$2"
      shift 2
      ;;
    --repo=*) REPO_URL="${1#--repo=}"; shift ;;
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

  if ! command -v git >/dev/null 2>&1; then
    echo "install.sh: git is required to clone $REPO_URL; install git or run from a checkout" >&2
    exit 1
  fi

  mkdir -p "$PLUGINS_DIR"

  # Replace a development symlink with a real clone.
  if [ -L "$TARGET" ]; then
    rm -rf -- "$TARGET"
  fi

  if [ -d "$TARGET/.git" ]; then
    echo "Updating $TARGET"
    if ! git -C "$TARGET" pull --ff-only; then
      echo "install.sh: failed to update $TARGET; remove it and run again" >&2
      exit 1
    fi
  else
    rm -rf -- "$TARGET"
    echo "Cloning $REPO_URL"
    if ! git clone --depth 1 -- "$REPO_URL" "$TARGET"; then
      rm -rf -- "$TARGET"
      echo "install.sh: failed to clone $REPO_URL" >&2
      exit 1
    fi
  fi

  if [ ! -f "$TARGET/src/index.ts" ]; then
    echo "install.sh: $REPO_URL does not look like the opencode-caffeinate repository" >&2
    rm -rf -- "$TARGET"
    exit 1
  fi
  echo "Installed $TARGET"
fi

echo "OpenCode discovers plugins in $PLUGINS_DIR automatically. Check with: opencode plugin list"
