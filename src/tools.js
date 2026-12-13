'use strict';
// Rovo / MCP tool surface for Physis Impact.
//
// The four operations are thin, declarative wrappers over the SAME
// getImpactData() path the Forge panel uses — no second implementation.
// Every tool is read-only (safe to expose to an agent). The one side-effecting
// action, withdraw, is expressed here as a *read* of the withdrawal scenario;
// the actual evidence retraction stays an approval-gated operation in the
// engine (see PLAN.md W6: "read-only or approval-gated").
//
// Shared with the panel: the panel calls getImpactData via the Forge resolver;
// these tools call the same function through an injected adapter. Both return
// the same packet shape (see test/tools.test.js).

const { getImpactData } = require('./resolver');

// Contract (all async, take an `api` adapter identical to resolver.js):
//   physis_impact(issue_key) -> full packet
//   physis_contradict(issue_key) -> { issue_key, contradictions: [...] }
//   physis_scenario(issue_key, hypothesis) -> { issue_key, hypothesis, result, comparison }
//   physis_withdraw(issue_key, observation_id) -> { issue_key, withdrawn, lost, baseUnchanged }
//
// `hypothesis` for physis_scenario is one of: "index", "withdraw", or an object
// { kind, observation } (mirrors src/whatif.js).

const KINDS = ['index', 'withdraw'];

function assertKey(issue_key) {
  if (!issue_key || typeof issue_key !== 'string') {
    return Promise.reject(new Error('issue_key is required'));
  }
  return Promise.resolve();
}

function pickScenario(packet, kind, observation) {
  if (kind === 'index') {
    return packet.whatif.find((h) => h.hypothesis.kind === 'index');
  }
  if (kind === 'withdraw') {
    return packet.whatif.find(
      (h) => h.hypothesis.kind === 'withdraw' && (!observation || h.hypothesis.observation === observation)
    );
  }
  return undefined;
}

const tools = {
  // Full evidence packet for an issue — same shape the panel shows.
  async physis_impact(api, issue_key) {
    await assertKey(issue_key);
    return getImpactData(api, issue_key, { usePhysis: true });
  },

  // Only the contradiction scenarios (DISPUTED facts, both assertions, no winner).
  async physis_contradict(api, issue_key) {
    await assertKey(issue_key);
    const packet = await getImpactData(api, issue_key, { usePhysis: true });
    return {
      issue_key,
      contradictions: (packet.scenarios || []).filter((s) => s.type === 'CONTRADICTION').map((s) => ({
        fact: s.fact,
        status: s.status,
        resolved: s.resolved,
        assertions: s.assertions,
        provenance: s.provenance,
      })),
    };
  },

  // A counterfactual ("what if") for an issue, optionally narrowed to one
  // hypothesis/observation. Read-only; the base packet is never modified.
  async physis_scenario(api, issue_key, hypothesis) {
    await assertKey(issue_key);
    const packet = await getImpactData(api, issue_key, { usePhysis: true });

    if (hypothesis && typeof hypothesis === 'object') {
      if (!KINDS.includes(hypothesis.kind)) {
        throw new Error(`unknown hypothesis kind: ${hypothesis.kind}`);
      }
      const h = pickScenario(packet, hypothesis.kind, hypothesis.observation);
      if (!h) {
        return { issue_key, hypothesis, found: false, note: 'no such scenario in this packet' };
      }
      return { issue_key, hypothesis: h.hypothesis, result: h.result, comparison: h.comparison, found: true };
    }

    if (hypothesis === undefined || hypothesis === null) {
      // No hypothesis given: return every what-if.
      return { issue_key, hypotheses: packet.whatif || [] };
    }

    const kind = String(hypothesis);
    if (!KINDS.includes(kind)) throw new Error(`unknown hypothesis kind: ${kind}`);
    const h = pickScenario(packet, kind, null);
    if (!h) return { issue_key, hypothesis: kind, found: false, note: 'no such scenario in this packet' };
    return { issue_key, hypothesis: h.hypothesis, result: h.result, comparison: h.comparison, found: true };
  },

  // Inspect the withdrawal for a specific observation: which dependents go LOST
  // and with what premise, and confirm the base would be unchanged.
  async physis_withdraw(api, issue_key, observation_id) {
    await assertKey(issue_key);
    const packet = await getImpactData(api, issue_key, { usePhysis: true });
    const w = (packet.scenarios || []).find(
      (s) => s.type === 'WITHDRAWAL' && (!observation_id || s.withdrawn.id === observation_id)
    );
    if (!w) {
      return { issue_key, observation: observation_id || null, found: false, note: 'no withdrawal scenario for this issue' };
    }
    return {
      issue_key,
      withdrawn: w.withdrawn,
      lost: w.lost,
      baseUnchanged: w.baseUnchanged,
      provenance: w.provenance,
    };
  },
};

module.exports = { tools };