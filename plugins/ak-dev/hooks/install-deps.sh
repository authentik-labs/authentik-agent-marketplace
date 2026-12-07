#!/usr/bin/env bash
#
# SessionStart hook — make the ak-dev MCP server's runtime dependencies available
# when installed as a Claude Code plugin.
#
# The server runs TypeScript directly (`node .../mcp-server/main.ts serve`) with
# Node's native type stripping. Its node_modules is gitignored, and
# ${CLAUDE_PLUGIN_ROOT} is replaced on every plugin update, so we install into the
# persistent ${CLAUDE_PLUGIN_DATA} whenever package.json changes and symlink
# node_modules next to the server so ESM bare-specifier resolution finds it.
#
# In a local dev checkout (where `npm install` was run at the repo root), a real
# node_modules already exists and is left untouched.
set -uo pipefail

root="${CLAUDE_PLUGIN_ROOT:-}"
data="${CLAUDE_PLUGIN_DATA:-}"

if [ -z "$root" ] || [ -z "$data" ]; then
  exit 0
fi

srv="$root/mcp-server"
store="$data/mcp-server"

if [ ! -f "$srv/package.json" ]; then
  exit 0
fi

mkdir -p "$store"

if ! diff -q "$srv/package.json" "$store/package.json" >/dev/null 2>&1; then
  install_cmd() {
    if command -v pnpm >/dev/null 2>&1; then
      pnpm install --prod --no-frozen-lockfile
    else
      npm install --no-audit --no-fund --omit=dev
    fi
  }

  if cp "$srv/package.json" "$store/package.json" \
      && (cd "$store" && install_cmd >/dev/null 2>&1); then
    :
  else
    rm -f "$store/package.json"
  fi
fi

if [ -d "$store/node_modules" ] \
    && { [ ! -e "$srv/node_modules" ] || [ -L "$srv/node_modules" ]; }; then
  ln -sfn "$store/node_modules" "$srv/node_modules"
fi
