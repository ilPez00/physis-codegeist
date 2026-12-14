# Build Disclosure — Physis Impact (Atlassian Codegeist 2026)

Entry: **Physis Impact** — a Forge Jira issue panel that shows which issues,
decisions and code paths an issue actually touches, with explicit evidence gaps.

## Code written for this entry

| Path | What it is |
|---|---|
| `src/impact.js` | Evidence-assembly core + self-asserting gates |
| `src/resolver.js` | Forge resolver orchestration |
| `src/atlassian.js` | Confluence / Bitbucket fetch + parsers |
| `src/forge-adapter.js` | Jira issuelinks mapping, seeding calls |
| `src/seed.js` | Seeded fixture plan + key remap |
| `src/viewmodel.js` | Panel view model |
| `src/physis-wasm.js` | Host shim that loads the WASM core |
| `src/frontend/index.jsx` | UI Kit issue panel |
| `src/index.js`, `manifest.yml` | Forge entry point + app manifest |
| `wasm-core/src/lib.rs` | Rust→WASM analysis core |
| `test/*.test.js`, `fixture/demo.json` | Unit tests + seeded fixture |
| `scripts/deploy.sh` | Deploy helper |

## Reused prior work (with license)

| Component | License | Use |
|---|---|---|
| `vendor/physis-core` v0.2.0 | Apache-2.0 | Embeddings, coherence scoring, k-NN graph — compiled into the WASM core |
| `@forge/api`, `@forge/react`, `@forge/resolver`, `@forge/bridge` | MIT / Atlassian | Forge runtime, UI Kit, resolver |
| `react` | MIT | Panel UI |
| `esbuild` | MIT | Local panel bundling (dev only) |
| `wasm-bindgen` | Apache-2.0 / MIT | WASM glue generation (build only) |

`vendor/physis-core` is the unmodified Apache-2.0 physis-core v0.2.0 source and
ships its own `LICENSE`. It replaces the earlier dependence on a locally built
`physis-core` binary, so the entry builds from a fresh clone with no absolute
paths.

## physis-next

No physis-next source or binaries are included, linked, or required. The
analysis path uses the open-source `physis-core` only, and degrades to an
explicit "code context unavailable" gap when it is disabled (`--no-physis`).

## Live verification (W9 + round 2, 2026-12-14)

- Deployed to the Forge development environment and installed on
  `one-atlas-fodo.atlassian.net`; `seedDemo` created the 15-issue DEMO
  project live (idempotent re-seed via enhanced JQL search, round 2).
- Jira issue fetch/create/link and Confluence CQL exercised live. Panel/Rovo
  reads run as the viewing user (`asUser`); as-app Confluence search returned
  empty on the demo site — measured, documented as a labelled gap where absent.
- A temporary authenticated webtrigger was used for live verification during
  development and **removed before submission** (round 2 R6); the submitted
  build exposes only the Jira panel and four Rovo tools.
- Bitbucket: adapters + parsers unit-tested, not exercised live; the
  `read:repository:bitbucket` scope is excluded (workspace scopes cannot mix
  with site scopes in Forge 16 — lint-bisected), so live code-path is an
  explicit gap. The WASM core ships inlined (base64) for Forge bundling.

## Not claimed

- No live Bitbucket run (see above); Jira/Confluence were exercised live.
- Static change-impact context, not a security blast-radius guarantee.

## Development assistance

This entry was developed with assistance from CLI coding agents (Hermes Agent;
free-tier model providers). No sponsor or judge computed any of the results.
