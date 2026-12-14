'use strict';
// Forge entry point — loaded only inside the Atlassian runtime (`forge deploy`).
// `node src/index.js` is not meant to run offline; the unit tests target
// resolver.js / forge-adapter.js / impact.js / tools.js instead.
const ResolverPkg = require('@forge/resolver');
const Resolver = ResolverPkg.default || ResolverPkg;
const api = require('@forge/api');
const { getImpactData } = require('./resolver');
const { runSeed } = require('./seed');
const { makeForgeAdapter } = require('./forge-adapter');
const { loadFixture } = require('./impact');
const { tools } = require('./tools');

const resolver = new Resolver();

function issueKeyFrom(req) {
  return (
    (req && req.context && req.context.extension && req.context.extension.issue &&
      req.context.extension.issue.key) ||
    (req && req.payload && req.payload.issueKey) ||
    (req && req.payload && req.payload.issue_key) ||
    null
  );
}

// Identity split (F1): panel + Rovo tools read as the viewing user so
// Confluence search returns what they can see (as-app CQL was empty live).
// Seed stays as-app: operator action, no user context. (The temporary
// webtrigger was removed in round 2 R6; the panel Seed button replaces it.)
function adapter() {
  return makeForgeAdapter(api);
}
function userAdapter() {
  return makeForgeAdapter(api, { asUser: true });
}

resolver.define('getImpact', async (req) => {
  const key = issueKeyFrom(req);
  if (!key) return { error: 'no issue key in context' };
  return getImpactData(userAdapter(), key, {
    usePhysis: true,
    jiraAt: new Date().toISOString(),
  });
});

// ── Rovo / MCP tools ────────────────────────────────────────────────────────
// Same handlers the panel uses; the panel calls getImpact, these call the same
// getImpactData through the tool layer. No second implementation.
for (const name of ['physis_impact', 'physis_contradict', 'physis_scenario', 'physis_withdraw']) {
  resolver.define(name, async (req) => {
    const key = issueKeyFrom(req);
    if (!key) return { error: 'no issue key in context' };
    const payload = (req && req.payload) || {};
    try {
      if (name === 'physis_impact') return await tools.physis_impact(userAdapter(), key);
      if (name === 'physis_contradict') return await tools.physis_contradict(userAdapter(), key);
      if (name === 'physis_scenario') {
        return await tools.physis_scenario(userAdapter(), key, payload.hypothesis);
      }
      return await tools.physis_withdraw(userAdapter(), key, payload.observation_id);
    } catch (e) {
      return { error: String(e && e.message ? e.message : e) };
    }
  });
}

// One-click seed of the DEMO project into the host site (judge reproducibility).
resolver.define('seedDemo', async () => runSeed(adapter(), loadFixture()));

exports.handler = resolver.getDefinitions();

