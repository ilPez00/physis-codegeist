'use strict';
// Forge entry point — loaded only inside the Atlassian runtime (`forge deploy`).
// `node src/index.js` is not meant to run offline; the unit tests target
// resolver.js / forge-adapter.js / impact.js instead.
const ResolverPkg = require('@forge/resolver');
const Resolver = ResolverPkg.default || ResolverPkg;
const api = require('@forge/api');
const { getImpactData } = require('./resolver');
const { runSeed } = require('./seed');
const { makeForgeAdapter } = require('./forge-adapter');
const { loadFixture } = require('./impact');

const resolver = new Resolver();

resolver.define('getImpact', async (req) => {
  const key =
    (req && req.context && req.context.extension && req.context.extension.issue &&
      req.context.extension.issue.key) ||
    (req && req.payload && req.payload.issueKey);
  if (!key) return { error: 'no issue key in context' };
  return getImpactData(makeForgeAdapter(api), key, {
    usePhysis: true,
    jiraAt: new Date().toISOString(),
  });
});

// One-click seed of the DEMO project into the host site (judge reproducibility).
resolver.define('seedDemo', async () => runSeed(makeForgeAdapter(api), loadFixture()));

exports.handler = resolver.getDefinitions();
