#!/usr/bin/env bash
# Builds the native TinyASR bridge (Rust) and downloads the complete model
# collection into BB's plugin data directory.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

if ! command -v cargo >/dev/null 2>&1; then
  echo "error: Rust toolchain (cargo) is required. Install it from https://rustup.rs" >&2
  exit 1
fi

echo "==> Building native TinyASR bridge (release)"
cargo build --release --manifest-path native/Cargo.toml

if [[ -z "${BB_TINYASR_MODELS_DIR:-}" ]]; then
  if [[ "$(uname -s)" == "Darwin" || "$(uname -s)" == "Linux" ]]; then
    BB_TINYASR_MODELS_DIR="${HOME}/.bb/plugins/tinyasr-local/files/models"
  else
    echo "error: set BB_TINYASR_MODELS_DIR to BB's plugin files directory" >&2
    exit 1
  fi
fi

echo "==> Downloading all TinyASR language packs into ${BB_TINYASR_MODELS_DIR}"
node scripts/fetch-models.mjs --models-dir "${BB_TINYASR_MODELS_DIR}" "$@"

echo "==> Done. Install the plugin with 'bb plugin install .', then select voice input:"
echo "    bb settings ai-services set voice tinyasr --plugin tinyasr-local"
