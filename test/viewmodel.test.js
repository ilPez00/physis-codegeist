'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { loadFixture, buildPacket } = require('../src/impact');
const { toViewModel } = require('../src/viewmodel');

test('view-model sections from DEMO-001', () => {
  const fx = loadFixture();
  const packet = buildPacket(fx, 'DEMO-001', { usePhysis: true });
  const vm = toViewModel(packet);

  assert.match(vm.title, /DEMO-001/);
  const byHeading = Object.fromEntries(vm.sections.map((s) => [s.heading, s.items]));

  assert.equal(byHeading['Directly linked'].length, 3);
  assert.ok(byHeading['Confluence'].length >= 1, 'at least one Confluence page');
  assert.ok(
    byHeading['Confluence'].every((c) => typeof c.text === 'string' && 'url' in c),
    'confluence items are structured {text,url} for panel links'
  );
  assert.ok(byHeading['Code path'].length >= 1, 'at least one code file');
  assert.ok(byHeading['Code path'][0].includes('coherence'), 'code path shows coherence');
  assert.ok(byHeading['Evidence gaps'].some((g) => /middleware/.test(g)), 'middleware gap');
  assert.ok(byHeading['Provenance'].some((p) => /Jira API/.test(p)), 'Jira provenance');
  // R3 dedupe: scenarios/what-if render ONLY as structured cards, never as
  // flat sections too (previously each card appeared twice in the panel).
  assert.equal(byHeading['Scenarios'], undefined, 'no flat Scenarios section');
  assert.equal(byHeading['What if (counterfactual)'], undefined, 'no flat What-if section');
  assert.equal(vm.sections.length, 6, 'five evidence sections + depth-2 section');
  assert.ok(Array.isArray(byHeading['Also affected (via direct links)']), 'depth-2 section present');
});

test('demoScenariosHidden reflects scenario presence (S2 hint gate)', () => {
  const fx = loadFixture();
  const withScenarios = toViewModel(buildPacket(fx, 'DEMO-001', { usePhysis: true }));
  assert.equal(withScenarios.demoScenariosHidden, false, 'visible when scenarios attach');

  const bare = toViewModel({
    issue: { key: 'DEMO-1', summary: 'Rotate API tokens', status: 'To Do' },
    linked: [], confluence: [], codePath: [], gaps: [], provenance: [],
    scenarios: [], whatif: [],
  });
  assert.equal(bare.demoScenariosHidden, true, 'hidden when flag off / no scenarios');
});

test('view-model handles an empty/disabled packet', () => {
  const fx = loadFixture();
  const packet = buildPacket(fx, 'DEMO-001', { usePhysis: false });
  const vm = toViewModel(packet);
  const byHeading = Object.fromEntries(vm.sections.map((s) => [s.heading, s.items]));
  assert.equal(byHeading['Code path'].length, 0);
  assert.ok(byHeading['Evidence gaps'].some((g) => /disabled/.test(g)));
});

// The Forge UI Kit default-imports this module; if the export shape regresses the
// panel would receive `undefined` and crash at render time.
test('view-model exposes both named and default exports', () => {
  const vm = require('../src/viewmodel');
  assert.equal(typeof vm.toViewModel, 'function');
  assert.equal(typeof vm.default, 'function', 'default export must exist for the ES module panel');
  assert.equal(vm.default, vm.toViewModel, 'default and named must be the same function');
});

test('view-model exposes structured scenario nodes (contradiction keeps both sides)', () => {
  const fx = loadFixture();
  const packet = buildPacket(fx, 'DEMO-001', { usePhysis: true });
  const vm = toViewModel(packet);

  assert.ok(vm.scenarioNodes.length >= 1, 'has scenario nodes');
  const dispute = vm.scenarioNodes.find((n) => n.kind === 'contradiction');
  assert.ok(dispute, 'contradiction node present');
  assert.equal(dispute.note, 'no winner');
  assert.equal(dispute.assertions.length, 2, 'both assertions kept, no winner');
  assert.ok(dispute.assertions.some((a) => a.value === '3600'));
  assert.ok(dispute.assertions.some((a) => a.value === '900'));
});

test('view-model exposes structured withdrawal nodes with premise', () => {
  const fx = loadFixture();
  const packet = buildPacket(fx, 'DEMO-001', { usePhysis: true });
  const vm = toViewModel(packet);
  const wd = vm.scenarioNodes.find((n) => n.kind === 'withdrawal');
  assert.ok(wd, 'withdrawal node present');
  assert.ok(wd.note && /unchanged/.test(wd.note), 'base unchanged noted');
  assert.ok(wd.lost.length >= 1, 'has a LOST dependent');
  assert.equal(wd.lost[0].premiseSeq, 47);
});

test('view-model what-if nodes preserve UNKNOWN coherence, never a number', () => {
  const fx = loadFixture();
  const packet = buildPacket(fx, 'DEMO-001', { usePhysis: true });
  const vm = toViewModel(packet);
  const idx = vm.whatifNodes.find((n) => n.heading.includes('index'));
  assert.ok(idx, 'index hypothesis node present');
  assert.ok(idx.unknownCoherence.length >= 1, 'unknown coherence listed');
  assert.ok(idx.changes.length >= 1, 'comparison changes reported');

  const wd = vm.whatifNodes.find((n) => n.heading.includes('withdraw'));
  assert.ok(wd, 'withdraw hypothesis node present');
  assert.ok(wd.lost[0].premiseSeq === 47, 'lost claim carries premise');
});
