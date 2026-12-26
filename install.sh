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
# Release downloads are verified against the SHA-256 hash in the GitHub release
# notes before unpacking.
#
# Environment:
#   OPENCODE_CONFIG_DIR                  OpenCode config directory
#                                        (default: ${XDG_CONFIG_HOME:-$HOME/.config}/opencode)
#   OPENCODE_CAFFEINATE_RELEASE_URL      Release asset URL used when not run from a checkout
#   OPENCODE_CAFFEINATE_RELEASE_API_URL  Release metadata URL that contains the SHA-256 hash
#   OPENCODE_CAFFEINATE_SHA256           Explicit SHA-256 hash (overrides the metadata URL)

set -eu

PLUGIN_ID="session-caffeinate"
PLUGIN_FILES="index.ts inhibitor.ts manager.ts rpc.ts service.ts tracker.ts tui.ts tui-update.ts update.ts updater.ts version.ts"
DEFAULT_RELEASE_URL="https://github.com/henrygraesberg/opencode-caffeinate/releases/latest/download/session-caffeinate.tar.gz"
DEFAULT_RELEASE_API_URL="https://api.github.com/repos/henrygraesberg/opencode-caffeinate/releases/latest"
RELEASE_URL="${OPENCODE_CAFFEINATE_RELEASE_URL:-$DEFAULT_RELEASE_URL}"
RELEASE_API_URL="${OPENCODE_CAFFEINATE_RELEASE_API_URL:-$DEFAULT_RELEASE_API_URL}"
EXPECTED_SHA256="${OPENCODE_CAFFEINATE_SHA256:-}"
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
  --release-url <url>      Release asset to download when not run from a checkout
                           (default: $DEFAULT_RELEASE_URL)
  --release-api-url <url>  Release metadata URL containing the SHA-256 hash
                           (default: $DEFAULT_RELEASE_API_URL)
  --sha256 <hash>          Explicit expected SHA-256 hash (skips release metadata lookup)

Release downloads are verified against the SHA-256 hash in the release notes
before unpacking.

Environment:
  OPENCODE_CONFIG_DIR                  Override the OpenCode config directory
                                       (default: \${XDG_CONFIG_HOME:-\$HOME/.config}/opencode)
  OPENCODE_CAFFEINATE_RELEASE_URL      Same as --release-url
  OPENCODE_CAFFEINATE_RELEASE_API_URL  Same as --release-api-url
  OPENCODE_CAFFEINATE_SHA256           Same as --sha256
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
    --release-api-url)
      if [ $# -lt 2 ]; then
        echo "install.sh: --release-api-url requires a URL" >&2
        exit 1
      fi
      RELEASE_API_URL="$2"
      shift 2
      ;;
    --release-api-url=*) RELEASE_API_URL="${1#--release-api-url=}"; shift ;;
    --sha256)
      if [ $# -lt 2 ]; then
        echo "install.sh: --sha256 requires a hash" >&2
        exit 1
      fi
      EXPECTED_SHA256="$2"
      shift 2
      ;;
    --sha256=*) EXPECTED_SHA256="${1#--sha256=}"; shift ;;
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

  EXPECTED="$EXPECTED_SHA256"
  if [ -z "$EXPECTED" ]; then
    NOTES="$TMP_DIR/release.json"
    echo "Fetching release checksum"
    if command -v curl >/dev/null 2>&1; then
      if ! curl -fsSL -H "Accept: application/vnd.github+json" -H "User-Agent: opencode-caffeinate" "$RELEASE_API_URL" -o "$NOTES"; then
        echo "install.sh: failed to fetch release notes from $RELEASE_API_URL" >&2
        exit 1
      fi
    else
      if ! wget -qO "$NOTES" --header="Accept: application/vnd.github+json" --header="User-Agent: opencode-caffeinate" "$RELEASE_API_URL"; then
        echo "install.sh: failed to fetch release notes from $RELEASE_API_URL" >&2
        exit 1
      fi
    fi
    EXPECTED=$(grep '"body"' "$NOTES" | grep -oE '[0-9a-fA-F]{64}[[:space:]]+session-caffeinate\.tar\.gz' | head -n 1 | sed 's/[[:space:]].*//')
    if [ -z "$EXPECTED" ]; then
      echo "install.sh: $RELEASE_API_URL does not include a SHA-256 hash for session-caffeinate.tar.gz" >&2
      exit 1
    fi
  fi
  EXPECTED=$(printf '%s' "$EXPECTED" | tr 'A-F' 'a-f')
  case "$EXPECTED" in
    *[!0-9a-f]*)
      echo "install.sh: invalid SHA-256 hash: $EXPECTED" >&2
      exit 1
      ;;
  esac
  if [ ${#EXPECTED} -ne 64 ]; then
    echo "install.sh: invalid SHA-256 hash: $EXPECTED" >&2
    exit 1
  fi
  if command -v sha256sum >/dev/null 2>&1; then
    ACTUAL=$(sha256sum "$ARCHIVE" | awk '{print $1}')
  elif command -v shasum >/dev/null 2>&1; then
    ACTUAL=$(shasum -a 256 "$ARCHIVE" | awk '{print $1}')
  elif command -v openssl >/dev/null 2>&1; then
    ACTUAL=$(openssl dgst -sha256 "$ARCHIVE" | awk '{print $NF}')
  else
    echo "install.sh: sha256sum, shasum, or openssl is required to verify the release archive" >&2
    exit 1
  fi
  ACTUAL=$(printf '%s' "$ACTUAL" | tr 'A-F' 'a-f')
  if [ "$ACTUAL" != "$EXPECTED" ]; then
    echo "install.sh: SHA-256 mismatch for $RELEASE_URL (expected $EXPECTED, got $ACTUAL)" >&2
    exit 1
  fi
  echo "Verified SHA-256 $ACTUAL"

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
