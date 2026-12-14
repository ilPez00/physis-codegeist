'use strict';
// Verify the Forge UI Kit panel compiles/exports correctly without a bundler.
//
// esbuild is a devDependency but its native binary is unusable in some
// environments (it segfaults / the JS API dies with EPIPE), so this script
// uses @babel/parser (already present in node_modules) to parse the JSX as an
// ES module and to assert the frontend->view-model export contract.
//
// It does NOT prove the bundle resolves @forge/react at runtime — that needs
// `forge deploy` against a dev site (see PLAN.md W9).

const fs = require('fs');
const path = require('path');

function loadParser() {
  const candidates = ['@babel/parser', '@babel/parser/lib/index.js'];
  for (const c of candidates) {
    try {
      return require(c);
    } catch (_) {
      /* try next */
    }
  }
  return null;
}

const parser = loadParser();
if (!parser) {
  console.error(
    'verify:panel: @babel/parser not found. Run `npm install` first, then re-run.\n' +
      '  (If still missing after install: `npm install --save-dev @babel/parser`)'
  );
  process.exit(1);
}

const root = path.join(__dirname, '..');
const files = ['src/frontend/index.jsx', 'src/viewmodel.js'];

let failed = false;
for (const f of files) {
  const src = fs.readFileSync(path.join(root, f), 'utf8');
  try {
    parser.parse(src, { sourceType: 'module', plugins: ['jsx'] });
    console.log(`ok  parse  ${f}`);
  } catch (e) {
    console.error(`FAIL parse  ${f}: ${e.message}`);
    failed = true;
  }
}

// Contract: the panel default-imports the viewmodel and calls toViewModel.
const panel = fs.readFileSync(path.join(root, 'src/frontend/index.jsx'), 'utf8');
if (!/import\s+viewmodel\s+from\s+'\.\.\/viewmodel'/.test(panel)) {
  console.error('FAIL contract: panel does not default-import ../viewmodel');
  failed = true;
}
if (!/viewmodel\.toViewModel\(packet\)/.test(panel)) {
  console.error('FAIL contract: panel does not call viewmodel.toViewModel(packet)');
  failed = true;
}
const vm = fs.readFileSync(path.join(root, 'src/viewmodel.js'), 'utf8');
if (!/module\.exports\.default\s*=\s*toViewModel/.test(vm)) {
  console.error('FAIL contract: viewmodel has no default export for the ES panel');
  failed = true;
}
if (!/module\.exports\.toViewModel\s*=\s*toViewModel/.test(vm)) {
  console.error('FAIL contract: viewmodel has no named toViewModel export');
  failed = true;
}

if (failed) {
  console.error('\npanel verification FAILED');
  process.exit(1);
}
console.log('\npanel verification OK (parse + export contract); runtime bundling needs forge deploy');