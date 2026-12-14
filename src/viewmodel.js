'use strict';
// Pure mapping from an impact packet to a display view-model. Shared by the
// UI Kit panel (rendered by Forge) and unit-tested offline, so what the panel
// shows is exactly what the demo prints.

function toViewModel(packet) {
  const p = packet || {};
  const issue = p.issue || {};
  return {
    title: `Physis Impact — ${issue.key || '?'}`,
    subtitle: `"${issue.summary || ''}" [${issue.status || '?'}]`,
    sections: [
      {
        heading: 'Directly linked',
        items: (p.linked || []).map(
          (l) => `${l.key} (${l.type}) — ${l.summary} [${l.status}]`
        ),
      },
      {
        heading: 'Also affected (via direct links)',
        items: (p.indirect || []).map(
          (l) => `${l.key} (via ${l.via.join(', ')}) — ${l.summary} [${l.status}]`
        ),
      },
      {
        heading: 'Confluence',
        // Structured items so the panel can link titles (url may be null
        // offline/fixtures — panel falls back to plain text).
        items: (p.confluence || []).map((c) => ({
          text: `${c.space}/${c.title} (updated ${c.updated})`,
          url: c.url || null,
        })),
      },
      {
        heading: 'Code path',
        items: (p.codePath || []).map((f) => {
          const near = (f.neighbors || [])
            .slice(0, 3)
            .map((n) => `${n.file.split('/').pop()} ${n.score.toFixed(3)}`)
            .join(', ');
          const coh = typeof f.coherence === 'number' ? f.coherence.toFixed(3) : '?';
          return `${f.file} — coherence ${coh}${near ? `; near ${near}` : ''}`;
        }),
      },
      {
        heading: 'Evidence gaps',
        items: p.gaps || [],
      },
      {
        heading: 'Provenance',
        items: (p.provenance || []).map((s) => `${s.source} — ${s.detail} @ ${s.at}`),
      },
    ],
    // Structured nodes for the panel to render as distinct cards.
    scenarioNodes: scenarioNodes(p.scenarios),
    whatifNodes: whatifNodes(p.whatif),
    // S2: true when demo scenarios are absent (flag off) — panel hints on
    // DEMO-* issues only, so judges know where the differentiators went.
    demoScenariosHidden: !((p.scenarios && p.scenarios.length) || (p.whatif && p.whatif.length)),
  };
}

// Structured sub-parts for the panel, so contradiction and withdrawal render
// as distinct cards (both sides of a dispute, LOST dependents with their
// premise) rather than flat text. Each returns an array of render items with a
// `kind`; flat string items stay supported by the panel.
function scenarioNodes(scenarios) {
  return (scenarios || []).map((s) => {
    if (s.type === 'CONTRADICTION') {
      return {
        kind: 'contradiction',
        heading: `DISPUTED: ${s.fact}`,
        note: s.resolved ? 'resolved' : 'no winner',
        assertions: (s.assertions || []).map((a) => ({
          kind: a.kind || 'attributed',
          value: String(a.value),
          source: a.source || 'unknown',
          at: a.at || null,
        })),
      };
    }
    if (s.type === 'WITHDRAWAL') {
      return {
        kind: 'withdrawal',
        heading: `WITHDRAWN: ${s.withdrawn.id} (${s.withdrawn.status})`,
        note: s.baseUnchanged ? 'base evidence unchanged' : null,
        lost: (s.lost || []).map((l) => ({
          claim: l.claim,
          status: l.status || 'LOST',
          because: l.because || null,
          premiseSeq: l.premiseSeq != null ? l.premiseSeq : null,
        })),
      };
    }
    return { kind: 'other', text: String(s.type || s) };
  });
}

function whatifNodes(whatif) {
  return (whatif || []).map((h) => {
    const r = h.result || {};
    const node = {
      kind: 'hypothesis',
      heading: `${h.hypothesis.kind} — ${h.hypothesis.observation || h.hypothesis.kind}`,
      lost: (r.lost || []).map((l) => ({
        claim: l.claim,
        status: l.status || 'LOST',
        premiseSeq: l.premiseSeq != null ? l.premiseSeq : null,
      })),
      unknownCoherence: r.unknownCoherence || [],
      changes: (h.comparison && !h.comparison.stable ? h.comparison.changes : []).map((d) => ({
        what: d.what,
        base: d.base,
        scenario: d.scenario,
      })),
      stable: !!(h.comparison && h.comparison.stable),
    };
    return node;
  });
}

module.exports = { toViewModel };
// The Forge UI Kit is an ES module and default-imports this file, so also provide
// a default export. `module.exports` stays for the offline CJS tests.
module.exports.default = toViewModel;
module.exports.toViewModel = toViewModel;
