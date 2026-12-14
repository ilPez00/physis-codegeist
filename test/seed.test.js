'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { buildSeedPlan, toJiraLink, runSeed } = require('../src/seed');
const { loadFixture } = require('../src/impact');

test('seed plan is complete and link refs resolve', () => {
  const fx = loadFixture();
  const plan = buildSeedPlan(fx);
  const expectedLinks = Object.values(fx.issues).reduce(
    (n, i) => n + (i.links || []).length,
    0
  );
  assert.equal(plan.creations.length, Object.keys(fx.issues).length);
  assert.equal(plan.links.length, expectedLinks);
  assert.equal(plan.confluence.length, fx.confluence.length);
  assert.equal(fx.issues['DEMO-001'].links.length, 3, 'DEMO-001 keeps its 3 links');
  for (const l of plan.links) {
    assert.ok(l.from in fx.issues, `from ${l.from} exists`);
    assert.ok(l.to in fx.issues, `to ${l.to} exists`);
  }
});

test('seed plan rejects a dangling link', () => {
  const fx = loadFixture();
  fx.issues['DEMO-001'].links.push({ key: 'DEMO-404', type: 'BLOCKS' });
  assert.throws(() => buildSeedPlan(fx), /unknown issue DEMO-404/);
});

test('toJiraLink maps the three link types', () => {
  assert.deepEqual(toJiraLink('DEMO-1', 'DEMO-2', 'BLOCKS'), {
    type: { name: 'Blocks' },
    outwardIssue: { key: 'DEMO-1' },
    inwardIssue: { key: 'DEMO-2' },
  });
  assert.deepEqual(toJiraLink('DEMO-1', 'DEMO-2', 'IS BLOCKED BY'), {
    type: { name: 'Blocks' },
    outwardIssue: { key: 'DEMO-2' },
    inwardIssue: { key: 'DEMO-1' },
  });
  assert.deepEqual(toJiraLink('DEMO-1', 'DEMO-2', 'RELATES TO'), {
    type: { name: 'Relates' },
    inwardIssue: { key: 'DEMO-1' },
    outwardIssue: { key: 'DEMO-2' },
  });
});

test('runSeed remaps planned refs to real keys', async () => {
  const fx = loadFixture();
  let n = 0;
  const links = [];
  const pages = [];
  const api = {
    async createIssue() {
      n += 1;
      return { key: `DEMO-${n}` };
    },
    async createLink(body) {
      links.push(body);
      return true;
    },
    async createPage(p) {
      pages.push(p);
      return {};
    },
  };

  const res = await runSeed(api, fx);
  const expectedLinks = Object.values(fx.issues).reduce(
    (n, i) => n + (i.links || []).length,
    0
  );
  // insertion order: DEMO-001, DEMO-198, ... -> DEMO-1, DEMO-2, ...
  assert.equal(Object.keys(res.mapping).length, Object.keys(fx.issues).length);
  assert.equal(res.mapping['DEMO-001'], 'DEMO-1');
  assert.equal(res.mapping['DEMO-198'], 'DEMO-2');
  assert.equal(res.created.issues, Object.keys(fx.issues).length);
  assert.equal(res.created.links, expectedLinks);
  assert.equal(res.created.pages, fx.confluence.length);

  // First link: DEMO-001 BLOCKS DEMO-198 -> DEMO-1 blocks DEMO-2
  assert.deepEqual(links[0], {
    type: { name: 'Blocks' },
    outwardIssue: { key: 'DEMO-1' },
    inwardIssue: { key: 'DEMO-2' },
  });
  // Confluence mentions remapped to real keys
  assert.deepEqual(pages[0].mentions, ['DEMO-4']);
});

test('runSeed reuses existing issues by summary and skips duplicate links (R2)', async () => {
  const fx = loadFixture();
  let creates = 0;
  const api = {
    // Every summary already exists (simulating a second seed click).
    async findIssueBySummary(_project, summary) {
      const ref = Object.keys(fx.issues).find((r) => fx.issues[r].summary === summary);
      return ref ? `DEMO-${Object.keys(fx.issues).indexOf(ref) + 1}` : null;
    },
    async createIssue() {
      creates += 1;
      return { key: `DEMO-X${creates}` };
    },
    async createLink() {
      throw new Error('link already exists (400)');
    },
    async createPage() {
      return {};
    },
  };

  const res = await runSeed(api, fx);
  assert.equal(creates, 0, 'no duplicates created on re-seed');
  assert.equal(res.reused, Object.keys(fx.issues).length, 'all issues reused');
  assert.equal(res.created.issues, 0);
  assert.equal(res.mapping['DEMO-001'], 'DEMO-1', 'refs resolve to existing keys');
  assert.ok(res.skippedLinks.length > 0, 'duplicate links recorded, not fatal');
  const totalLinks = Object.values(fx.issues).reduce((n, i) => n + (i.links || []).length, 0);
  assert.equal(res.created.links + res.skippedLinks.length, totalLinks, 'every link accounted for');
});

test('confluence mention edges resolve to expected live keys (V1 lock-in)', () => {
  const fx = loadFixture();
  const refs = Object.keys(fx.issues);
  const liveOf = (ref) => `DEMO-${refs.indexOf(ref) + 1}`;
  // Every mentioned ref exists in the fixture (no dangling page edges).
  for (const c of fx.confluence) {
    for (const m of c.mentions || []) {
      assert.ok(m in fx.issues, `${c.title} mentions unknown ref ${m}`);
    }
  }
  // Seed-order live keys for the currently mentioned refs (probed live:
  // DEMO-1/4/5 hit their pages; DEMO-2/3 correctly have none).
  assert.equal(liveOf('DEMO-001'), 'DEMO-1');
  assert.equal(liveOf('DEMO-012'), 'DEMO-4');
  assert.equal(liveOf('DEMO-014'), 'DEMO-5');
  assert.equal(liveOf('DEMO-071'), 'DEMO-14');
  assert.equal(liveOf('DEMO-077'), 'DEMO-15');
});

test('runSeed transitions non-To-Do fixtures, skips already-correct, gaps on failure (U1)', async () => {
  const fx = loadFixture();
  const transitionedTo = [];
  const api = {
    // Bare-string finder (older adapter shape): status unknown -> attempt all.
    async findIssueBySummary(_p, summary) {
      const ref = Object.keys(fx.issues).find((r) => fx.issues[r].summary === summary);
      return ref ? `LIVE-${ref}` : null;
    },
    async createIssue() { throw new Error('must not create: all reused'); },
    async createLink() { return true; },
    async createPage() { return {}; },
    async transitionIssue(key, target) {
      transitionedTo.push([key, target]);
      if (target === 'Done') return false; // simulate no matching transition
      return true;
    },
  };

  const res = await runSeed(api, fx);
  const nonTodo = Object.values(fx.issues).filter((i) => i.status && i.status !== 'To Do').length;
  assert.equal(transitionedTo.length, nonTodo, 'every non-To-Do fixture attempted');
  assert.ok(transitionedTo.every(([, t]) => t === 'In Progress' || t === 'Done'), 'targets are fixture statuses');
  assert.equal(res.transitioned, transitionedTo.filter(([, t]) => t === 'In Progress').length);
  assert.ok(res.gaps.some((g) => /transition .*Done/.test(g)), 'failed transitions become gaps, not fatal');
});

test('runSeed skips transition when finder reports already-correct status (U1)', async () => {
  const fx = loadFixture();
  let transitions = 0;
  const api = {
    // Object-shaped finder with localized status names (Italian site).
    async findIssueBySummary(_p, summary) {
      const ref = Object.keys(fx.issues).find((r) => fx.issues[r].summary === summary);
      if (!ref) return null;
      const st = fx.issues[ref].status;
      const localized = st === 'In Progress' ? 'In corso' : st === 'Done' ? 'Completata' : 'Da completare';
      return { key: `LIVE-${ref}`, status: localized };
    },
    async createIssue() { throw new Error('must not create: all reused'); },
    async createLink() { return true; },
    async createPage() { return {}; },
    async transitionIssue() { transitions += 1; return true; },
  };

  const res = await runSeed(api, fx);
  assert.equal(transitions, 0, 'already-correct statuses are not re-transitioned');
  assert.equal(res.transitioned, 0);
  assert.equal(res.gaps.length, 0);
});
