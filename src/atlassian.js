'use strict';
// Pure helpers for the Atlassian REST shapes the adapter uses. Kept separate
// from forge-adapter.js so URL construction and response parsing are unit
// testable without a live Atlassian instance.
//
// NOTE: Jira + Confluence shapes were exercised live on
// one-atlas-fodo.atlassian.net (2026-12-14, W9): issue fetch/create/link and
// CQL search verified; as-app Confluence search returned empty there while
// as-user succeeded (see forge-adapter identity split). Bitbucket shapes are
// still unexercised live. Parsing is defensive (optional chaining + defaults)
// so shape drift degrades to "missing evidence" rather than a crash.

function repoConfig(env = process.env) {
  const workspace = (env.BITBUCKET_WORKSPACE || '').trim();
  const repo = (env.BITBUCKET_REPO || '').trim();
  const ref = (env.BITBUCKET_REF || 'main').trim();
  return { workspace, repo, ref, configured: !!workspace && !!repo };
}

function encPath(p) {
  return String(p)
    .split('/')
    .map(encodeURIComponent)
    .join('/');
}

// Bitbucket Cloud
function filePath(cfg, path) {
  return `/2.0/repositories/${encPath(cfg.workspace)}/${encPath(cfg.repo)}/src/${encodeURIComponent(cfg.ref)}/${encPath(path)}`;
}
function commitsPath(cfg, issueKey) {
  const q = encodeURIComponent(`message~"${issueKey}"`);
  return `/2.0/repositories/${encPath(cfg.workspace)}/${encPath(cfg.repo)}/commits?q=${q}&pagelen=20`;
}
function diffstatPath(cfg, hash) {
  return `/2.0/repositories/${encPath(cfg.workspace)}/${encPath(cfg.repo)}/diffstat/${encodeURIComponent(hash)}?pagelen=100`;
}

function parseCommits(json) {
  const values = (json && json.values) || [];
  return values.map((v) => ({
    hash: v.hash || '',
    message: (v.message || '').split('\n')[0],
    date: v.date || 'unknown',
  }));
}

function parseChanges(json) {
  const values = (json && json.values) || [];
  const out = [];
  for (const v of values) {
    const p = (v && v.new && v.new.path) || (v && v.old && v.old.path);
    if (p) out.push(p);
  }
  return out;
}

// Confluence Cloud
function confluenceSearchPath(issueKey) {
  const cql = encodeURIComponent(`text~"${issueKey}"`);
  return `/wiki/rest/api/search?cql=${cql}&limit=25`;
}

function parseConfluence(json, issueKey) {
  const results = (json && json.results) || [];
  return results.map((r) => {
    const webui =
      (r._links && r._links.webui) || (r.content && r.content._links && r.content._links.webui) || null;
    return {
      title: r.title || (r.content && r.content.title) || '(untitled)',
      space:
        (r.resultGlobalContainer && r.resultGlobalContainer.title) ||
        (r.content && r.content.space && r.content.space.key) ||
        '?',
      url: webui,
      mentions: [issueKey],
      updated:
        r.lastModified ||
        (r.content && r.content.history && r.content.history.lastUpdated && r.content.history.lastUpdated.when) ||
        'unknown',
    };
  });
}

module.exports = {
  repoConfig,
  filePath,
  commitsPath,
  diffstatPath,
  parseCommits,
  parseChanges,
  confluenceSearchPath,
  parseConfluence,
};
