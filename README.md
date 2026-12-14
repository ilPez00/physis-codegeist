# Physis Impact — Atlassian Codegeist entry

**Deadline:** ~Dec 22–23, 2026 CET. Forge app for Jira: issue-impact analysis
grounded in evidence.

> Before a Jira issue is approved, know which code, decisions, and other work
> it actually touches — grounded in evidence, not keyword search.

---

## Status: offline core built, Forge shell pending login

The part a judge can reproduce without your Atlassian account is **done and
runnable**. The Forge UI shell + deploy is gated on an Atlassian dev site and
`forge login` (browser), which is the next manual step.

| Piece | State |
|---|---|
| Evidence-assembly core (`src/impact.js`) | ✅ built, runnable, self-asserting |
| Seeded DEMO fixture (15 issues / links / 3 Confluence pages / 7 commits / scenarios / what-if) | ✅ `fixture/demo.json` |
| Resolver orchestration (`src/resolver.js`) | ✅ built, unit-tested |
| Rust→WASM core (`wasm-core/`) | ✅ builds + runs in Node (test.js green) |
| Seeding (`src/seed.js`) — plan + key remap + `seedDemo` | ✅ built, unit-tested |
| Forge adapter — Jira issue fetch + create/seed calls | ✅ maps issuelinks; POSTs for seeding |
| Forge entry + manifest | ✅ `src/index.js` + `manifest.yml` (app id placeholder) |
| physisContext adapter (WASM) | ✅ wired — `analyze()` over file contents |
| Confluence / Bitbucket / file-content fetch | ✅ implemented, parsers unit-tested (not run live yet) |
| UI Kit panel (`render: native`, `src/frontend/index.jsx`) | ✅ written; bundles via esbuild (`verify:panel`) |
| Deploy to a dev Jira site | ⬜ needs Atlassian account + `forge login` |
| Rovo / MCP bonus surface | ⬜ after the panel works |

Tests: `npm test` → 20 passing (`node --test test/*.test.js`).

---

## Run it (no Atlassian account needed)

```bash
npm test                                       # 47 tests: fixtures, gates, scenarios, what-if, resolver parity, Rovo tools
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
| Judge installs on their own dev Jira | ⬜ Forge deploy (login-gated) |
| Seeded fixture loads without intervention | ✅ `seedDemo` + 15-issue fixture (execution needs deploy) |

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

**Remaining deploy unknown (Forge sandbox):** whether the function bundle may
ship and instantiate the `.wasm` under `nodejs22.x`. If it cannot, fall back to
a ~200-line JS port of just the scan slice; the heavy logic stays Rust in the
Neo4j entry.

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
`analyze()`; `getConfluenceMentions` runs a CQL text search per issue key. The
endpoint shapes follow the public Bitbucket/Confluence REST docs but have **not
been exercised against a live site** — parsing is defensive, so shape drift
degrades to an evidence gap rather than a crash. URL builders + parsers are
unit-tested (`test/atlassian.test.js`, `test/adapter.test.js`).

The resolver now loads the wasm: `physisContext` runs `analyze()` over the fetched
file contents and the code-path shows real per-file coherence + k-NN neighbours
(no more fixture callers/tests). What remains: supplying real contents
(Bitbucket fetch in `getFileContent`), and confirming Forge ships + instantiates
the `.wasm` at deploy.

---

## Next steps (in order)

1. `npm i -g @forge/cli` then `forge login` (browser) — manual.
2. `forge register physis-impact --personal -y` in this directory (fills
   `manifest.yml` app.id). Deps are already pinned + installed.
3. Set `BITBUCKET_WORKSPACE` / `BITBUCKET_REPO` (`/ref`) for the target repo.
4. `forge deploy` — bundles `src/frontend/index.jsx` (UI Kit) + `src/index.js`
   (resolver) and ships the wasm; this is where Forge's `.wasm` handling is
   confirmed.
5. Install on a dev Jira site; confirm the panel renders real `issuelinks`,
   real Bitbucket code path, and that Forge instantiates the wasm.
6. Add the Rovo action (bonus $1,500) wrapping the same `getImpactData`.

---

## Honest limits

- The fixture is seeded data, not a live Jira/Confluence/Bitbucket fetch; the
  Forge resolver will replace `loadFixture()` with real API calls.
- The code-path now comes from the real Rust→WASM `analyze()`; the fixture's
  `analysis` block is a captured snapshot of it. Live file contents (Bitbucket
  fetch in `getFileContent`) are still a placeholder, so in a deployed app
  files with no fetched content show as "not indexed".
- Static scanner, not a runtime taint analysis: this is change-impact context,
  not a security blast-radius guarantee.
