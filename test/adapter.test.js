'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { makeForgeAdapter } = require('../src/forge-adapter');
const atl = require('../src/atlassian');

const ENV_KEYS = ['BITBUCKET_WORKSPACE', 'BITBUCKET_REPO', 'BITBUCKET_REF'];

async function withEnv(vars, fn) {
  const saved = {};
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  for (const k of ENV_KEYS) process.env[k] = vars[k] === undefined ? '' : vars[k];
  try {
    return await fn();
  } finally {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

function fakeApi({ bitbucket = {}, confluence = {} } = {}) {
  return {
    __forgeMock: true,
    asApp: () => ({
      requestJira: async () => ({ ok: false }),
      requestBitbucket: async (p) => bitbucket[p] || { ok: false },
      requestConfluence: async (p) => confluence[p] || { ok: false },
    }),
  };
}

const cfg = { workspace: 'acme', repo: 'auth', ref: 'main' };
const env = { BITBUCKET_WORKSPACE: 'acme', BITBUCKET_REPO: 'auth', BITBUCKET_REF: 'main' };
const json = (o) => ({ ok: true, json: async () => o });

test('getFileContent returns text when the repo is configured', async () => {
  await withEnv(env, async () => {
    const p = atl.filePath(cfg, 'auth/session.rs');
    const api = fakeApi({ bitbucket: { [p]: { ok: true, text: async () => 'fn x() {}' } } });
    assert.equal(await makeForgeAdapter(api).getFileContent('auth/session.rs'), 'fn x() {}');
  });
});

test('getFileContent returns null when unconfigured', async () => {
  await withEnv({}, async () => {
    assert.equal(await makeForgeAdapter(fakeApi()).getFileContent('auth/session.rs'), null);
  });
});

test('getCommits attaches changed files per commit', async () => {
  await withEnv(env, async () => {
    const cp = atl.commitsPath(cfg, 'DEMO-001');
    const dp = atl.diffstatPath(cfg, 'h1');
    const api = fakeApi({
      bitbucket: {
        [cp]: json({ values: [{ hash: 'h1', message: 'rotate tokens', date: 'd1' }] }),
        [dp]: json({ values: [{ new: { path: 'auth/session.rs' } }] }),
      },
    });
    const out = await makeForgeAdapter(api).getCommits('DEMO-001');
    assert.deepEqual(out, [
      { hash: 'h1', message: 'rotate tokens', date: 'd1', issue: 'DEMO-001', files: ['auth/session.rs'] },
    ]);
  });
});

test('getCommits is empty when unconfigured', async () => {
  await withEnv({}, async () => {
    assert.deepEqual(await makeForgeAdapter(fakeApi()).getCommits('DEMO-001'), []);
  });
});

test('getConfluenceMentions parses and dedupes across keys', async () => {
  const page = { results: [{ title: 'Runbook', resultGlobalContainer: { title: 'OPS' }, lastModified: 'x' }] };
  const p1 = atl.confluenceSearchPath('DEMO-001');
  const p2 = atl.confluenceSearchPath('DEMO-014');
  const api = fakeApi({ confluence: { [p1]: json(page), [p2]: json(page) } });
  const out = await makeForgeAdapter(api).getConfluenceMentions(['DEMO-001', 'DEMO-014']);
  assert.equal(out.length, 1, 'same page from two keys is deduped');
  assert.deepEqual(out[0], { title: 'Runbook', space: 'OPS', mentions: ['DEMO-001'], updated: 'x' });
});
