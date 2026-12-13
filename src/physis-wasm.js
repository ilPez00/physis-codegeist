'use strict';
// Thin loader for the Rust→WASM core (wasm-core/pkg). All analysis happens in
// Rust; this only marshals JSON across the wasm-bindgen boundary.
const path = require('path');

let mod = null;
let tried = false;

function load() {
  if (tried) return mod;
  tried = true;
  try {
    mod = require(path.join(__dirname, '..', 'wasm-core', 'pkg', 'physis_impact_core.js'));
  } catch {
    mod = null;
  }
  return mod;
}

function available() {
  return !!load();
}

// entries: [{ path, content }] -> { nodes:[{path,coherence}], edges:[...] } | null
function analyze(entries) {
  const m = load();
  if (!m) return null;
  const files = entries.filter((e) => typeof e.content === 'string');
  return JSON.parse(m.analyze(JSON.stringify({ files })));
}

module.exports = { available, analyze };
