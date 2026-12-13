'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadFixture, buildPacket, assertGates } = require('../src/impact');

const fx = loadFixture();

// Every file named by a commit must be either analysed or unindexed, never both.
// Analyses are per-issue (fx.analysisByIssue); a file may be analysed for one
// issue and unindexed for another, so check per-issue and union for the global
// "never both in the same analysis" rule.
test('fixture: no commit file is both analysed and unindexed (per issue)', () => {
  const unindexed = new Set(fx.unindexed || []);
  const byIssue = fx.analysisByIssue || {};
  for (const [issue, a] of Object.entries(byIssue)) {
    const analysed = new Set((a.nodes || []).map((n) => n.path));
    const touched = new Set();
    for (const c of fx.commits) if (c.issue === issue) for (const f of c.files) touched.add(f);
    const both = [...touched].filter((f) => analysed.has(f) && unindexed.has(f));
    assert.deepEqual(both, [], `${issue}: files in both analysis and unindexed: ${both.join(', ')}`);
  }
});

// Every commit file must have an explainable state: analysed for its issue, or
// explicitly unindexed.
test('fixture: every commit file is analysed or explicitly unindexed', () => {
  const unindexed = new Set(fx.unindexed || []);
  const byIssue = fx.analysisByIssue || {};
  const problems = [];
  for (const c of fx.commits) {
    const a = byIssue[c.issue];
    const analysed = new Set((a && a.nodes ? a.nodes : []).map((n) => n.path));
    for (const f of c.files) {
      if (!analysed.has(f) && !unindexed.has(f)) problems.push(`${c.issue}:${f}`);
    }
  }
  assert.deepEqual(problems, [], 'commit files with no analysis state: ' + problems.join(', '));
});

// Every issue that claims a code path must actually have one when physis is on,
// unless it is a deliberate gap issue that says so in its summary/labels.
test('fixture: issues with commits have a code path when physis is on', () => {
  const issuesWithCommits = new Set(fx.commits.map((c) => c.issue));
  for (const key of issuesWithCommits) {
    const p = buildPacket(fx, key, { usePhysis: true });
    assert.ok(
      p.codePath.length > 0,
      `${key}: has commits but empty code path — gaps: ${p.gaps.join(' | ')}`
    );
  }
});

// Deliberate-gap issues must declare the gap in the fixture so it is not mistaken for a bug.
test('fixture: deliberate gap issues declare themselves', () => {
  const issuesWithCommits = new Set(fx.commits.map((c) => c.issue));
  for (const key of Object.keys(fx.issues)) {
    const p = buildPacket(fx, key, { usePhysis: true });
    const hasCommits = issuesWithCommits.has(key);
    const hasFiles = (fx.issues[key].files || []).length > 0;
    if (hasCommits || hasFiles) {
      assert.ok(
        p.codePath.length > 0 || p.gaps.some((g) => /not indexed|no physis-core data|disabled/.test(g)),
        `${key}: neither code path nor explicit gap`
      );
    }
  }
});

// The fixture must pass the same gates the judge runs. A fully-evidenced issue
// (DEMO-071) legitimately has no gap; the gap requirement applies to the demo
// issue that shows a surfaced gap (DEMO-001), not to every issue.
test('fixture: demo issues pass --assert with physis on', () => {
  const cases = [
    { key: 'DEMO-001', requireGap: true },
    { key: 'DEMO-071', requireGap: false },
  ];
  for (const { key, requireGap } of cases) {
    const p = buildPacket(fx, key, { usePhysis: true });
    const failures = assertGates(p, { usePhysis: true, requireGap });
    assert.deepEqual(failures, [], `${key}: ${failures.join('; ')}`);
  }
});

// Off-physis must still be explicit, not empty-and-silent.
test('fixture: --no-physis is explicit for every issue', () => {
  for (const key of Object.keys(fx.issues)) {
    const p = buildPacket(fx, key, { usePhysis: false });
    assert.ok(
      p.gaps.some((g) => /disabled/.test(g)),
      `${key}: no explicit disabled gap`
    );
    assert.equal(p.codePath.length, 0, `${key}: code path must be empty without physis`);
  }
});

// Deterministic: same inputs, same packet.
test('fixture: packets are deterministic', () => {
  const a = JSON.stringify(buildPacket(fx, 'DEMO-001', { usePhysis: true }));
  const b = JSON.stringify(buildPacket(fx, 'DEMO-001', { usePhysis: true }));
  assert.equal(a, b);
});

// The fixture must not contain duplicate links/pages (a real bug found during build).
test('fixture: no duplicate links or confluence pages', () => {
  for (const [key, issue] of Object.entries(fx.issues)) {
    const seen = new Set();
    for (const l of issue.links || []) {
      const k = `${l.key}|${l.type}`;
      assert.ok(!seen.has(k), `${key}: duplicate link ${k}`);
      seen.add(k);
    }
  }
  const pages = new Set();
  for (const c of fx.confluence) {
    const k = `${c.space}|${c.title}|${c.mentions.join(',')}`;
    assert.ok(!pages.has(k), `duplicate confluence entry ${k}`);
    pages.add(k);
  }
});

// The fixture declares per-issue gate expectations that the CLI honours.
test('fixture: expect map covers the demo issues', () => {
  assert.ok(fx.expect && fx.expect['DEMO-001'], 'DEMO-001 expectation declared');
  assert.ok(fx.expect['DEMO-071'], 'DEMO-071 expectation declared');
  assert.equal(fx.expect['DEMO-001'].requireGap, true);
  assert.equal(fx.expect['DEMO-071'].requireGap, false);
});

// W2: a contradiction must preserve every assertion and choose no winner.
test('scenarios: contradiction preserves both assertions, no winner', () => {
  const p = buildPacket(fx, 'DEMO-001', { usePhysis: true });
  const c = p.scenarios.find((s) => s.type === 'CONTRADICTION');
  assert.ok(c, 'DEMO-001 has a contradiction scenario');
  assert.equal(c.status, 'DISPUTED');
  assert.equal(c.resolved, false, 'a contradiction must not auto-resolve');
  assert.equal(c.assertions.length, 2);
  const values = c.assertions.map((a) => a.value).sort();
  assert.deepEqual(values, ['3600', '900'], 'both asserted values preserved');
  assert.equal(c.provenance.length, 2, 'both assertions carry provenance');
});

// W3: a withdrawal must mark the dependent claim LOST and leave the base intact.
test('scenarios: withdrawal marks dependent claim LOST with premise', () => {
  const p = buildPacket(fx, 'DEMO-001', { usePhysis: true });
  const w = p.scenarios.find((s) => s.type === 'WITHDRAWAL');
  assert.ok(w, 'DEMO-001 has a withdrawal scenario');
  assert.equal(w.baseUnchanged, true, 'base packet must be untouched');
  assert.ok(w.lost.length >= 1);
  assert.equal(w.lost[0].status, 'LOST');
  assert.ok(w.lost[0].premiseSeq != null, 'LOST claim cites its premise sequence');
});

// The base packet must not contain any scenario mutation: gaps are the same before/after.
test('scenarios: base packet is immutable under scenario generation', () => {
  const a = buildPacket(fx, 'DEMO-001', { usePhysis: true });
  const b = buildPacket(fx, 'DEMO-001', { usePhysis: true });
  assert.deepEqual(a.gaps, b.gaps);
  assert.deepEqual(a.codePath, b.codePath);
  assert.deepEqual(a.linked, b.linked);
});
// W4: what-if hypotheses are counterfactual, non-mutating, and honest.
test('whatif: index hypothesis enters code path without fabricating coherence', () => {
  const p = buildPacket(fx, 'DEMO-001', { usePhysis: true });
  assert.ok(p.whatif && p.whatif.length >= 1, 'DEMO-001 has what-if hypotheses');
  const idx = p.whatif.find((h) => h.hypothesis.kind === 'index');
  assert.ok(idx, 'index hypothesis present');
  assert.equal(idx.result.unknownCoherence[0], 'auth/middleware.rs');
  assert.ok(
    idx.result.codePath.some((f) => f.file === 'auth/middleware.rs' && f.hypothetical),
    'newly indexed file marked hypothetical'
  );
  assert.ok(idx.result.codePath.find((f) => f.file === 'auth/middleware.rs').coherence === null,
    'coherence must be null, not invented');
  assert.ok(idx.comparison.changes.some((d) => d.what === 'code-path files'));
  // Base unchanged.
  assert.equal(p.codePath.length, 3);
});

test('whatif: withdraw hypothesis marks claim LOST with premise', () => {
  const p = buildPacket(fx, 'DEMO-001', { usePhysis: true });
  const w = p.whatif.find((h) => h.hypothesis.kind === 'withdraw');
  assert.ok(w, 'withdraw hypothesis present');
  assert.equal(w.result.lost[0].status, 'LOST');
  assert.equal(w.result.lost[0].premiseSeq, 47);
  assert.equal(w.result.baseUnchanged, true);
  assert.ok(w.comparison.changes.some((d) => d.what === 'claims LOST by withdrawal'));
});

test('whatif: base packet does not change when scenarios/whatif are generated', () => {
  const a = buildPacket(fx, 'DEMO-001', { usePhysis: true });
  const b = buildPacket(fx, 'DEMO-001', { usePhysis: true });
  assert.deepEqual(a.codePath, b.codePath);
  assert.deepEqual(a.gaps, b.gaps);
  assert.deepEqual(a.linked, b.linked);
  assert.equal(a.whatif.length, b.whatif.length);
});
