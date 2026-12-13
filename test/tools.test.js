'use strict';
// W6: Rovo/MCP tool surface. Tools must share the panel's getImpactData path
// and return consistent packet shapes; nothing may leak demo claims into live
// mode unless the adapter provides them.
const test = require('node:test');
const assert = require('node:assert');
const { loadFixture, buildPacket } = require('../src/impact');
const { tools } = require('../src/tools');

// Build a fake adapter that serves the DEMO fixture through the same resolver,
// so tools exercise the real getImpactData path without any Forge API.
function fixtureAdapter(fx) {
  const base = buildPacket(fx, 'DEMO-001', { usePhysis: true });
  return {
    async getIssue(key) {
      const issue = fx.issues[key];
      return issue
        ? { summary: issue.summary, status: issue.status, components: issue.components || [], links: issue.links || [] }
        : null;
    },
    async getConfluenceMentions() {
      return fx.confluence || [];
    },
    async getCommits() {
      return (fx.commits || []).filter((c) => c.issue === 'DEMO-001');
    },
    // Serve real file contents so the resolver exercises the same path as the CLI.
    async getFileContent(path) {
      return fx.contents ? fx.contents[path] || null : null;
    },
    // Run the real Rust/WASM core over the fetched contents (same as production
    // forge-adapter.physisContext), so code-path coherence is real, not stubbed.
    async physisContext(entries) {
      const core = require('../src/physis-wasm');
      if (!core.available()) {
        return { analysis: null, unindexed: entries.map((e) => e.path) };
      }
      const res = core.analyze(entries);
      if (!res || res.error) {
        return { analysis: null, unindexed: entries.map((e) => e.path) };
      }
      const analyzed = new Set((res.nodes || []).map((n) => n.path));
      const unindexed = entries.filter((e) => !analyzed.has(e.path)).map((e) => e.path);
      return { analysis: res, unindexed };
    },
    // Demo scenario metadata, exactly as the offline fixture carries it. The
    // resolver passes this through only because the adapter exposes it; an
    // adapter WITHOUT getScenarios must yield zero scenarios (tested below).
    async getScenarios(key) {
      const fxScenarios = fx.scenarios && fx.scenarios[key];
      if (!fxScenarios) return undefined;
      return fxScenarios;
    },
    // Counterfactual hypotheses, parallel to getScenarios. Absent on a real
    // adapter, so live mode yields no what-if (tested separately).
    async getWhatif(key) {
      return fx.whatif && fx.whatif[key];
    },
  };
}

test('physis_impact returns the same packet as the CLI for the fixture', async () => {
  const fx = loadFixture();
  const out = await tools.physis_impact(fixtureAdapter(fx), 'DEMO-001');
  const expected = buildPacket(fx, 'DEMO-001', { usePhysis: true });

  assert.equal(out.issue.key, 'DEMO-001');
  // Shape parity with the CLI packet on the core fields.
  assert.deepEqual(out.linked, expected.linked);
  assert.deepEqual(out.codePath, expected.codePath);
  assert.deepEqual(out.gaps, expected.gaps);
  assert.ok(out.scenarios, 'scenarios present in the offline packet');
});

test('physis_contradict keeps both assertions and no winner', async () => {
  const fx = loadFixture();
  const out = await tools.physis_contradict(fixtureAdapter(fx), 'DEMO-001');
  assert.equal(out.issue_key, 'DEMO-001');
  assert.ok(out.contradictions.length >= 1);
  const d = out.contradictions.find((c) => c.fact === 'token.ttl_seconds');
  assert.ok(d, 'ttl contradiction found');
  assert.equal(d.resolved, false, 'no winner');
  assert.equal(d.assertions.length, 2, 'both sides preserved');
  assert.deepEqual(d.assertions.map((a) => a.value).sort(), ['3600', '900']);
});

test('physis_scenario returns the index hypothesis with UNKNOWN coherence, not fabricated', async () => {
  const fx = loadFixture();
  const out = await tools.physis_scenario(fixtureAdapter(fx), 'DEMO-001', 'index');
  assert.equal(out.found, true);
  assert.equal(out.hypothesis.kind, 'index');
  assert.ok(out.result.unknownCoherence.includes('auth/middleware.rs'));
  // No fabricated coherence value: any entry for that file is null/absent.
  const entry = out.result.codePath.find((f) => f.file === 'auth/middleware.rs');
  assert.equal(entry.coherence, null, 'coherence must be null, never invented');
});

test('physis_scenario accepts an object hypothesis and narrows by observation', async () => {
  const fx = loadFixture();
  const out = await tools.physis_scenario(fixtureAdapter(fx), 'DEMO-001', {
    kind: 'withdraw',
    observation: 'obs-0141',
  });
  assert.equal(out.found, true);
  assert.equal(out.hypothesis.kind, 'withdraw');
  assert.equal(out.result.lost[0].premiseSeq, 47);
});

test('physis_withdraw reports LOST dependents and baseUnchanged', async () => {
  const fx = loadFixture();
  const out = await tools.physis_withdraw(fixtureAdapter(fx), 'DEMO-001', 'obs-0141');
  assert.equal(out.withdrawn.id, 'obs-0141');
  assert.equal(out.lost[0].claim, 'claim:disclosure-received');
  assert.equal(out.lost[0].premiseSeq, 47);
  assert.equal(out.baseUnchanged, true);
});

test('tools never attach demo scenarios or what-ifs when the adapter lacks them', async () => {
  const fx = loadFixture();
  // Live-style adapter: neither getScenarios nor getWhatif -> resolver must
  // return zero scenarios and zero what-if.
  const liveAdapter = fixtureAdapter(fx);
  delete liveAdapter.getScenarios;
  delete liveAdapter.getWhatif;
  const out = await tools.physis_impact(liveAdapter, 'DEMO-001');
  assert.equal(out.scenarios.length, 0, 'no demo scenarios leaked without adapter support');
  assert.equal(out.whatif.length, 0, 'no demo what-if leaked without adapter support');
  // But the base evidence (links, code path, gaps) must still be present.
  assert.equal(out.linked.length, 3);
  assert.ok(out.codePath.length >= 1, 'code path still computed from the real core');
});