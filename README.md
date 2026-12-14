# Physis Impact — Atlassian Codegeist entry

**Deadline:** ~Dec 22–23, 2026 CET. Forge app for Jira: issue-impact analysis
grounded in evidence.

> Before a Jira issue is approved, know which code, decisions, and other work
> it actually touches — grounded in evidence, not keyword search.

---

## Status: deployed + live-verified (2026-12-14)

The Forge app (`35d1adc9…`, v3.16.0) is deployed to the development
environment and installed on the demo site
`one-atlas-fodo.atlassian.net` (Jira + Confluence). The panel's **Seed demo**
button created the 15-issue DEMO project live (idempotent: re-clicks reuse
by summary); `getImpact` returns the linked packet with explicit gaps. The
temporary dev webtrigger was removed before submit — panel + Rovo tools only.
The offline path remains the judge-reproducible proof
(`npm ci && npm run verify` → 56/56).

| Piece | State |
|---|---|
| Evidence-assembly core (`src/impact.js`) | ✅ built, runnable, self-asserting |
| Seeded DEMO fixture (15 issues / links / 3 Confluence pages / 7 commits / scenarios / what-if) | ✅ `fixture/demo.json` |
| Resolver orchestration (`src/resolver.js`) | ✅ built, unit-tested |
| Rust→WASM core (`wasm-core/`) | ✅ builds + runs in Node; inlined for Forge bundling |
| Seeding (`src/seed.js`) — plan + key remap + `seedDemo` | ✅ built, unit-tested, run live |
| Forge adapter — Jira issue fetch + create/seed calls | ✅ maps issuelinks; POSTs for seeding |
| Forge entry + manifest | ✅ `src/index.js` + `manifest.yml` (real app id `35d1adc9…`) |
| physisContext adapter (WASM) | ✅ wired — `analyze()` over file contents |
| Confluence fetch | ✅ live-verified as-user (panel identity); as-app empty → labelled gap |
| Bitbucket fetch | ⚠️ implemented + parsers tested; scope excluded (workspace-vs-site) → explicit gap |
| UI Kit panel (`render: native`, `src/frontend/index.jsx`) | ✅ renders live packets + scenario/what-if cards; `verify:panel` green |
| Deploy to dev Jira site | ✅ development env, demo site installed |
| Rovo / MCP bonus surface | ✅ 4 tools declared (`rovo:agent` + `action:` modules) |

Tests: `npm test` → 55 passing (`node --test test/*.test.js`).

---

## Run it (no Atlassian account needed)

```bash
npm test                                       # 55 tests: fixtures, gates, scenarios, what-if, resolver parity, Rovo tools, identity/opt-in, seed reuse/transitions, mention lock-in
node src/impact.js DEMO-001 --assert            # full evidence packet + gates
node src/impact.js DEMO-071 --assert            # second, fully-evidenced issue (no gap expected)
node src/impact.js DEMO-001 --no-physis --assert  # physis off: explicit disabled gap
node wasm-core/test.js                          # WASM smoke: nearest pair 0.883
```

`DEMO-001` ("Rotate API tokens") yields:
- 3 linked issues (BLOCKS / IS BLOCKED BY / RELATES TO)
- 2 Confluence pages (with update timestamps)
- 3 code files from 3 Bitbucket commits, annotated with coherence and nearest neighbours
- **1 explicit evidence gap** (`auth/middleware.rs` not indexed)
- **Scenarios**: a DISPUTED fact (`token.ttl_seconds` 3600 vs 900, no winner) and a withdrawal (`claim:disclosure-received` → LOST, premise seq 47, base unchanged)
- **What if**: index the unindexed file (coherence UNKNOWN, not fabricated) and withdraw `obs-0141` (claim LOST)

`--no-physis` removes the code-path section and adds an explicit
`code context unavailable (physis-core disabled)` gap — the output changes,
which is the Codegeist gate that proves this is not pure link traversal.

`DEMO-071` ("Deprecate legacy token format") is the control case: fully evidenced
(3 links, 2 pages, 2 code files, 0 gaps) and still passes `--assert`.

---

## Concept → physis mapping

| Codegeist requirement | What answers it here |
|---|---|
| connected data / relationships | Jira `issuelinks` + Confluence mentions + Bitbucket commit→file joins |
| code context, not keyword search | physis-core coherence + k-NN neighbours per touched file |
| evidence with provenance | every displayed fact carries source + timestamp |
| honest gaps | unindexed files and missing pages are shown, not hidden |
| Forge-native, no external server | manifest declares a Jira issue panel + Forge function only |

---

## Acceptance gates (from the plan) — current status

| Gate | Offline core |
|---|---|
| ≥3 linked items for DEMO-001 | ✅ (3) |
| ≥1 evidence-gap notice | ✅ (`auth/middleware.rs` unindexed) |
| Removing physis-core changes output | ✅ (`--no-physis`) |
| Provenance (source + timestamp) per fact | ✅ |
| Judge installs on their own dev Jira | ✅ deployed v3.16.0 on demo site (see Judge path) |
| Seeded fixture loads without intervention | ✅ panel Seed demo button (15 issues + links, idempotent) |

---

## Rust core via WASM (chosen; proven locally)

Forge functions are Node-only, so "all Rust" = **Rust core compiled to WASM +
a thin JS host shim**. The spike proved the core side works:

- `wasm-core/` — cdylib wrapper `physis-impact-core` around physis-core's
  structural / coherence / embedding APIs. `analyze(files_json) -> report_json`
  returns per-file coherence + a k-NN similarity graph. All analysis is Rust.
- Built to `wasm32-unknown-unknown` + `wasm-bindgen --target nodejs`
  (764 KB → 292 KB). `wasm-core/test.js`: 3 files → closest pair
  `session.rs ↔ token_handler.rs` (0.883); the billing file is correctly farther.
- Rebuild: `cd wasm-core && ./build.sh`
  (needs `rustup target add wasm32-unknown-unknown` + the `wasm-bindgen` CLI).
  `pkg/` is committed prebuilt, so the Forge function and the offline demo work
  from a fresh clone without a Rust toolchain; `./build.sh` regenerates it.

**Deploy unknown resolved (2026-12-14):** Forge does not bundle loose `.wasm`
files read via `fs`. The core ships inlined (base64) behind a static require
(`src/wasm-pkg/`), and the live function loads it (`analyze() over N file(s)`
provenance). Regenerate after rebuilding Rust: the inliner pattern is
documented in `src/physis-wasm.js`.

Vendored dependency: `vendor/physis-core` is the unmodified Apache-2.0
physis-core v0.2.0 source, copied into the repo so the WASM core builds from a
fresh clone with no absolute paths and no local snapshot to restore. It ships
its own `LICENSE`.

### Bitbucket / Confluence config

The adapter reads the repo from the function environment:

```
BITBUCKET_WORKSPACE=<workspace>
BITBUCKET_REPO=<repo-slug>
BITBUCKET_REF=main            # optional, default "main"
```

With it set: `getCommits` queries commits whose message references the issue and
fetches each commit's changed files; `getFileContent` pulls raw source for
`analyze()`; `getConfluenceMentions` runs a CQL text search per issue key.
Jira + Confluence shapes **were exercised live** (2026-12-14): issue
fetch/create/link and CQL search verified. Bitbucket shapes remain
defensive/unexercised — and the `read:repository:bitbucket` scope is excluded
from the deployed manifest (workspace scope cannot mix with site scopes;
lint-bisected), so live `codePath` is an explicit gap until a
workspace-scoped build ships. URL builders + parsers are unit-tested
(`test/atlassian.test.js`, `test/adapter.test.js`).

The resolver loads the wasm: `physisContext` runs `analyze()` over fetched
file contents and the code-path shows real per-file coherence + k-NN neighbours.
Live file contents need a configured Bitbucket repo (see scope note above).

---

## Judge path (10 minutes)

Offline (no account): `npm ci && npm run verify:all` → 56/56, WASM OK, panel OK,
plus all three demo gates. This is the full differentiator story in one command.

Live (dev site):
1. `forge login`; export `FORGE_APP_ID` (deploy.sh injects it and restores the
   placeholder — never commit the real ARI).
2. Optional but recommended: `forge variables set PHYSIS_DEMO_SCENARIOS 1 -e development`
   (default off = clean packet; the panel hints when hidden on DEMO issues).
3. `scripts/deploy.sh` (lint + deploy + install/upgrade commands).
4. **Place the panel section** (one-time, admin UI — no REST endpoint):
   Jira Settings → Issues → Layouts (or DEMO project → Settings → Issue layout)
   → add the **Physis Impact** app section to the layout. Without this step
   Jira never instantiates the module (0 iframes; diagnosed 2026-12-14).
5. Open any issue → **Seed demo** button (creates DEMO idempotently;
   re-clicks reuse by summary) → open DEMO-1 → Physis Impact panel.
   Panel reads run as the viewing user; expect Confluence evidence there
   (clickable titles), Bitbucket as an explicit gap.

---

## Honest limits

- The fixture is seeded data; the Forge resolver replaces it with real API
  calls live (Jira + Confluence verified; Bitbucket scope excluded → gap).
- The code-path comes from the real Rust→WASM `analyze()`; the offline
  fixture's `analysis` block is a captured snapshot of it. Live file
  contents need a configured Bitbucket repo, so deployed files with no
  fetched content show as "not indexed" (explicit gap, never silent).
- Static scanner, not a runtime taint analysis: this is change-impact context,
  not a security blast-radius guarantee.
