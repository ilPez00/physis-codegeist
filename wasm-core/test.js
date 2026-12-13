'use strict';
// Proves the Rust core runs as WASM in Node: the whole analysis (embeddings,
// coherence, k-NN graph) executes in Rust; this file only calls it.
const assert = require('node:assert');
const core = require('./pkg/physis_impact_core.js');

function analyze(files) {
  return JSON.parse(core.analyze(JSON.stringify({ files })));
}

const out = analyze([
  { path: 'auth/token_handler.rs', content: 'fn rotate_token(){ token refresh rotation }' },
  { path: 'auth/session.rs', content: 'session uses the rotated token; refresh token' },
  { path: 'billing/invoice.rs', content: 'invoice payment terms net thirty days' },
]);

assert.equal(out.count.nodes, 3, 'three nodes');
assert.ok(out.count.edges >= 1, 'at least one edge');
assert.equal(typeof out.nodes[0].coherence, 'number', 'coherence is numeric');

const top = [...out.edges].sort((a, b) => b.score - a.score)[0];
const pair = [top.from, top.to].sort().join('|');
assert.equal(
  pair,
  ['auth/session.rs', 'auth/token_handler.rs'].sort().join('|'),
  'closest pair must be the two auth files'
);
assert.ok(top.score > 0.8, `auth pair should be strongly similar (got ${top.score.toFixed(3)})`);

console.log('nodes:', out.nodes.map((n) => `${n.path}@${n.coherence.toFixed(3)}`).join(', '));
console.log('closest:', top.from, '<->', top.to, top.score.toFixed(3));
console.log('WASM OK');
