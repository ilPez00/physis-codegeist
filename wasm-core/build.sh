#!/usr/bin/env bash
# Build the Rust core to WASM and generate the Node glue.
# Requires: rustup target add wasm32-unknown-unknown ; wasm-bindgen CLI
set -euo pipefail
cd "$(dirname "$0")"
TARGET_DIR="${CARGO_TARGET_DIR:-target}"
cargo build --release --target wasm32-unknown-unknown
wasm-bindgen --target nodejs --out-dir pkg \
  "$TARGET_DIR/wasm32-unknown-unknown/release/physis_impact_core.wasm"
echo "built pkg/ ($(du -h pkg/physis_impact_core_bg.wasm | cut -f1) wasm)"
