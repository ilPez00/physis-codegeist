'use strict';
// Contradictions and retractions over the impact packet.
//
// These are model operations, not display tweaks: they preserve every source and
// record why something changed. The base packet is never mutated; a scenario is a
// derived view that carries a receipt.
//
//   contradiction: two attributed assertions about the same fact disagree -> DISPUTED,
//                  both preserved, no winner chosen by the core.
//   withdraw     : remove one observation -> recompute dependent claims, report LOST
//                  with the premise sequence that justified them.

function byKey(packet, key) {
  const l = (packet.linked || []).find((x) => x.key === key);
  return l || null;
}

// A contradiction is built from two sources that both assert the same fact.
// `fact` is a stable key; `assertions` are {source, value, at, kind}.
function contradiction(packet, fact, assertions) {
  if (!assertions || assertions.length < 2)
    throw new Error('contradiction needs >=2 assertions');
  const values = new Set(assertions.map((a) => a.value));
  if (values.size < 2) throw new Error(`contradiction "${fact}" assertions agree: ${[...values].join(', ')}`);
  return {
    type: 'CONTRADICTION',
    fact,
    assertions,
    status: 'DISPUTED',
    // Deliberately no winner: the panel shows both and asks the human.
    resolved: false,
    provenance: assertions.map((a) => ({
      source: a.source,
      detail: `${fact} = ${a.value}`,
      at: a.at || null,
    })),
  };
}

// Withdraw an observation and recompute what depended on it.
// `dependents` are claims whose premise includes the withdrawn observation.
function withdraw(packet, observationId, dependents) {
  const withdrawn = { id: observationId, status: 'WITHDRAWN' };
  const lost = (dependents || []).map((d) => ({
    claim: d.claim,
    status: 'LOST',
    because: `depends on ${observationId}`,
    premiseSeq: d.premiseSeq != null ? d.premiseSeq : null,
  }));
  return {
    type: 'WITHDRAWAL',
    withdrawn,
    lost,
    // The base packet is untouched; this is a receipt for a derived scenario.
    baseUnchanged: true,
    provenance: [
      {
        source: 'physis-core',
        detail: `withdraw ${observationId}; recompute ${lost.length} claim(s)`,
        at: null,
      },
    ],
  };
}

module.exports = { contradiction, withdraw, byKey };