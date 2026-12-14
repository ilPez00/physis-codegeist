'use strict';
// "What changes if" — counterfactual scenarios over the impact packet.
//
// This is deliberately a scenario *view*, not a write. The authoritative record
// is never modified: a scenario carries a receipt and leaves the base intact.
//
// Reuses the engine's honest semantics rather than inventing a diff:
//   - physis-query whatif::retract is a bounded counterfactual over the fold and
//     explicitly never writes; its report is a counterfactual, not an edit.
//   - physis-query branch::compare_branches / merge_report are report-only.
//
// Here we model the two hypotheses that matter for a demo:
//   hypothesis "index": a file currently unindexed becomes indexed.
//   hypothesis "withdraw": an observation is withdrawn, so dependents are LOST.

function hypothesise(packet, hypothesis) {
  if (!hypothesis) throw new Error('hypothesis required');
  const base = {
    issue: packet.issue,
    linked: packet.linked,
    confluence: packet.confluence,
    codePath: packet.codePath,
    gaps: packet.gaps,
    provenance: packet.provenance,
    scenarios: packet.scenarios || [],
  };

  if (hypothesis.kind === 'withdraw') {
    const w = (packet.scenarios || []).find(
      (s) => s.type === 'WITHDRAWAL' && s.withdrawn.id === hypothesis.observation
    );
    if (!w) {
      // Absent withdrawal: report no counterfactual rather than throwing, so a
      // live adapter that lacks the scenario degrades to "not available".
      return {
        type: 'HYPOTHESIS',
        hypothesis,
        result: { lost: [], withdrawn: null, baseUnchanged: true, available: false },
        comparison: { stable: true, changes: [] },
        note: `no withdrawal scenario for ${hypothesis.observation}`,
      };
    }
    return {
      type: 'HYPOTHESIS',
      hypothesis,
      result: {
        // The withdrawn observation and its LOST dependents, exactly as the
        // receipt already recorded them.
        lost: w.lost,
        withdrawn: w.withdrawn,
        baseUnchanged: true,
      },
      // What the base would have contained, for contrast.
      base: { lost: [] },
    };
  }

  if (hypothesis.kind === 'index') {
    // A file that is currently a "not indexed" gap would move into the code path.
    const gapFiles = packet.gaps
      .filter((g) => /not indexed \(no code context\): (.+)/.test(g))
      .map((g) => g.replace(/^not indexed \(no code context\): /, ''));
    if (gapFiles.length === 0) {
      // No unindexed file to index (e.g. live packet with no Bitbucket files):
      // report unavailable instead of throwing, mirroring the withdraw branch.
      // Throwing here failed the whole live getImpact once demo scenarios
      // attached to an issue whose base packet had no such gap.
      return {
        type: 'HYPOTHESIS',
        hypothesis,
        result: { codePath: packet.codePath, gaps: packet.gaps, unknownCoherence: [], available: false },
        comparison: { stable: true, changes: [] },
        note: 'no not-indexed gap to resolve with this hypothesis',
      };
    }

    // Coherence is unknown for a file that was never indexed: we must not invent
    // a number. The honest result is "would enter the code path; coherence unknown".
    const codePath = packet.codePath.concat(
      gapFiles.map((f) => ({ file: f, coherence: null, neighbors: [], commits: [], hypothetical: true }))
    );
    const gaps = packet.gaps.filter((g) => !/not indexed \(no code context\)/.test(g));
    return {
      type: 'HYPOTHESIS',
      hypothesis,
      result: {
        codePath,
        gaps,
        // Explicit: we did not fabricate coherence for the newly indexed file.
        unknownCoherence: gapFiles,
      },
      base,
    };
  }

  throw new Error(`unknown hypothesis kind: ${hypothesis.kind}`);
}

// Compare a hypothesis against the base, reporting only differences. No writes.
function compare(base, scenario) {
  const diffs = [];
  // Linked items and Confluence do not change in these hypotheses; only gaps,
  // code path and LOST claims can move. Compare those explicitly.
  const bg = (base.gaps || []).length;
  const sg = (scenario.result.gaps != null ? scenario.result.gaps : base.gaps || []).length;
  if (bg !== sg) diffs.push({ what: 'evidence gaps', base: bg, scenario: sg });

  const bc = (base.codePath || []).length;
  const sc = (scenario.result.codePath || base.codePath || []).length;
  if (bc !== sc) diffs.push({ what: 'code-path files', base: bc, scenario: sc });

  if (scenario.result && scenario.result.lost && scenario.result.lost.length)
    diffs.push({ what: 'claims LOST by withdrawal', base: 0, scenario: scenario.result.lost.length });

  return { changes: diffs, stable: diffs.length === 0 };
}

module.exports = { hypothesise, compare };