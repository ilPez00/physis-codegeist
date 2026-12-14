# W8 submission pack — Codegeist (Physis Impact)

All claims below are reproducible from `~/dev/hackmaxx/submissions/codegeist`
(or the standalone `ilPez00/physis-codegeist`, 56/56 tests).

## 1. Measured numbers (reproducible)

```bash
npm ci && npm run verify:all              # one command: 56/56 + WASM OK + panel OK + 3 demo gates
# (equivalently: npm test; node wasm-core/test.js; npm run demo:all)
```

- 56/56 tests (fixtures, gates, scenarios, what-if, resolver parity, Rovo tools, identity/opt-in, summary mapping, panel dedupe, seed reuse + status transitions, mention lock-in).
- WASM core `analyze()` OK; all three demo scenarios pass `--assert` with physis
  on and off.
- Per-issue analysis parity: offline CLI and live resolver return deep-equal
  `codePath`, `scenarios`, `gaps`, `linked`, `confluence`, and what-if results.
- `npm run verify:panel` passes (parse + export contract) once deps installed.
- Live (2026-12-14): app v3.16.0 deployed; panel Seed demo created 15 DEMO
  issues idempotently live; `getImpact DEMO-1` HTTP 200 with 3 linked issues.
  Panel reads run as the viewing user (F1); demo scenarios opt-in via
  `PHYSIS_DEMO_SCENARIOS=1` (F2, panel hints when hidden on DEMO issues).

## 2. Honest limits (labelled, not hidden)

- **Live Bitbucket unverified** — commits are fixture data; no live Bitbucket call
  has been exercised against a real repo. The `read:repository:bitbucket` scope
  is excluded from the deployed manifest: it is a workspace scope and Forge
  lint forbids mixing it with the site scopes the panel needs. Bitbucket reads
  surface as an explicit gap until a workspace-scoped build ships.
- **Forge deploy done (W9), live-verified** — app `35d1adc9…` deployed to the
  development environment on 2026-12-14 (`forge lint` clean) and installed on
  demo site `one-atlas-fodo.atlassian.net` (Jira + Confluence). The Rust/WASM
  core ships inlined (base64) behind a static require, since Forge does not
  bundle loose `.wasm` files; offline gate green (56/56, WASM OK). Live proof:
  panel Seed demo created 15 DEMO issues + links in Jira (re-seed reuses by
  summary, 0 duplicates); `getImpact` on DEMO-1 returns the linked packet
  (3 links) with explicit gaps. The dev webtrigger was removed in the final
  build (round 2 R6) — panel + Rovo tools only.
- **Confluence identity (measured, F1):** as-app CQL and content listing
  returned empty on the demo site while as-user CQL found the pages.
  Panel/Rovo reads now run `asUser()` (the viewing user); panel seeding runs
  in panel context. Where evidence is still absent it is a labelled gap,
  never hidden. Seeded OPS/SEC spaces/pages were created via
  API token as the user.
- **Demo scenarios opt-in (F2):** contradiction/withdrawal/what-if attach
  live only with `PHYSIS_DEMO_SCENARIOS=1` (per-environment at deploy);
  default off preserves the no-leak invariant for real issues. The panel
  hints when scenarios are hidden on DEMO issues.
- **Panel click-through unverified in browser:** resolver, seed idempotency,
  and scenario attach were proven live (pre-removal trigger + REST smoke);
  the panel JSX (hint, Seed/Refresh buttons, links) is parse-verified only
  (`verify:panel`). Attempted 2026-12-14 with agent-browser using a copied
  logged-in Chromium profile: SSO completed and DEMO-1 rendered correctly
  (links, statuses, component), but the Forge panel iframe never mounted
  (0 iframes; no JS errors; zero resolver invocations in `forge logs`).
  Diagnosis: manifest is lint-clean (`jira:issuePanel`, `render: native`),
  installs show development Up-to-date (Jira+Confluence), yet Jira does not
  instantiate the module in either issue view — consistent with the panel
  section not being placed in this instance's issue layout (admin UI
  operation; no REST endpoint found). To close: add the Physis Impact
  section to the DEMO issue layout (Jira Settings → Issues → Layouts /
  project Configure), then the first interactive pass (hint, Seed/Refresh,
  links) is a judge-time check. The resolver/tools path behind the panel
  is proven live and unaffected.
- **Seeded statuses match the fixture (round 5):** seed transitions
  In Progress/Done issues (locale-proof: status ids 3/10002 + en/it
  name fallbacks); live DEMO distribution verified 8 To Do / 4 In
  Progress / 3 Done. Panel text uses valid UI Kit nesting (no spans).
- **Landscape (honest):** Jira already shows first-degree links, the
  marketplace has dependency-graph plugins, Confluence search finds pages,
  and Rovo summaries paragraphize hard questions. Physis Impact's edge is
  narrower and verifiable: per-fact provenance, explicit gaps instead of
  silent empties, DISPUTED facts with both assertions kept (no winner),
  withdrawal receipts with premise seqs, read-only what-ifs that never
  fabricate coherence, and depth-2 "also affected" reach labelled *via*
  its direct link. It complements those tools; it does not replace them.
- **Teamwork Graph preview constraint** — one preview surfaced by the fixture;
  documented as a constraint, not a bug fixed.

## 3. What was written vs reused (build disclosure)

- Written for this entry: `src/tools.js`, Rovo resolver wiring, `rovo:agent`
  + `action:` manifest modules (Forge 16 schema), per-issue analysis fixture,
  the tool/par/no-leak tests. The W9 webtrigger was a dev-verification tool,
  removed before submit (round 2 R6); panel Seed demo button replaces it.
- Reused from the repo/physis engine: the impact resolver, what-if hypothesis
  engine, contradiction detection, and the WASM `analyze()` core.

## 4. Retraction receipt reference

DEMO-001 withdrawal: `obs-0141` withdrawn → `claim:disclosure-received` LOST
(premise seq 47), base unchanged. Reproduce with
`node src/impact.js DEMO-001 --assert` (scenarios include the WITHDRAWAL entry).

## 5. Devpost paragraph (one on A, one on B)

**A — Evidence-grounded impact for Jira.** Physis Impact answers "what changes if
this issue moves?" from real evidence: linked issues, Confluence mentions, Bitbucket
commits, and the physis WASM core's coherence over the touched files. Contradictions
stay DISPUTED with both values visible (e.g. token TTL 3600 vs 900, no winner);
retractions propagate LOST dependents with their premise seq and leave the base
untouched.

**B — What-if without lying.** Two read-only hypotheses — "index a gap file" and
"withdraw an observation" — show the counterfactual next to the base. No fabrication:
an absent scenario reports "not available", never invented coherence.

**Framing (one line):** four lenses (impact, contradiction, withdrawal, what-if),
one model — Physis — over one evidence base.

## 6. 5-minute video script

0:00–0:30 — Title: Physis Impact. Show the panel with DEMO-001 open, three links
(if the panel section is placed in your layout; otherwise film the offline CLI
`node src/impact.js DEMO-001` — same packet, same sections).
0:30–1:30 — Base packet: linked issues, confluence mentions, commits, coherence per
file; surface the gap (`auth/middleware.rs` not indexed).
1:30–2:30 — Contradiction: `token.ttl_seconds` 3600 (Confluence) vs 900 (code) →
DISPUTED, both assertions, no winner. Say: we do not pick.
2:30–3:30 — Retraction: withdraw `obs-0141` → `claim:disclosure-received` LOST
(premise 47), base unchanged. Point at the receipt.
3:30–4:30 — What-if: "index the gap" → file enters code path; "withdraw obs-0141"
→ LOST dependents. Emphasize read-only, base intact.
4:30–5:00 — One-line B framing: four lenses, one model, one evidence base. End on
the 56/56 + demo gates.