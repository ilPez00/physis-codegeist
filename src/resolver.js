'use strict';
// Live-data orchestration for the Jira issue panel.
//
// This file contains no Forge imports on purpose: it takes an `api` adapter and
// returns the same packet the CLI prints, so it is fully unit-testable offline.
// `index.js` supplies the real Forge-backed adapter.
const { buildPacket } = require('./impact');

// api contract (all async):
//   getIssue(key)            -> {summary,status,components,links:[{key,type}]} | null
//   getConfluenceMentions(keys, terms?) -> [{title,space,mentions,updated}]
//     terms: optional extra CQL text terms (issue summaries) tried when a
//     key search matches nothing — pages often cite topics, not keys.
//   getCommits(key)          -> [{hash,issue,message,files,date}]
//   physisContext(files)     -> { physis: {file:{callers,tests}}, unindexed:[...] }
//   getScenarios?(key, summary?) -> scenario metadata for demo keys (optional; live mode returns null)
//     summary enables robust live→fixture mapping (see forge-adapter R1)
async function getImpactData(api, key, { usePhysis = true, jiraAt } = {}) {
  const issue = await api.getIssue(key);
  if (!issue) throw new Error(`issue not found: ${key}`);

  const issues = { [key]: issue };
  for (const l of issue.links || []) {
    if (!issues[l.key]) issues[l.key] = await api.getIssue(l.key);
  }
  // Depth-2 (transitive): one more hop through each direct link — "also
  // affected" beyond Jira's own first-degree panel. Bounded blast radius:
  // depth 2, fan-out capped, deduped; buildPacket labels via-keys so cycles
  // and direct neighbours never double-count.
  const indirectVia = {};
  const directKeys = new Set(Object.keys(issues));
  for (const directKey of [...directKeys].filter((k) => k !== key)) {
    const direct = issues[directKey];
    for (const l of (direct && direct.links) || []) {
      if (directKeys.has(l.key) || l.key === key) continue;
      if (!indirectVia[l.key]) indirectVia[l.key] = [];
      if (!indirectVia[l.key].includes(directKey)) indirectVia[l.key].push(directKey);
    }
  }
  for (const indKey of Object.keys(indirectVia).slice(0, 20)) {
    if (!issues[indKey]) issues[indKey] = await api.getIssue(indKey);
  }

  const linkedKeys = Object.keys(issues);
  const terms = [
    ...new Set(
      Object.values(issues)
        .map((i) => i && i.summary)
        .filter((s) => typeof s === 'string' && s.trim())
    ),
  ];
  const confluence = await api.getConfluenceMentions(linkedKeys, terms);
  const commits = await api.getCommits(key);
  const files = [...new Set(commits.flatMap((c) => c.files || []))];

  let analysis = null;
  let unindexed = [];
  let scenarios = undefined;
  if (usePhysis) {
    const entries = await Promise.all(
      files.map(async (p) => ({
        path: p,
        content: api.getFileContent ? await api.getFileContent(p) : null,
      }))
    );
    const physis = await api.physisContext(entries);
    analysis = physis.analysis || null;
    unindexed = physis.unindexed || [];
  }

  // Demo scenario metadata is not live data. Only fetch it when the adapter
  // explicitly exposes it, so a real site never gets demo-only claims attached.
  if (typeof api.getScenarios === 'function') {
    scenarios = await api.getScenarios(key, issue.summary);
  }
  // Counterfactual hypotheses likewise come from the adapter only when present
  // AND alongside scenario metadata; a live site that supplies one without the
  // other should not get half a scenario set (hypothesise needs the withdrawal).
  let whatifOverride;
  if (typeof api.getWhatif === 'function' && scenarios) {
    const w = await api.getWhatif(key, issue.summary);
    if (w) whatifOverride = { [key]: w };
  }

  const fixture = {
    project: key.split('-')[0],
    issues,
    confluence,
    commits,
    analysis,
    unindexed,
    indirectVia,
    scenarios: scenarios ? { [key]: scenarios } : undefined,
    whatifOverride,
  };

  return buildPacket(fixture, key, { usePhysis, jiraAt, analysis });
}

module.exports = { getImpactData };
