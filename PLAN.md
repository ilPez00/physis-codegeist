# Physis Impact — Atlassian Codegeist 2026: build plan (merged: A then B)

Status: 2026-12-13. Entry: `submissions/codegeist/` (new repo, standalone Forge app).
Deadline: 2026-12-22 12:00 Pacific (21:00 Italy).

## 0. What "merge A then B" means here

**A (build):** Physis Impact is a Jira issue panel that answers "what else changes, and why?" —
linked items, Confluence pages, the code path touched by commits, explicit evidence gaps, and
provenance on every claim. It is built and judged on this.

**B (framing, then later work):** the panel is one lens over a universal Physis world model.
The write-up and the demo's second half present the same engine seen through four lenses
(executive / engineering / operations / legal) over one object graph. Atlassian is the
environment, never the architecture: Physis owns ontology, world model, provenance and
recomputation; Atlassian supplies facts; the panel and the Rovo/MCP tools are generated
per task.

B does not mean shipping four apps. It means one engine, one demo path, and an explicit
positioning. A is the deliverable that must work; B is the claim that must be true of the
engine and demonstrable in the video in one beat.

## 1. Non-negotiable constraints

1. **Do not build a generic AI assistant. Do not build another Jira dashboard.**
2. Central question: *if one thing changes, what else changes, and why?*
3. Never invent citations. Never silently accept truncated extraction. A truncated fetch is
   a gap, not a fact.
4. Provenance records provenance, not truth. A proposition is classified as observed fact /
   attributed assertion / inference / assumption / disputed proposition / unknown.
5. Never silently modify the authoritative record. Applying a change needs explicit approval.
6. Append-only and reversible.
7. Destructive changes to `physis-next` worktrees/histories/branches: forbidden.
8. Do not commit free-agent credentials. Keys live in `~/.env`.
9. The engine must run installably without the operator's private machine. The judge must be
   able to reproduce the workflow. Anything that only runs on the author's machine is a demo
   prop, not the product.
10. Teamwork Graph is Preview: use curated/persisted Cypher, not raw `cypherQuery`.
11. `app.rovo` metadata is mandatory from 2027-01-05 (first judging day). Include it now.
12. Do not present stubs as working. Every number in the submission must be reproducible.

## 2. What already exists and is verified (2026-12-13)

- `npm test` → **20/20 pass**.
- `node src/impact.js DEMO-001 --assert` → exits 0, full packet, "All gates passed."
- `--no-physis` changes output (no code path, explicit "disabled" gap).
- `node wasm-core/test.js` → "WASM OK" (`auth/session.rs` ↔ `auth/token_handler.rs` at 0.883).
- Existing assets: `impact.js` (offline core), `resolver.js` (live orchestration, injected API),
  `forge-adapter.js` (real Forge-backed adapter), `atlassian.js` (URL builders + parsers,
  unit-tested, not exercised against a live site), `seed.js` (15-issue fixture → Jira/Confluence
  writes with key remapping), `viewmodel.js`, `manifest.yml` (issue panel + nodejs22.x function),
  `fixture/demo.json` (15 issues, 3 pages, 7 commits, scenarios, what-if), `wasm-core/pkg` prebuilt,
  `vendor/physis-core` (Apache-2.0), `build-disclosure.md`.

**Known defect found by running, not reading:** `fixture/demo.json` commits touch
`auth/middleware.rs` (commit `b7c2d1f`) but `middleware.rs` is absent from `analysis.nodes` and
present in `unindexed`. `buildPacket` handles this correctly (gap "not indexed"), but the
fixture is self-inconsistent: the same file is simultaneously "committed" and "not in the
analysis block". Any judge who diffs the fixture sees a broken example. This must be fixed
before the submission, not after.

**Known gap:** `DEMO-071` ("Deprecate legacy token format") has 1 link, no commits, no page, so
it renders with an empty code path and `--assert` fails it (expects ≥3 links, ≥1 gap). 11 of 15
issues have zero links. The fixture is one rich issue plus decoys, not a scenario.

## 3. Work items, in order

### W1 — Fixture correctness (blocker for everything else)
Rebuild `fixture/demo.json` so that for every issue used in the demo, the `analysis` block and
`unindexed` agree, and every issue is either fully evidenced or deliberately gapped.
Rules:
- A file named in a commit is either in `analysis.nodes` (with coherence) or in `unindexed`
  (with a gap) — never both, never neither.
- Keep `middleware.rs` as the deliberate gap: it is the honest demonstration that
  "not indexed" is a real, surfaced state, not a failure.
- Add `DEMO-071` commits and a page so it becomes a second fully-evidenced issue, or mark it
  as a deliberate gap issue and say so in the README.
- Assert the invariant with a fixture self-test (`test/fixture.test.js`): for every commit file,
  `(in analysis) XOR (in unindexed)` must hold, and every gap must be explainable.

Done when: self-test passes, `DEMO-001 --assert` and the new issue both pass, and no file is
in both lists.

### W2 — Contradiction case (the differentiator #1)
Add to the fixture and to `impact.js`:
- A claim with two attributed assertions that disagree, e.g. "token TTL is 3600s" per Confluence
  `Token rotation runbook` vs "ttl: 900" in `auth/token_handler.rs`.
- Both preserved, classified `DISPUTED`, with both sources cited. No winner chosen by the core.
- Panel renders a "Disputed" section; view-model includes it; CLI prints it.

Done when: `--assert` passes for the affected issue, the CLI shows both assertions with
provenance, and no code path silently picks one.

### W3 — Retraction case (the differentiator #2)
Reuse the existing machinery rather than reimplement it:
- `physis-argumentation` already provides retraction with receipts and the Veneto experiment
  (`claim:C9` LOST at seq 47) is the proven reference.
- In the app: a scenario where one observation is withdrawn, and a claim that depended on it
  flips to LOST with the premise sequence cited.
- Implement as a `scenarios` block in the fixture + a `withdrawObservation` handler; keep the
  base packet immutable, show the scenario packet side by side.

Done when: the before/after shows a dependent claim going LOST with its premise, the base packet
is unchanged, and there is a test for both states.

### W4 — "What changes if" view (branch/compare, read-only first)
Use existing engine mechanisms (`physis whatif`, branch/compare in `physis-query`), not a new
engine. Phase 1: report-only — compute the diff, do not write anything.
- Input: base packet + a hypothesis (e.g. "middleware is indexed", "TTL is 900").
- Output: which claims, gaps, linked items and code-path files change.
- Guard: no write to the authoritative record; explicit "this is a scenario, not a change".

Done when: a known hypothesis produces an expected diff, and a second hypothesis produces a
different diff, proving it is not a static answer.

### W5 — Live adapter path parity
- Reconcile `resolver.js` and `impact.js` so the same issue built offline and through the Forge
  resolver produces the same packet given the same inputs.
- Exercise `atlassian.js` + `forge-adapter.js` against a real dev Jira/Confluence/Bitbucket site
  once credentials exist; if Bitbucket is unavailable, say so and fall back to Jira+Confluence
  with an explicit gap, not a silent empty.
- Fix the CLI default `jiraAt` vs resolver injection inconsistency (`2026-12-15T14:22:00Z` vs
  `2026-12-16T09:00:00Z`): one default, documented.

Done when: an offline packet and a resolver packet for the same issue are byte-identical modulo
timestamp/URLs, and a test asserts the equivalence on the fixture.

### W6 — Rovo/MCP surface (bonus, and mandatory metadata by 2027-01-05)
- Expose the same operations as MCP tools: `physis_impact(issue_key)`, `physis_contradict(issue_key)`,
  `physis_scenario(issue_key, hypothesis)`, `physis_withdraw(observation_id)` — all read-only or
  approval-gated, with the same provenance.
- Add `app.rovo` metadata to the manifest so the submission qualifies for the MCP bonus before
  the 2027-01-05 cutoff.
- Keep the Forge panel calling the same handlers the MCP tools call (no second implementation).

Done when: a MCP tool call and a panel action for the same issue return the same packet shape,
and the manifest declares Rovo metadata.

### W7 — GUI polish + reproducibility
- Panel: add the Disputed, Scenario and Change-diff sections; keep the five existing sections.
- `npm run verify:panel` still builds; add a smoke test that the bundle loads the view-model.
- README: "how a judge runs this in 10 minutes" — install, seed, open panel, run the three
  scenarios (base, contradiction, retraction), run the what-if, and the offline CLI fallback
  if no site is available.

Done when: a fresh checkout with only `npm install` (offline CLI path) or a dev site (live path)
can reproduce the demo, and both paths are documented.

### W8 — Submission pack
- Devpost: one paragraph on A, one on B, the measured numbers from this repo (47/47 tests,
  gate output, wasm result, retraction receipt reference), honest limits (live Bitbucket
  unverified, `.wasm`-in-Forge pending deploy, Teamwork Graph preview constraint).
- 5-minute video script: base issue → contradiction → retract → what-if → merge proposal with
  explicit approval → one-line B framing (four lenses, one model).
- `build-disclosure.md` updated with what was written vs reused, and what is still a hypothesis.

Done when: every claim in the pack is reproducible from this repo or clearly labelled.

### W9 — Deploy (blocked on your Atlassian account/API)
- `forge login` → `forge register` → `forge deploy` → install on a dev site.
- Verify the `.wasm` loads inside the `nodejs22.x` function. If it cannot ship, fall back to a
  JS port of just the scan slice, documented as a fallback — do not claim the WASM path works
  until it does.
- Re-run the full gate after deploy with real credentials: `npm test`, both `--assert` runs,
  and one live panel render.

Done when: the app is installed on a dev site and the judge's flow works from a clean install.

## 4. Sequencing and risk

W1 → W2/W3 (parallel, both fixture-dependent) → W4 → W5 → W6 → W7 → W8. W9 can start once
credentials arrive, but its risk (wasm-in-Forge) must be tested as early as possible because
it is the one item that could force a fallback.

Risk: time. Today is 13 Dec; deadline 22 Dec 12:00 Pacific. W1–W4 are the judged core and must
land first. W5–W7 are quality. W8 is non-negotiable. W9 is the only item that can block
submission, so if credentials are late, submit with the offline path + explicit disclosure and
keep W9 as post-deadline work.

## 6. Status (2026-12-13, after this build)

Done and verified (`npm test` 56/56, `wasm-core/test.js` WASM OK, all three demo issues pass
`--assert` with physis on and off):

- **W1 fixture fixed.** `auth/middleware.rs` is deliberately in `unindexed` (the surfaced gap),
  `DEMO-071` is now fully evidenced (3 links, 2 pages, 2 code files, 0 gaps) with two commits,
  duplicates removed, and a per-issue `expect` map. Fixture self-tests assert the XOR invariant,
  no duplicates, and determinism.
- **W2 contradiction.** `src/scenarios.js:contradiction` keeps both assertions, sets
  `status: DISPUTED`, `resolved: false`. DEMO-001 asserts `token.ttl_seconds` 3600 (Confluence)
  vs 900 (code), both with provenance, no winner.
- **W3 withdrawal.** `withdraw()` marks dependents `LOST` with `premiseSeq` (claim 47) and
  `baseUnchanged: true`. Verified in CLI, view-model, and resolver.
- **W4 what-if.** `src/whatif.js` implements read-only counterfactuals over the packet:
  `index` (a not-indexed file would enter the code path; **coherence is null and reported as
  unknown — never fabricated**) and `withdraw` (reuses the withdrawal receipt). The "index"
  hypothesis is gated on `usePhysis` because it presupposes an analysis.
- **W5 partial.** Resolver parity wired: `getImpactData` accepts an optional
  `api.getScenarios(key)` and passes scenarios through only when present, so live mode never
  leaks demo claims. Tests assert offline-vs-live equality of linked/codePath/gaps/scenarios
  and that an adapter without `getScenarios` returns zero scenarios.

- **W6 done.** `src/tools.js` exposes `physis_impact` / `physis_contradict` /
  `physis_scenario` / `physis_withdraw` as thin wrappers over the same
  `getImpactData` the panel uses (no second implementation), wired into the
  Forge resolver in `src/index.js`; `manifest.yml` declares `rovo:agent` +
  `action:` modules (Forge 16 schema; top-level `app.rovo` is rejected by lint).
- **W7 done.** Panel renders structured Scenario/WhatIf cards (`src/viewmodel.js`
  `scenarioNodes`/`whatifNodes`, `src/frontend/index.jsx`); `npm run verify:panel`
  passes (parse + export contract). README carries the judge path.
- **W8 done.** `SUBMISSION-PACK.md`: measured numbers, labelled limits, build
  disclosure, retraction receipt, Devpost copy, 5-minute video script.

- **W9 done (2026-12-14).** App `35d1adc9…` deployed to development
  (v3.16.0 current, `forge lint` clean) and installed on
  `one-atlas-fodo.atlassian.net`; panel Seed demo created 15 DEMO issues +
  links live; `getImpact` returns linked packets. WASM ships inlined for
  Forge bundling. Fixes pass (F1 as-user panel reads, F2 opt-in demo
  scenarios `PHYSIS_DEMO_SCENARIOS=1`, F4/F5 deploy.sh + template tidy)
  keep the gate at 56/56. Live limits, labelled: Confluence as-app empty
  (panel now as-user), Bitbucket scope excluded (workspace-vs-site) → gap.
- **Round-2 audit fixes (2026-12-14).** R1 summary-based scenario mapping
  (robust to shuffled live keys) + cached fixture; R2 search-first
  idempotent seed via enhanced JQL (`POST /rest/api/3/search/jql`, probed
  live 200; old search 410s); R3 panel dedupe (no double render), links,
  Refresh + Seed demo buttons; R4 deploy.sh injects `FORGE_APP_ID` and
  restores the placeholder. Gate 56/56. Webtrigger removed in the final
  build (R6) — panel + Rovo tools only.
- **Rounds 3–8 (2026-12-14): steady state.** Audit loop found and fixed
  docs lag, panel dedupe/links/hint, seed idempotency + status
  transitions, mention lock-in, webtrigger removal. Live fidelity exact
  (statuses 8/4/3, mentions per fixture); gate 56/56 (v3.16.0). No new
  rounds until something drifts — reopen on: version/count changes,
  site changes, or a browser click-through check.

Run: `npm test` · `node src/impact.js DEMO-001 --assert` · `node src/impact.js DEMO-071 --assert`
· `node src/impact.js DEMO-001 --no-physis --assert` · `node wasm-core/test.js`.

- No new gap is silent: every unindexed/unknown/absent source is a named gap.
- `--assert` must pass on every issue the demo shows.
- Offline and live paths agree on the same inputs.
- No stub, no hardcoded demo answer, no fabricated citation.
- Tests are the gate, not the narrative: `npm test` green, `wasm-core/test.js` green.