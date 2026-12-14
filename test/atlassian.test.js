'use strict';
const test = require('node:test');
const assert = require('node:assert');
const atl = require('../src/atlassian');

test('repoConfig: requires workspace + repo', () => {
  assert.equal(atl.repoConfig({}).configured, false);
  const c = atl.repoConfig({ BITBUCKET_WORKSPACE: 'acme', BITBUCKET_REPO: 'auth' });
  assert.equal(c.configured, true);
  assert.equal(c.ref, 'main');
  assert.equal(
    atl.repoConfig({ BITBUCKET_WORKSPACE: 'acme', BITBUCKET_REPO: 'auth', BITBUCKET_REF: 'dev' }).ref,
    'dev'
  );
});

test('URL builders', () => {
  const cfg = { workspace: 'acme', repo: 'auth', ref: 'main' };
  assert.equal(
    atl.filePath(cfg, 'auth/token_handler.rs'),
    '/2.0/repositories/acme/auth/src/main/auth/token_handler.rs'
  );
  assert.ok(atl.commitsPath(cfg, 'DEMO-001').includes('q=message~%22DEMO-001%22'));
  assert.equal(
    atl.diffstatPath(cfg, 'a3f1b8e'),
    '/2.0/repositories/acme/auth/diffstat/a3f1b8e?pagelen=100'
  );
  assert.ok(atl.confluenceSearchPath('DEMO-001').startsWith('/wiki/rest/api/search?cql='));
});

test('parseCommits flattens messages', () => {
  const j = {
    values: [
      { hash: 'h1', message: 'rotate tokens\nbody text', date: '2026-12-12T10:00:00Z' },
      { hash: 'h2' },
    ],
  };
  const c = atl.parseCommits(j);
  assert.equal(c.length, 2);
  assert.equal(c[0].hash, 'h1');
  assert.equal(c[0].message, 'rotate tokens');
  assert.equal(c[1].date, 'unknown');
});

test('parseChanges takes new then old path', () => {
  assert.deepEqual(
    atl.parseChanges({ values: [{ new: { path: 'a.rs' } }, { old: { path: 'b.rs' } }, {}] }),
    ['a.rs', 'b.rs']
  );
});

test('parseConfluence maps title/space/updated/url', () => {
  const j = {
    results: [
      {
        title: 'Policy',
        resultGlobalContainer: { title: 'SEC' },
        lastModified: '2026-12-10T09:00:00Z',
        _links: { webui: '/spaces/SEC/pages/123/Policy' },
      },
      { content: { title: 'Runbook', space: { key: 'OPS' }, _links: { webui: '/spaces/OPS/pages/456/Runbook' } } },
      { title: 'NoLink', resultGlobalContainer: { title: 'OPS' } },
    ],
  };
  assert.deepEqual(atl.parseConfluence(j, 'DEMO-012'), [
    { title: 'Policy', space: 'SEC', url: '/spaces/SEC/pages/123/Policy', mentions: ['DEMO-012'], updated: '2026-12-10T09:00:00Z' },
    { title: 'Runbook', space: 'OPS', url: '/spaces/OPS/pages/456/Runbook', mentions: ['DEMO-012'], updated: 'unknown' },
    { title: 'NoLink', space: 'OPS', url: null, mentions: ['DEMO-012'], updated: 'unknown' },
  ]);
});
