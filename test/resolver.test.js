'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { getImpactData } = require('../src/resolver');
const { makeForgeAdapter } = require('../src/forge-adapter');
const { loadFixture, buildPacket } = require('../src/impact');

function mockApi(fx) {
  return {
    async getIssue(k) {
      return fx.issues[k] || null;
    },
    async getConfluenceMentions() {
      return fx.confluence;
    },
    async getCommits(k) {
      return fx.commits.filter((c) => c.issue === k);
    },
    async getFileContent(p) {
      return fx.contents[p] != null ? fx.contents[p] : null;
    },
    async physisContext(entries) {
      // Mirror production: run the real core over the fetched contents so the
      // resolver exercises the same per-issue analysis path (not a stale global
      // snapshot).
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
  };
}

test('resolver assembles DEMO-001 with physis', async () => {
  const fx = loadFixture();
  const p = await getImpactData(mockApi(fx), 'DEMO-001', {
    usePhysis: true,
    jiraAt: '2026-12-16T09:00:00Z',
  });
  assert.equal(p.linked.length, 3, 'three linked issues');
  assert.ok(p.codePath.length >= 1, 'at least one code-path file');
  assert.ok(p.gaps.some((g) => /middleware/.test(g)), 'middleware gap surfaced');
  assert.ok(p.provenance.some((s) => s.source === 'physis-core'), 'physis provenance present');
  assert.equal(
    p.provenance.find((s) => s.source === 'Jira API').at,
    '2026-12-16T09:00:00Z',
    'jiraAt timestamp is injected'
  );
});

test('resolver without physis changes output', async () => {
  const fx = loadFixture();
  const p = await getImpactData(mockApi(fx), 'DEMO-001', { usePhysis: false });
  assert.equal(p.codePath.length, 0, 'no code path without physis');
  assert.ok(
    p.gaps.some((g) => /disabled/.test(g)),
    'explicit physis-disabled gap'
  );
  assert.ok(
    !p.provenance.some((s) => s.source === 'physis-core'),
    'no physis provenance when disabled'
  );
});

test('resolver throws on unknown issue', async () => {
  const fx = loadFixture();
  await assert.rejects(
    () => getImpactData(mockApi(fx), 'DEMO-999', { usePhysis: true }),
    /issue not found/
  );
});

test('forge adapter maps a Jira issue payload shape', async () => {
  // A minimal stand-in for @forge/api's asApp().requestJira()
  const payload = {
    fields: {
      summary: 'Rotate API tokens',
      status: { name: 'In Progress' },
      components: [{ name: 'auth' }],
      issuelinks: [
        { type: { outward: 'BLOCKS' }, outwardIssue: { key: 'DEMO-198' } },
        { type: { inward: 'IS BLOCKED BY' }, inwardIssue: { key: 'DEMO-205' } },
      ],
    },
  };
  const api = {
    asApp: () => ({ requestJira: async () => ({ ok: true, json: async () => payload }) }),
  };
  const adapter = makeForgeAdapter(api);
  const issue = await adapter.getIssue('DEMO-001');
  assert.equal(issue.summary, 'Rotate API tokens');
  assert.equal(issue.status, 'In Progress');
  assert.deepEqual(issue.components, ['auth']);
  assert.deepEqual(issue.links, [
    { key: 'DEMO-198', type: 'BLOCKS' },
    { key: 'DEMO-205', type: 'IS BLOCKED BY' },
  ]);
});

// W5 parity: offline (buildPacket on the fixture) and live resolver must agree
// on the same issue, modulo timestamp/URLs that only exist in one path.
test('resolver and CLI produce the same scenario view', async () => {
  const fx = loadFixture();
  const offline = buildPacket(fx, 'DEMO-001', { usePhysis: true });
  const liveApi = {
    getIssue: async (k) => fx.issues[k] || null,
    getConfluenceMentions: async () => fx.confluence,
    getCommits: async (k) => fx.commits.filter((c) => c.issue === k),
    getFileContent: async (p) => (fx.contents[p] != null ? fx.contents[p] : null),
    physisContext: async (entries) => {
      const core = require('../src/physis-wasm');
      if (!core.available()) return { analysis: null, unindexed: entries.map((e) => e.path) };
      const res = core.analyze(entries);
      if (!res || res.error) return { analysis: null, unindexed: entries.map((e) => e.path) };
      const analyzed = new Set((res.nodes || []).map((n) => n.path));
      const unindexed = entries.filter((e) => !analyzed.has(e.path)).map((e) => e.path);
      return { analysis: res, unindexed };
    },
    getScenarios: async (k) => (fx.scenarios && fx.scenarios[k]) || null,
    getWhatif: async (k) => (fx.whatif && fx.whatif[k]) || null,
  };
  const live = await getImpactData(liveApi, 'DEMO-001', {
    usePhysis: true,
    jiraAt: '2026-12-16T09:00:00Z',
  });

  assert.deepEqual(live.linked, offline.linked, 'linked items must match');
  assert.deepEqual(live.codePath, offline.codePath, 'code path must match');
  assert.deepEqual(live.gaps, offline.gaps, 'gaps must match');
  assert.deepEqual(
    live.scenarios.map((s) => s.type),
    offline.scenarios.map((s) => s.type),
    'scenario types must match'
  );
  const c = live.scenarios.find((s) => s.type === 'CONTRADICTION');
  assert.equal(c.resolved, false, 'resolver contradiction must not auto-resolve');
  assert.equal(c.assertions.length, 2, 'resolver must preserve both assertions');
  const w = live.scenarios.find((s) => s.type === 'WITHDRAWAL');
  assert.equal(w.baseUnchanged, true, 'resolver withdrawal must be non-mutating');
  assert.equal(w.lost[0].status, 'LOST');
});

test('depth-2 transitive neighbours surface with via labels, cycles excluded', async () => {
  // Synthetic chain A -> B -> C, B -> D, C -> A (cycle back to root).
  const chain = {
    'T-1': { summary: 'Root', status: 'To Do', components: [], links: [{ key: 'T-2', type: 'BLOCKS' }] },
    'T-2': { summary: 'Mid', status: 'In Progress', components: [], links: [{ key: 'T-3', type: 'BLOCKS' }, { key: 'T-4', type: 'RELATES TO' }] },
    'T-3': { summary: 'Leaf', status: 'Done', components: [], links: [{ key: 'T-1', type: 'IS BLOCKED BY' }] },
    'T-4': { summary: 'Side', status: 'To Do', components: [], links: [] },
  };
  const api = {
    getIssue: async (k) => chain[k] || null,
    getConfluenceMentions: async () => [],
    getCommits: async () => [],
    getFileContent: async () => null,
    physisContext: async () => ({ analysis: { nodes: [], edges: [] }, unindexed: [] }),
  };
  const p = await getImpactData(api, 'T-1', { usePhysis: true });
  assert.deepEqual(p.linked.map((l) => l.key), ['T-2'], 'direct only');
  assert.deepEqual(p.indirect.map((l) => l.key), ['T-3', 'T-4'], 'depth-2 sorted, cycle to root excluded');
  assert.deepEqual(p.indirect[0].via, ['T-2']);
  assert.equal(p.indirect[0].summary, 'Leaf');
});

// Without the optional getScenarios, a live adapter must not attach demo claims.
test('live adapter without getScenarios returns no scenarios', async () => {
  const fx = loadFixture();
  const bareApi = {
    getIssue: async (k) => fx.issues[k] || null,
    getConfluenceMentions: async () => fx.confluence,
    getCommits: async (k) => fx.commits.filter((c) => c.issue === k),
    getFileContent: async (p) => (fx.contents[p] != null ? fx.contents[p] : null),
    physisContext: async (entries) => ({
      analysis: fx.analysis,
      unindexed: entries.map((e) => e.path),
    }),
  };
  const p = await getImpactData(bareApi, 'DEMO-001', { usePhysis: true });
  assert.equal(p.scenarios.length, 0, 'demo scenarios must not leak into live mode');
});
