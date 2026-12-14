#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const fx = JSON.parse(fs.readFileSync(path.join(root, 'fixture', 'demo.json'), 'utf8'));
const out = `'use strict';\n// Embedded copy of fixture/demo.json for the Forge bundle.\n// Forge packages JS only; loose JSON read via fs is absent at runtime\n// (ENOENT 'fixture/demo.json' in the live handler). Regenerate from\n// fixture/demo.json after fixture changes: node scripts/embed-fixture.js\nmodule.exports = ${JSON.stringify(fx)};\n`;
fs.writeFileSync(path.join(root, 'src', 'fixture-data.js'), out);
console.log('wrote src/fixture-data.js bytes=', out.length);
