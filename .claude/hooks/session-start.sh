#!/bin/bash
# Installs Python (uv), Node (web/.nvmrc), web (npm), and Deno toolchains for
# Claude Code cloud sessions.
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

cd "${CLAUDE_PROJECT_DIR:-$(git rev-parse --show-toplevel)}"

# Enforce the repo's push-to-main guard.
git config core.hooksPath .githooks

# Put the venv on PATH for the session.
if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
  echo "export PATH=\"$PWD/.venv/bin:\$HOME/.deno/bin:\$PATH\"" >> "$CLAUDE_ENV_FILE"
fi

# Python: locked deps + dev group (pytest, ruff, ty). Python 3.13 is the CI
# version. --frozen matches ci.yml and never rewrites uv.lock.
install_python() {
  uv sync --frozen --python 3.13
}

# Node: the release pinned in web/.nvmrc (the file ci.yml's setup-node and
# .cursor/install.sh read). Cloud images ship Node 20-22 under /opt with 22 on
# PATH and no nvm, and the portal's engines require 24+, so fetch the pinned
# release from nodejs.org (on the cloud proxy's allowlist), check it against
# the release's SHASUMS256.txt, and put it first on PATH for this script and
# the session. Skipped when the pinned version is already unpacked.
select_node() {
  local want os arch name dir tmp
  want=$(cat web/.nvmrc) || return 1
  os=$(uname -s | tr '[:upper:]' '[:lower:]')
  case "$(uname -m)" in
    x86_64) arch=x64 ;;
    aarch64 | arm64) arch=arm64 ;;
    *) echo "node: unsupported architecture $(uname -m)" >&2; return 1 ;;
  esac
  name="node-v${want}-${os}-${arch}"
  dir="$HOME/.node/$name"
  if [ "$("$dir/bin/node" --version 2>/dev/null || true)" != "v${want}" ]; then
    tmp=$(mktemp -d "${TMPDIR:-/tmp}/node.XXXXXX") || return 1
    curl -fsSL -o "$tmp/$name.tar.gz" "https://nodejs.org/dist/v${want}/$name.tar.gz" || return 1
    curl -fsSL -o "$tmp/SHASUMS256.txt" "https://nodejs.org/dist/v${want}/SHASUMS256.txt" || return 1
    (cd "$tmp" && grep " $name.tar.gz\$" SHASUMS256.txt | sha256sum -c -) || return 1
    mkdir -p "$HOME/.node" && tar -xzf "$tmp/$name.tar.gz" -C "$HOME/.node" || return 1
    rm -rf "$tmp"
  fi
  [ "$("$dir/bin/node" --version)" = "v${want}" ] || return 1
  export PATH="$dir/bin:$PATH"
  if [ -n "${CLAUDE_ENV_FILE:-}" ]; then
    echo "export PATH=\"$dir/bin:\$PATH\"" >> "$CLAUDE_ENV_FILE"
  fi
  echo "node: using $("$dir/bin/node" --version) from $dir"
}

# Web: npm ci installs exactly what package-lock.json pins and never rewrites
# it, but it deletes and reinstalls node_modules (~20s) every time. Skip it when
# node_modules was already built from this exact lockfile with this Node
# version (resumed sessions, cached environment images).
install_web() {
  local stamp="web/node_modules/.lock-sha256"
  local want
  want=$({ sha256sum web/package-lock.json web/package.json; node --version; } | sha256sum | cut -d' ' -f1)
  if [ -d web/node_modules ] && [ "$(cat "$stamp" 2>/dev/null)" = "$want" ]; then
    echo "web: node_modules up to date, skipping npm ci"
    return 0
  fi
  (cd web && npm ci --no-audit --no-fund --prefer-offline)
  echo "$want" > "$stamp"
}

# Deno: edge-function check + lint, pinned by .dvmrc (the same file ci.yml's
# setup-deno and .cursor/install.sh read). The cloud proxy blocks deno.land, so
# the deno.land install script used by .cursor/install.sh fails here; fetch the
# release zip from GitHub instead. Skipped when the pinned version is present.
install_deno() {
  local want have arch
  want=$(cat .dvmrc)
  have=$("$HOME/.deno/bin/deno" --version 2>/dev/null | head -1 | cut -d' ' -f2 || true)
  if [ "$have" = "$want" ]; then
    echo "deno: $want already installed, skipping"
    return 0
  fi
  arch=$(uname -m)
  [ "$arch" = "arm64" ] && arch=aarch64
  local tmp
  tmp=$(mktemp -d)
  curl -fsSL -o "$tmp/deno.zip" \
    "https://github.com/denoland/deno/releases/download/v${want}/deno-${arch}-unknown-linux-gnu.zip"
  mkdir -p "$HOME/.deno/bin"
  unzip -oq "$tmp/deno.zip" -d "$HOME/.deno/bin"
  chmod +x "$HOME/.deno/bin/deno"
  rm -rf "$tmp"
  "$HOME/.deno/bin/deno" --version | head -1
}

status=0

# Node goes first: npm ci must run on the pinned version, and the background
# jobs inherit PATH when they start. Without it, skip npm ci rather than
# install on an unsupported Node.
node_ok=true
select_node || {
  echo "session-start: Node $(cat web/.nvmrc) install failed; skipping npm ci" >&2
  status=1
  node_ok=false
}

# The installs are independent, so run them side by side.
install_python & py_pid=$!
install_deno & deno_pid=$!
web_pid=
if $node_ok; then
  install_web & web_pid=$!
fi

wait "$py_pid" || { echo "session-start: uv sync failed" >&2; status=1; }
if [ -n "$web_pid" ]; then
  wait "$web_pid" || { echo "session-start: npm ci failed" >&2; status=1; }
fi
wait "$deno_pid" || { echo "session-start: deno install failed" >&2; status=1; }
exit "$status"
