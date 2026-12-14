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

test('asUser adapter calls api.asUser(), default calls api.asApp()', async () => {
  let appCalls = 0;
  let userCalls = 0;
  const probe = (which) => ({
    requestJira: async () => {
      if (which === 'app') appCalls += 1;
      else userCalls += 1;
      return {
        ok: true,
        json: async () => ({ fields: { summary: 'S', status: { name: 'To Do' }, components: [], issuelinks: [] } }),
      };
    },
  });
  const api = {
    __forgeMock: true,
    asApp: () => probe('app'),
    asUser: () => probe('user'),
  };
  await makeForgeAdapter(api).getIssue('DEMO-1');
  assert.equal(appCalls, 1, 'default adapter uses asApp');
  assert.equal(userCalls, 0);
  await makeForgeAdapter(api, { asUser: true }).getIssue('DEMO-1');
  assert.equal(userCalls, 1, 'asUser adapter uses asUser');
  assert.equal(appCalls, 1, 'asApp untouched by asUser adapter');
});

test('demo scenarios are opt-in via PHYSIS_DEMO_SCENARIOS (default off)', async () => {
  const saved = process.env.PHYSIS_DEMO_SCENARIOS;
  const api = {
    __forgeMock: true,
    asApp: () => ({ requestJira: async () => ({ ok: false }) }),
  };
  try {
    delete process.env.PHYSIS_DEMO_SCENARIOS;
    const off = makeForgeAdapter(api);
    assert.equal(off.getScenarios('DEMO-001'), null, 'flag off: no scenarios (no-leak default)');
    assert.equal(off.getWhatif('DEMO-001'), null, 'flag off: no whatif');

    process.env.PHYSIS_DEMO_SCENARIOS = '1';
    const on = makeForgeAdapter(api);
    const sc = on.getScenarios('DEMO-001');
    assert.ok(sc && sc.contradictions && sc.contradictions.length === 1, 'flag on: fixture scenarios');
    assert.ok(on.getWhatif('DEMO-001'), 'flag on: fixture whatif');
    // live key mapping: DEMO-1 (first seeded) -> fixture DEMO-001
    assert.ok(on.getScenarios('DEMO-1'), 'live DEMO-1 maps to fixture DEMO-001');
    assert.equal(on.getScenarios('PROJ-999'), null, 'unknown key stays null even with flag on');
  } finally {
    if (saved === undefined) delete process.env.PHYSIS_DEMO_SCENARIOS;
    else process.env.PHYSIS_DEMO_SCENARIOS = saved;
  }
});

test('scenario mapping resolves by summary even with shuffled live keys (R1)', async () => {
  const saved = process.env.PHYSIS_DEMO_SCENARIOS;
  const api = {
    __forgeMock: true,
    asApp: () => ({ requestJira: async () => ({ ok: false }) }),
  };
  try {
    process.env.PHYSIS_DEMO_SCENARIOS = '1';
    const a = makeForgeAdapter(api);
    // DEMO-001's summary under a shuffled live key still maps to the fixture ref.
    assert.ok(a.getScenarios('DEMO-99', 'Rotate API tokens'), 'summary match beats position');
    assert.ok(a.getWhatif('DEMO-99', 'Rotate API tokens'), 'whatif summary match');
    // Positional fallback still works when summary matches nothing fixture-side.
    assert.ok(a.getScenarios('DEMO-1'), 'positional fallback intact');
    // Unknown summary + out-of-range position -> null (no false attach).
    assert.equal(a.getScenarios('DEMO-999', 'No such issue'), null);
    // Positional fallback is project-agnostic by design (DEMO-N -> ref N-1):
    // a foreign key at position 1 resolves to DEMO-001's scenarios. The flag
    // still gates everything, so real projects stay clean by default.
    assert.ok(a.getScenarios('PROJ-1', 'No such issue'), 'positional fallback is key-position based');
  } finally {
    if (saved === undefined) delete process.env.PHYSIS_DEMO_SCENARIOS;
    else process.env.PHYSIS_DEMO_SCENARIOS = saved;
  }
});

test('getConfluenceMentions parses and dedupes across keys', async () => {
  const page = { results: [{ title: 'Runbook', resultGlobalContainer: { title: 'OPS' }, lastModified: 'x' }] };
  const p1 = atl.confluenceSearchPath('DEMO-001');
  const p2 = atl.confluenceSearchPath('DEMO-014');
  const api = fakeApi({ confluence: { [p1]: json(page), [p2]: json(page) } });
  const out = await makeForgeAdapter(api).getConfluenceMentions(['DEMO-001', 'DEMO-014']);
  assert.equal(out.length, 1, 'same page from two keys is deduped');
  assert.deepEqual(out[0], { title: 'Runbook', space: 'OPS', url: null, mentions: ['DEMO-001'], updated: 'x' });
});
