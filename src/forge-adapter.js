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
// Identity: panel/tools read as the viewing user (asUser) so Confluence
// search returns what they can see — live, as-app CQL/listing returned
// empty while as-user CQL found the pages. Seed/webtrigger stay asApp
// (operator actions needing app scopes; no user context in triggers).
// One cached fixture clone per adapter instance (was two deep-clones per
// packet). loadFixture already clones, so caching the result is safe.
let _fixtureCache = null;
function cachedFixture() {
  if (!_fixtureCache) _fixtureCache = require('./impact').loadFixture();
  return _fixtureCache;
}
// Resolve a live issue to its fixture ref: exact summary match first
// (shuffled live keys still map right), positional seed-order second.
function resolveFixtureRef(key, summary) {
  const fx = cachedFixture();
  const refs = Object.keys(fx.issues || {});
  if (summary) {
    const bySummary = refs.find((r) => (fx.issues[r] || {}).summary === summary);
    if (bySummary) return bySummary;
  }
  if (refs.includes(key)) return key;
  const m = /^([A-Z]+)-(\d+)$/.exec(key || '');
  return m ? refs[parseInt(m[2], 10) - 1] || null : null;
}

function makeForgeAdapter(api, { asUser = false } = {}) {
  const asApp = asUser && typeof api.asUser === 'function' ? api.asUser() : api.asApp();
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
    // Also tries raw summary words when keys match nothing: pages often
    // cite issues by title/topic rather than key, and the live demo showed
    // key-only CQL returning empty as-app while succeeding as-user.
    async getConfluenceMentions(keys, terms) {
      const out = [];
      const seen = new Set();
      const add = (pages, mentionKey) => {
        for (const page of pages) {
          const id = `${page.space}|${page.title}`;
          if (seen.has(id)) continue;
          seen.add(id);
          page.mentions = [mentionKey];
          out.push(page);
        }
      };
      const search = async (term, mentionKey) => {
        let r;
        try {
          r = await confluence(atl.confluenceSearchPath(term));
        } catch {
          return;
        }
        if (!r.ok) return;
        add(atl.parseConfluence(await r.json(), mentionKey), mentionKey);
      };
      for (const k of keys.slice(0, 6)) {
        await search(k, k);
      }
      if (out.length === 0) {
        for (const t of (terms || []).slice(0, 6)) {
          await search(t, keys[0] || t);
        }
      }
      if (out.length === 0) {
        // Last resort: list recent pages and filter locally. The as-app
        // search endpoint returned empty live while as-user CQL worked;
        // content listing does not depend on search indexing.
        try {
          const r = await confluence('/wiki/rest/api/content?type=page&limit=25');
          if (r.ok) {
            const d = await r.json();
            const needles = [
              ...keys.map((k) => String(k).toLowerCase()),
              ...(terms || []).flatMap((t) => String(t).toLowerCase().split(/\W+/).filter((w) => w.length > 3)),
            ];
            for (const c of d.results || []) {
              const hay = `${c.title || ''} ${((c.body && c.body.storage && c.body.storage.value) || '')}`.toLowerCase();
              const hit = needles.find((n) => n && hay.includes(n));
              if (!hit) continue;
              const spaceKey = (c.space && c.space.key) || '?';
              const id = `${spaceKey}|${c.title}`;
              if (seen.has(id)) continue;
              seen.add(id);
              out.push({
                title: c.title || '(untitled)',
                space: spaceKey,
                url: (c._links && c._links.webui) || null,
                mentions: [keys[0] || hit],
                updated:
                  (c.history && c.history.lastUpdated && c.history.lastUpdated.when) ||
                  (c.version && c.version.when) ||
                  'unknown',
              });
            }
          }
        } catch {
          // listing failed: caller surfaces the gap, never silent success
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
    // Opt-in demo scenarios (F2/R1): fixture contradiction/withdrawal/what-if
    // attach live ONLY when PHYSIS_DEMO_SCENARIOS=1 (set per-environment at
    // deploy). Default off preserves the no-leak invariant — real issues
    // never get demo claims. Live→fixture mapping is by exact summary match
    // first (robust to shuffled live keys); positional seed-order fallback
    // second. Fixture loaded once per adapter (cached clone).
    getScenarios(key, summary) {
      if (process.env.PHYSIS_DEMO_SCENARIOS !== '1') return null;
      const ref = resolveFixtureRef(key, summary);
      if (!ref || !cachedFixture().scenarios || !cachedFixture().scenarios[ref]) return null;
      return cachedFixture().scenarios[ref];
    },
    getWhatif(key, summary) {
      if (process.env.PHYSIS_DEMO_SCENARIOS !== '1') return null;
      const ref = resolveFixtureRef(key, summary);
      if (!ref || !cachedFixture().whatif || !cachedFixture().whatif[ref]) return null;
      return cachedFixture().whatif[ref];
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
    // Idempotent: reuse the project when it exists, create a team-managed
    // one otherwise (fresh demo sites start with no DEMO project).
    // Enhanced JQL search (POST /rest/api/3/search/jql; the old
    // /rest/api/3/search GET 410s live). Returns the first issue key in
    // `project` whose summary exactly matches, else null. Used by the
    // panel seed button (as-user context) for idempotent re-seeding.
    async findIssueBySummary(project, summary) {
      const r = await jira('/rest/api/3/search/jql', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          jql: `project = ${project}`,
          fields: ['summary', 'status'],
          maxResults: 100,
        }),
      });
      if (!r.ok) return null;
      const d = await r.json();
      for (const iss of d.issues || []) {
        if (iss.fields && iss.fields.summary === summary) {
          return { key: iss.key, status: (iss.fields.status || {}).name || null };
        }
      }
      return null;
    },
    // Transition to a fixture status, locale-proof: match by target status
    // id first (In Progress=3, Done=10002 on the demo site — probed live),
    // then by name fragments in en/it. Returns true when transitioned.
    async transitionIssue(key, targetName) {
      const wanted = String(targetName || '').toLowerCase();
      const byId = { 'in progress': ['3'], done: ['10002'] }[wanted] || [];
      const byFrag = {
        'in progress': ['progress', 'corso', 'avanzamento'],
        done: ['done', 'complet'],
      }[wanted] || [wanted];
      const listRes = await jira(`/rest/api/3/issue/${key}/transitions`);
      if (!listRes.ok) return false;
      const { transitions } = await listRes.json();
      const match = (transitions || []).find((t) => {
        const to = t.to || {};
        if (byId.includes(String(to.id))) return true;
        const nm = String(to.name || '').toLowerCase();
        return nm === wanted || byFrag.some((f) => nm.includes(f));
      });
      if (!match) return false;
      const r = await jira(`/rest/api/3/issue/${key}/transitions`, {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({ transition: { id: String(match.id) } }),
      });
      return !!r.ok;
    },
    async ensureProject(key) {
      const existing = await jira(`/rest/api/3/project/${key}`);
      if (existing.ok) return true;
      const created = await jira('/rest/api/3/project', {
        method: 'POST',
        headers: JSON_HEADERS,
        body: JSON.stringify({
          key,
          name: key,
          projectTypeKey: 'software',
          // No projectTemplateKey: the pyxis scrum key 400s on current
          // instances ("template does not exist"); default template applies.
        }),
      });
      if (!created.ok) throw new Error(`ensureProject "${key}": HTTP ${created.status}`);
      return true;
    },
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
