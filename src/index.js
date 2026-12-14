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
// Seed + webtrigger stay as-app: operator actions, no user context.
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

// Webtrigger entry (authenticated): lets an operator seed/verify the demo
// from outside Jira. The event body carries {action, payload}; actions reuse
// the same handlers as the panel/tools above — no second implementation.
async function webtriggerHandler(event) {
  let body = {};
  try {
    body = typeof event.body === 'string' ? JSON.parse(event.body) : (event.body || event.payload || {});
  } catch {
    body = {};
  }
  if (body && typeof body === 'object' && body.payload && body.action === undefined) {
    body = body.payload;
  }
  const action = body && body.action;
  const payload = (body && body.payload) || {};
  try {
    if (action === 'seedDemo') {
      const result = await runSeed(adapter(), loadFixture());
      return { statusCode: 200, body: JSON.stringify(result) };
    }
    if (action === 'getImpact') {
      // as-app by necessity: webtriggers carry no viewing-user context.
      // The panel (userAdapter) is the as-user path; expect Confluence
      // evidence to be sparser here on sites where as-app search is empty.
      const key = payload.issueKey || payload.issue_key;
      if (!key) return { statusCode: 400, body: JSON.stringify({ error: 'issueKey required' }) };
      const result = await getImpactData(adapter(), key, {
        usePhysis: true,
        jiraAt: new Date().toISOString(),
      });
      return { statusCode: 200, body: JSON.stringify(result) };
    }
    return { statusCode: 400, body: JSON.stringify({ error: 'unknown action', action: action || null }) };
  } catch (e) {
    return { statusCode: 500, body: JSON.stringify({ error: String(e && e.message ? e.message : e) }) };
  }
}

exports.webtriggerHandler = webtriggerHandler;