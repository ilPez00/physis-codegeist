'use strict';
// Seeds the DEMO project into a Jira/Confluence site so a judge can reproduce
// the demo on their own instance without manual issue entry.
//
// Two parts:
//   buildSeedPlan(fixture)  -> ordered, pure description of the writes
//   runSeed(api, fixture)   -> executes it through an injected adapter
//
// The subtle part (and why this is unit-tested) is ordering and key remapping:
// links reference issues that do not exist until the creates run, so a planned
// ref ("DEMO-001") must be replaced by the real key Jira returns.

function buildSeedPlan(fx) {
  const creations = Object.keys(fx.issues).map((ref) => ({
    op: 'createIssue',
    ref,
    summary: fx.issues[ref].summary,
    components: fx.issues[ref].components || [],
    status: fx.issues[ref].status,
  }));

  // Links run only after every issue exists. Keep the planned `from`/`to` refs;
  // runSeed substitutes real keys.
  const links = [];
  for (const [ref, issue] of Object.entries(fx.issues)) {
    for (const l of issue.links || []) {
      if (!(l.key in fx.issues)) {
        throw new Error(`seed plan: ${ref} links to unknown issue ${l.key}`);
      }
      links.push({ op: 'createLink', from: ref, to: l.key, type: l.type });
    }
  }

  const confluence = (fx.confluence || []).map((c) => ({
    op: 'createPage',
    space: c.space,
    title: c.title,
    mentions: c.mentions || [],
  }));

  return { creations, links, confluence };
}

// Map a fixture link ("BLOCKS" / "IS BLOCKED BY" / "RELATES TO") to a Jira
// issueLink body given the already-created real keys.
function toJiraLink(fromKey, toKey, type) {
  const t = String(type || '').trim().toUpperCase();
  if (t === 'BLOCKS') {
    return { type: { name: 'Blocks' }, outwardIssue: { key: fromKey }, inwardIssue: { key: toKey } };
  }
  if (t === 'IS BLOCKED BY') {
    return { type: { name: 'Blocks' }, outwardIssue: { key: toKey }, inwardIssue: { key: fromKey } };
  }
  if (t === 'RELATES TO') {
    return { type: { name: 'Relates' }, inwardIssue: { key: fromKey }, outwardIssue: { key: toKey } };
  }
  throw new Error(`seed: unsupported link type ${type}`);
}

async function runSeed(api, fx, { jiraProject = fx.project } = {}) {
  const plan = buildSeedPlan(fx);
  const mapping = {};

  // Fresh sites have no DEMO project; createIssue then 400s. Ensure it
  // exists first (idempotent: reuse when already present).
  if (api.ensureProject) {
    await api.ensureProject(jiraProject);
  }

  // Search-first reuse (R2): an adapter may offer findIssueBySummary;
  // existing issues are reused instead of duplicated, so re-seeding is
  // safe. Adapters without it keep create-all behaviour.
  let reused = 0;
  const currentStatus = {}; // ref -> live status name (when finder reports it)
  for (const c of plan.creations) {
    let found = null;
    if (api.findIssueBySummary) {
      try {
        found = await api.findIssueBySummary(jiraProject, c.summary);
      } catch {
        found = null; // search unavailable: fall through to create
      }
    }
    // Finder may return a bare key (older adapters) or {key, status}.
    const foundKey = found && typeof found === 'object' ? found.key : found;
    if (foundKey) {
      mapping[c.ref] = foundKey;
      if (found && typeof found === 'object' && found.status) currentStatus[c.ref] = found.status;
      reused += 1;
      continue;
    }
    const created = await api.createIssue({
      project: jiraProject,
      summary: c.summary,
      components: c.components,
    });
    mapping[c.ref] = created.key;
  }

  // Status fidelity (U1): created issues land in To Do; transition to the
  // fixture status best-effort. Failures become gaps, never fatal.
  const transitionGaps = [];
  let transitioned = 0;
  if (api.transitionIssue) {
    for (const c of plan.creations) {
      const target = c.status;
      if (!target || target === 'To Do') continue;
      if (currentStatus[c.ref] && sameStatus(currentStatus[c.ref], target)) continue;
      try {
        const ok = await api.transitionIssue(mapping[c.ref], target);
        if (ok) transitioned += 1;
        else transitionGaps.push(`transition ${mapping[c.ref]} -> ${target}: no matching transition`);
      } catch (e) {
        transitionGaps.push(`transition ${mapping[c.ref]} -> ${target}: ${String((e && e.message) || e)}`);
      }
    }
  }

  // Duplicate links 400 on re-seed (link already exists): skip with a
  // note instead of failing the whole seed, mirroring Confluence gaps.
  const skippedLinks = [];
  for (const l of plan.links) {
    const fromKey = mapping[l.from];
    const toKey = mapping[l.to];
    if (!fromKey || !toKey) {
      throw new Error(`seed: unresolved key for ${l.from} -> ${l.to}`);
    }
    try {
      await api.createLink(toJiraLink(fromKey, toKey, l.type));
    } catch (e) {
      skippedLinks.push(`link ${fromKey} ${l.type} ${toKey}: ${String((e && e.message) || e)}`);
    }
  }

  // Confluence page creation needs a write scope the deployed app may not
  // hold (401 as-app on fresh sites). Never fail the whole seed for it:
  // record each skipped page as an explicit gap instead.
  const gaps = [];
  for (const page of plan.confluence) {
    try {
      await api.createPage({
        space: page.space,
        title: page.title,
        mentions: page.mentions.map((ref) => mapping[ref] || ref),
      });
    } catch (e) {
      gaps.push(`confluence page "${page.title}" (${page.space}): ${String((e && e.message) || e)}`);
    }
  }

  return {
    mapping,
    created: {
      issues: plan.creations.length - reused,
      links: plan.links.length - skippedLinks.length,
      pages: plan.confluence.length - gaps.length,
    },
    reused,
    transitioned,
    skippedLinks,
    gaps: [...gaps, ...transitionGaps],
  };
}

// Locale-proof status comparison: en/it display names for the same state.
function sameStatus(liveName, targetName) {
  const canon = (s) => {
    const n = String(s || '').toLowerCase();
    if (n.includes('progress') || n.includes('corso')) return 'in progress';
    if (n.includes('done') || n.includes('complet')) return 'done';
    if (n.includes('to do') || n.includes('completare') || n === 'da completare') return 'to do';
    return n;
  };
  return canon(liveName) === canon(targetName);
}

module.exports = { buildSeedPlan, toJiraLink, runSeed };
