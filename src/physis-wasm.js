'use strict';
// Thin loader for the Rust→WASM core. All analysis happens in Rust; this only
// marshals JSON across the wasm-bindgen boundary. The glue under wasm-pkg/
// inlines the .wasm bytes (base64) because Forge bundles JS but not loose
// .wasm files read via fs — a dynamic path-join require would silently drop
// the core at deploy time. Regenerate from wasm-core/pkg/ after rebuilding.
let mod = null;
try {
  mod = require('./wasm-pkg/physis_impact_core.js');
} catch {
  mod = null;
}

function available() {
  return !!mod;
}

// entries: [{ path, content }] -> { nodes:[{path,coherence}], edges:[...] } | null
function analyze(entries) {
  const m = mod;
  if (!m) return null;
  const files = entries.filter((e) => typeof e.content === 'string');
  return JSON.parse(m.analyze(JSON.stringify({ files })));
}

module.exports = { available, analyze };
