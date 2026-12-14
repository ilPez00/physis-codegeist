'use strict';
// Maps an injected @forge/api handle to the resolver adapter contract.
// Takes `api` as an argument so it can be unit-tested with a mock and so
// resolver.js never imports Forge directly.
const atl = require('./atlassian');
// Forge 16 requires fetch routes built with the `route` tagged template from
// @forge/api; raw path strings are rejected at runtime ("You must create your
// route using the 'route' export"). Wrap the path as a trusted route when the
// export is present; mocks in unit tests only implement asApp().request* and
// receive plain strings, which they already handle.
let routeFn = null;
try {
  routeFn = require('@forge/api').route || null;
} catch {
  routeFn = null;
}
function safeRoute(path, api) {
  // Unit-test fakes key responses by raw path string; only a real Forge
  // runtime (no __forgeMock marker) needs Route objects.
  if (api && api.__forgeMock) return path;
  if (!routeFn) return path;
  try {
    // route`` treats interpolated values as single segments and rejects
    // path separators inside them, so wrap the whole path as a trusted
    // absolute route instead of interpolating it.
    const trusted = require('@forge/api').assumeTrustedRoute;
    if (trusted) return trusted(path);
    return routeFn`${path}`;
  } catch {
    return path;
  }
}
function makeForgeAdapter(api) {
  const asApp = api.asApp();
  const jira = (path, options) => asApp.requestJira(safeRoute(path, api), options);
  const confluence = (path, options) => asApp.requestConfluence(safeRoute(path, api), options);
  const bitbucket = (path, options) => asApp.requestBitbucket(safeRoute(path, api), options);
  const JSON_HEADERS = { Accept: 'application/json', 'Content-Type': 'application/json' };
  return {
    async getIssue(key) {
      const r = await jira(
        `/rest/api/3/issue/${key}?fields=summary,status,components,issuelinks`
      );
      if (!r.ok) return null;
      const d = await r.json();
      const f = d.fields || {};
      const links = (f.issuelinks || [])
        .map((l) =>
          l.outwardIssue
            ? { key: l.outwardIssue.key, type: l.type && l.type.outward }
            : { key: l.inwardIssue && l.inwardIssue.key, type: l.type && l.type.inward }
        )
        .filter((l) => l.key);
      return {
        summary: f.summary,
        status: f.status && f.status.name,
        components: (f.components || []).map((c) => c.name),
        links,
      };
    },
    // Confluence pages mentioning any of the issue keys (CQL text search).
    async getConfluenceMentions(keys) {
      const out = [];
      const seen = new Set();
      for (const k of keys.slice(0, 6)) {
        let r;
        try {
          r = await confluence(atl.confluenceSearchPath(k));
        } catch {
          continue;
        }
        if (!r.ok) continue;
        for (const page of atl.parseConfluence(await r.json(), k)) {
          const id = `${page.space}|${page.title}`;
          if (seen.has(id)) continue;
          seen.add(id);
          out.push(page);
        }
      }
      return out;
    },
    // Commits whose message references the issue, with the files each changed.
    async getCommits(key) {
      const cfg = atl.repoConfig(process.env);
      if (!cfg.configured) return [];
      const r = await bitbucket(atl.commitsPath(cfg, key));
      if (!r.ok) return [];
      const commits = atl.parseCommits(await r.json());
      const out = [];
      for (const c of commits) {
        let files = [];
        try {
          const cr = await bitbucket(atl.diffstatPath(cfg, c.hash));
          if (cr.ok) files = atl.parseChanges(await cr.json());
        } catch {
          files = [];
        }
        out.push({ ...c, issue: key, files });
      }
      return out;
    },
    // Raw file contents from Bitbucket for physis-core analysis.
    async getFileContent(path) {
      const cfg = atl.repoConfig(process.env);
      if (!cfg.configured) return null;
      const r = await bitbucket(atl.filePath(cfg, path));
      if (!r.ok) return null;
      return r.text();
    },
    // Runs the Rust core (WASM) over the fetched file contents. All analysis
    // happens in Rust; this adapter only supplies content and shapes the reply.
    async physisContext(entries) {
      const core = require('./physis-wasm');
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
    // ── Seeding (judge reproducibility) ─────────────────────────────────────
    async createIssue({ project, summary, components }) {
      const r = await jira('/rest/api/3/issue', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          fields: {
            project: { key: project },
            issuetype: { name: 'Task' },
            summary,
            components: (components || []).map((name) => ({ name })),
          },
        }),
      });
      if (!r.ok) throw new Error(`createIssue "${summary}": HTTP ${r.status}`);
      return r.json();
    },
    async createLink(body) {
      const r = await jira('/rest/api/3/issueLink', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error(`createLink: HTTP ${r.status}`);
      return true;
    },
    async createPage({ space, title, mentions }) {
      const r = await confluence('/wiki/rest/api/content', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          type: 'page',
          title,
          space: { key: space },
          body: {
            storage: {
              representation: 'storage',
              value: `<p>${title}</p><p>Mentions: ${(mentions || []).join(', ')}</p>`,
            },
          },
        }),
      });
      if (!r.ok) throw new Error(`createPage "${title}": HTTP ${r.status}`);
      return r.json();
    },
  };
}

module.exports = { makeForgeAdapter };
