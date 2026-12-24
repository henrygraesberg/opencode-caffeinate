#!/bin/sh
# Install the opencode-caffeinate OpenCode plugin for the current user.
#
# Usage:
#   ./install.sh              copy the plugin into the OpenCode config directory
#   ./install.sh --link       symlink this checkout instead (for development)
#   ./install.sh --uninstall  remove the installed plugin
#
# Environment:
#   OPENCODE_CONFIG_DIR  OpenCode config directory
#                        (default: ${XDG_CONFIG_HOME:-$HOME/.config}/opencode)

set -eu

PLUGIN_ID="opencode-caffeinate"
PLUGIN_FILES="index.ts manager.ts tracker.ts"
CONFIG_DIR="${OPENCODE_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode}"
PLUGINS_DIR="$CONFIG_DIR/plugins"
TARGET="$PLUGINS_DIR/$PLUGIN_ID"

usage() {
  cat <<'EOF'
Install or remove the opencode-caffeinate OpenCode plugin.

Usage:
  ./install.sh              copy the plugin into the OpenCode config directory
  ./install.sh --link       symlink this checkout instead (for development)
  ./install.sh --uninstall  remove the installed plugin
  ./install.sh --help       show this help

Environment:
  OPENCODE_CONFIG_DIR  Override the OpenCode config directory
                       (default: ${XDG_CONFIG_HOME:-$HOME/.config}/opencode)
EOF
}

mode="copy"
for arg in "$@"; do
  case "$arg" in
    --link) mode="link" ;;
    --uninstall) mode="uninstall" ;;
    -h|--help) usage; exit 0 ;;
    *)
      echo "install.sh: unknown argument: $arg" >&2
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

SOURCE_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

if [ "$SOURCE_DIR" = "$TARGET" ]; then
  echo "install.sh: $TARGET is this checkout; nothing to do." >&2
  exit 1
fi

for file in $PLUGIN_FILES; do
  if [ ! -f "$SOURCE_DIR/$file" ]; then
    echo "install.sh: missing $file in $SOURCE_DIR; run this script from the repository checkout." >&2
    exit 1
  fi
done

if [ "$(uname -s)" != "Darwin" ]; then
  echo "install.sh: note: opencode-caffeinate currently uses macOS caffeinate; other systems will not be kept awake." >&2
fi

mkdir -p "$PLUGINS_DIR"
rm -rf -- "$TARGET"

if [ "$mode" = "link" ]; then
  ln -s -- "$SOURCE_DIR" "$TARGET"
  echo "Linked $TARGET -> $SOURCE_DIR"
else
  mkdir -p "$TARGET"
  for file in $PLUGIN_FILES; do
    cp -- "$SOURCE_DIR/$file" "$TARGET/$file"
  done
  echo "Installed $TARGET"
fi

echo "OpenCode discovers plugins in $PLUGINS_DIR automatically. Check with: opencode plugin list"
