# W8 submission pack — Codegeist (Physis Impact)

All claims below are reproducible from `~/dev/hackmaxx/submissions/codegeist`
(or the standalone `ilPez00/physis-codegeist` at `f92ca7c`, 47/47 tests).

## 1. Measured numbers (reproducible)

```bash
npm test                                  # 47/47 passing
node wasm-core/test.js                    # WASM OK
npm run demo:all                          # DEMO-001, DEMO-071, and --no-physis: All gates passed.
```

- 47/47 tests (fixtures, gates, scenarios, what-if, resolver parity, Rovo tools).
- WASM core `analyze()` OK; all three demo scenarios pass `--assert` with physis
  on and off.
- Per-issue analysis parity: offline CLI and live resolver return deep-equal
  `codePath`, `scenarios`, `gaps`, `linked`, `confluence`, and what-if results.
- `npm run verify:panel` passes (parse + export contract) once deps installed.

## 2. Honest limits (labelled, not hidden)

- **Live Bitbucket unverified** — commits are fixture data; no live Bitbucket call
  has been exercised against a real repo. The `read:repository:bitbucket` scope
  is excluded from the deployed manifest: it is a workspace scope and Forge
  lint forbids mixing it with the site scopes the panel needs. Bitbucket reads
  surface as an explicit gap until a workspace-scoped build ships.
- **Forge deploy done (W9), live panel pending** — app `35d1adc9…` deployed to
  the development environment on 2026-12-14 (`forge lint` clean, version 2.0.0).
  The Rust/WASM core ships inlined (base64) behind a static require, since Forge
  does not bundle loose `.wasm` files; offline gate unchanged (47/47, WASM OK).
  Installing on the demo site and seeding DEMO is the remaining live step.
- **Teamwork Graph preview constraint** — one preview surfaced by the fixture;
  documented as a constraint, not a bug fixed.

## 3. What was written vs reused (build disclosure)

- Written for this entry: `src/tools.js`, Rovo resolver wiring, `app.rovo`
  manifest metadata, per-issue analysis fixture, the tool/par/no-leak tests.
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

0:00–0:30 — Title: Physis Impact. Show the panel with DEMO-001 open, three links.
0:30–1:30 — Base packet: linked issues, confluence mentions, commits, coherence per
file; surface the gap (`auth/middleware.rs` not indexed).
1:30–2:30 — Contradiction: `token.ttl_seconds` 3600 (Confluence) vs 900 (code) →
DISPUTED, both assertions, no winner. Say: we do not pick.
2:30–3:30 — Retraction: withdraw `obs-0141` → `claim:disclosure-received` LOST
(premise 47), base unchanged. Point at the receipt.
3:30–4:30 — What-if: "index the gap" → file enters code path; "withdraw obs-0141"
→ LOST dependents. Emphasize read-only, base intact.
4:30–5:00 — One-line B framing: four lenses, one model, one evidence base. End on
the 47/47 + demo gates.