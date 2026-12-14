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

  for (const c of plan.creations) {
    const created = await api.createIssue({
      project: jiraProject,
      summary: c.summary,
      components: c.components,
    });
    mapping[c.ref] = created.key;
  }

  for (const l of plan.links) {
    const fromKey = mapping[l.from];
    const toKey = mapping[l.to];
    if (!fromKey || !toKey) {
      throw new Error(`seed: unresolved key for ${l.from} -> ${l.to}`);
    }
    await api.createLink(toJiraLink(fromKey, toKey, l.type));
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
      issues: plan.creations.length,
      links: plan.links.length,
      pages: plan.confluence.length - gaps.length,
    },
    gaps,
  };
}

module.exports = { buildSeedPlan, toJiraLink, runSeed };
