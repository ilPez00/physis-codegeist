#!/usr/bin/env node
// Physis Impact — offline evidence-assembly core.
//
// Assembles the "impact packet" for one Jira issue from a fixture that mirrors
// what the Forge app will fetch live (issuelinks, Confluence mentions, Bitbucket
// commits) plus the code context physis-core would produce for the touched
// files. No Forge runtime, no network: the point of this file is to make the
// judge-reproducible claim ("linked items + code path + explicit gaps +
// provenance") testable before the Atlassian UI shell exists.
//
// Usage:
//   node src/impact.js DEMO-001
//   node src/impact.js DEMO-001 --no-physis
//   node src/impact.js DEMO-001 --assert     (exit 1 if a gate fails)

'use strict';
const fs = require('fs');
const path = require('path');

function loadFixture() {
  // Prefer the embedded copy: Forge bundles JS only, so the loose
  // fixture/demo.json read fails at runtime (ENOENT in the live handler).
  // Disk fallback keeps local CLI/tests working from fixture/demo.json.
  try {
    // Deep clone: require caches the module object, and callers/tests mutate
    // the returned fixture (e.g. seed tests push links) — shared state must
    // not leak between calls.
    return JSON.parse(JSON.stringify(require('./fixture-data')));
  } catch {
    const p = path.join(__dirname, '..', 'fixture', 'demo.json');
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  }
}

function buildPacket(fx, key, { usePhysis, jiraAt = '2026-12-15T14:22:00Z', analysis: analysisOverride } = {}) {
  const issue = fx.issues[key];
  if (!issue) throw new Error(`unknown issue: ${key}`);

  const provenance = [
    { source: 'Jira API', detail: `${key} (summary, status, links)`, at: jiraAt },
  ];

  const linked = (issue.links || []).map((l) => {
    const other = fx.issues[l.key];
    if (!other) return { key: l.key, type: l.type, summary: '(not found)', status: '?', missing: true };
    return { key: l.key, type: l.type, summary: other.summary, status: other.status };
  });

  const linkedKeys = new Set([key, ...linked.map((l) => l.key)]);

  // Depth-2 transitive neighbours ("also affected"): issues reachable via
  // exactly one direct link, excluding self/direct. Live path supplies
  // `indirectVia` (resolver BFS); offline derives it from fixture links.
  let indirectVia = fx.indirectVia;
  if (!indirectVia) {
    indirectVia = {};
    for (const l of linked) {
      const viaIssue = fx.issues[l.key];
      for (const l2 of (viaIssue && viaIssue.links) || []) {
        if (linkedKeys.has(l2.key)) continue;
        (indirectVia[l2.key] = indirectVia[l2.key] || []).push(l.key);
      }
    }
    for (const k of Object.keys(indirectVia)) indirectVia[k] = [...new Set(indirectVia[k])];
  }
  const indirect = Object.entries(indirectVia)
    .filter(([k]) => !linkedKeys.has(k))
    .map(([k, via]) => {
      const other = fx.issues[k];
      return {
        key: k,
        via,
        summary: other ? other.summary : '(not found)',
        status: other ? other.status : '?',
      };
    })
    .sort((a, b) => a.key.localeCompare(b.key));
  const confluence = (fx.confluence || []).filter((c) =>
    c.mentions.some((m) => linkedKeys.has(m))
  );
  for (const c of confluence) {
    provenance.push({ source: 'Confluence', detail: `${c.space}/${c.title}`, at: c.updated });
  }

  const commits = (fx.commits || []).filter((c) => c.issue === key);
  for (const c of commits) {
    provenance.push({ source: 'Bitbucket', detail: `${c.hash} ${c.message}`, at: c.date });
  }

  // Code path: files touched by commits, annotated with physis-core stats.
  const fileHits = new Map();
  for (const c of commits) {
    for (const f of c.files) {
      const hit = fileHits.get(f) || { file: f, commits: [] };
      hit.commits.push(c.hash);
      fileHits.set(f, hit);
    }
  }
  const codePath = [];
  const gaps = [];
  // Per-issue analysis: the core only sees the files this issue's commits touch,
  // so neighbours are exactly what a live run would compute (no cross-issue edges
  // leaking in from a global snapshot). Fall back to a single global `analysis`
  // only when no per-issue entry exists (e.g. a fixture that ships one).
  const perIssue = fx.analysisByIssue && fx.analysisByIssue[key];
  const analysis = analysisOverride || perIssue || fx.analysis || null;
  if (usePhysis) {
    if (!analysis) {
      gaps.push('code context unavailable (physis-core not built)');
    } else {
      const coherence = new Map((analysis.nodes || []).map((n) => [n.path, n.coherence]));
      const edges = analysis.edges || [];
      for (const hit of fileHits.values()) {
        if (coherence.has(hit.file)) {
          const neighbors = edges
            .filter((e) => e.from === hit.file || e.to === hit.file)
            .map((e) => ({ file: e.from === hit.file ? e.to : e.from, score: e.score }))
            .sort((a, b) => b.score - a.score);
          codePath.push({
            file: hit.file,
            coherence: coherence.get(hit.file),
            neighbors,
            commits: hit.commits,
          });
        } else if (fx.unindexed.includes(hit.file)) {
          gaps.push(`not indexed (no code context): ${hit.file}`);
        } else {
          gaps.push(`no physis-core data: ${hit.file}`);
        }
      }
      provenance.push({
        source: 'physis-core',
        detail: `analyze() over ${(analysis.nodes || []).length} file(s)`,
        at: analysisOverride ? jiraAt : 'fixture (captured analyze())',
      });
    }
  } else {
    gaps.push('code context unavailable (physis-core disabled)');
  }

  if (confluence.length === 0) {
    gaps.push(`no Confluence page found for "${issue.summary}"`);
  }
  if (commits.length === 0) {
    gaps.push('no Bitbucket commits reference this issue');
  }

  // Scenarios (W2 contradiction, W3 withdrawal) are derived views over the packet.
  // They never modify the base evidence; they add a receipt.
  const base = {
    issue: { key, summary: issue.summary, status: issue.status },
    linked,
    indirect,
    confluence,
    codePath,
    gaps,
    provenance,
    scenarios: [],
  };

  const scenarioFx = fx.scenarios && fx.scenarios[key];
  if (scenarioFx) {
    const { contradiction, withdraw } = require('./scenarios');
    for (const c of scenarioFx.contradictions || []) {
      base.scenarios.push(contradiction(base, c.fact, c.assertions));
    }
    for (const w of scenarioFx.withdrawals || []) {
      base.scenarios.push(withdraw(base, w.observation, w.dependents));
    }
  }

  // What-if (W4): counterfactual hypotheses. Read-only; the base is never modified.
  const whatif = [];
  const hypothesise = require('./whatif').hypothesise;
  const compare = require('./whatif').compare;
  const fxHyp = fx.whatif && fx.whatif[key];
  // Resolver/live path supplies hypotheses via an optional `whatifOverride` so
  // the tool layer can compute counterfactuals without shipping the fixture.
  const hyps = fx.whatifOverride && fx.whatifOverride[key];
  const effectiveHyp = hyps || fxHyp;
  if (effectiveHyp && usePhysis) {
    for (const h of effectiveHyp) {
      const scenario = hypothesise(base, h);
      scenario.comparison = compare(base, scenario);
      whatif.push(scenario);
    }
  }
  base.whatif = whatif;

  return base;
}

function render(p) {
  const out = [];
  out.push(`PHYSIS IMPACT — ${p.issue.key}`);
  out.push(`"${p.issue.summary}"  [${p.issue.status}]`);
  out.push('');
  out.push(`DIRECTLY LINKED (from Jira issuelinks)`);
  if (p.linked.length === 0) out.push('  (none)');
  for (const l of p.linked) {
    out.push(`  - ${l.key} (${l.type}) — ${l.summary} [${l.status}]`);
  }
  out.push('');
  out.push(`ALSO AFFECTED (depth-2, via direct links)`);
  if (!p.indirect || p.indirect.length === 0) out.push('  (none)');
  for (const l of p.indirect || []) {
    out.push(`  - ${l.key} (via ${l.via.join(', ')}) — ${l.summary} [${l.status}]`);
  }
  out.push('');
  out.push(`CONFLUENCE`);
  if (p.confluence.length === 0) out.push('  (none found)');
  for (const c of p.confluence) out.push(`  - ${c.space}/${c.title} (updated ${c.updated})`);
  out.push('');
  out.push(`CODE PATH (from Bitbucket commits, via physis-core)`);
  if (p.codePath.length === 0) out.push('  (unavailable)');
  for (const f of p.codePath) {
    const near = (f.neighbors || [])
      .slice(0, 3)
      .map((n) => `${n.file.split('/').pop()} ${n.score.toFixed(3)}`)
      .join(', ');
    out.push(
      `  - ${f.file} — coherence ${f.coherence.toFixed(3)}${near ? `  near: ${near}` : ''}  [${f.commits.join(', ')}]`
    );
  }
  out.push('');
  out.push(`EVIDENCE GAPS`);
  if (p.gaps.length === 0) out.push('  (none)');
  for (const g of p.gaps) out.push(`  ! ${g}`);
  out.push('');
  out.push(`PROVENANCE`);
  for (const s of p.provenance) out.push(`  ${s.source} — ${s.detail} @ ${s.at}`);

  if (p.scenarios && p.scenarios.length) {
    out.push('');
    out.push(`SCENARIOS (derived; base evidence unchanged)`);
    for (const s of p.scenarios) {
      if (s.type === 'CONTRADICTION') {
        out.push(`  DISPUTED: ${s.fact} — no winner`);
        for (const a of s.assertions)
          out.push(`    - ${a.value} [${a.kind}] by ${a.source}${a.at ? ' @ ' + a.at : ''}`);
      } else if (s.type === 'WITHDRAWAL') {
        out.push(`  WITHDRAWN: ${s.withdrawn.id} (${s.withdrawn.status})`);
        for (const l of s.lost) {
          out.push(
            `    - LOST: ${l.claim} because ${l.because}${
              l.premiseSeq != null ? ` (premise seq ${l.premiseSeq})` : ''
            }`
          );
        }
        out.push('    base packet unchanged');
      }
    }
  }

  if (p.whatif && p.whatif.length) {
    out.push('');
    out.push('WHAT IF (counterfactual; base evidence unchanged)');
    for (const h of p.whatif) {
      const r = h.result || {};
      out.push(`  HYPOTHESIS: ${h.hypothesis.kind}${h.hypothesis.observation ? ' — ' + h.hypothesis.observation : ''}`);
      if (r.lost && r.lost.length)
        for (const l of r.lost)
          out.push(`    - LOST: ${l.claim} (premise seq ${l.premiseSeq != null ? l.premiseSeq : '?'})`);
      if (r.unknownCoherence && r.unknownCoherence.length)
        out.push(`    - would enter code path: ${r.unknownCoherence.join(', ')} (coherence UNKNOWN — not fabricated)`);
      const c = h.comparison;
      if (c) {
        if (c.stable) out.push('    no change vs base');
        else for (const d of c.changes) out.push(`    ~ ${d.what}: ${d.base} -> ${d.scenario}`);
      }
    }
  }
  return out.join('\n');
}

function assertGates(p, { usePhysis, requireGap = true }) {
  const failures = [];
  if (p.linked.length < 3) failures.push(`expected >=3 linked items, got ${p.linked.length}`);
  // A fully-evidenced issue has no gap; a gap is only required when the caller
  // asks for it (the demo uses one indexed-out file to show the gap is surfaced).
  if (requireGap && p.gaps.length < 1)
    failures.push('expected >=1 evidence gap (pass requireGap:false for a fully-evidenced issue)');
  if (!p.provenance.some((s) => s.source === 'Jira API')) failures.push('missing Jira provenance');
  for (const l of p.linked) {
    if (!p.provenance.some((s) => s.source === 'Jira API')) failures.push(`no provenance for ${l.key}`);
  }
  if (usePhysis && p.codePath.length < 1) failures.push('physis on: expected >=1 code-path file');
  if (!usePhysis && p.codePath.length !== 0) failures.push('physis off: code path must be empty');
  if (!usePhysis && !p.gaps.some((g) => /physis-core disabled/.test(g)))
    failures.push('physis off: expected explicit "disabled" gap');
  return failures;
}

function main() {
  const args = process.argv.slice(2);
  const key = args.find((a) => !a.startsWith('--')) || 'DEMO-001';
  const usePhysis = !args.includes('--no-physis');
  const doAssert = args.includes('--assert');
  // Default: require a gap only for issues the fixture marks as gap-demo.
  // Use --allow-clean to assert on a fully-evidenced issue.
  const requireGap = !args.includes('--allow-clean');

  const fx = loadFixture();
  const packet = buildPacket(fx, key, { usePhysis });
  console.log(render(packet));

  if (doAssert) {
    // The fixture declares per-issue expectations; the CLI flag overrides.
    const expect = (fx.expect && fx.expect[key]) || {};
    const requireGap = args.includes('--allow-clean') ? false : expect.requireGap !== false;
    const failures = assertGates(packet, { usePhysis, requireGap });
    if (failures.length) {
      console.error('\nGATE FAILED:');
      for (const f of failures) console.error(`  - ${f}`);
      process.exit(1);
    }
    console.log('\nAll gates passed.');
  }
}

if (require.main === module) main();
module.exports = { buildPacket, render, assertGates, loadFixture };
