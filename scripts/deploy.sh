#!/usr/bin/env bash
# Deploy the Physis Impact Forge app (development) and print install/upgrade steps.
# The committed manifest.yml carries the PLACEHOLDER app id by design (judges
# register their own app). This script injects FORGE_APP_ID for the deploy and
# restores the placeholder afterwards — the real ARI is never committed.
#   FORGE_APP_ID=35d1adc9-dcae-49f6-b836-3d249c69b612  (the author's dev space)
# If FORGE_APP_ID is unset, falls back to that dev default with a warning.
# Auth: `forge login` beforehand, or credentials in ~/.config/forge/atlassian.env
# (chmod 600): FORGE_EMAIL / FORGE_API_TOKEN. Secrets are sourced, never echoed.
# Runs on omo (Forge 16.1.0) — see plan F4. To show demo scenarios live, set the
# PHYSIS_DEMO_SCENARIOS=1 function variable on the environment before deploy
# (`forge variables set`); default off keeps live packets scenario-free.
set -euo pipefail
cd "$(dirname "$0")/.."
export FORGE_NON_INTERACTIVE=on

echo "== deploying HEAD =="
git log --oneline -1 2>/dev/null || echo "(not a git checkout)"
git status --porcelain -- manifest.yml src 2>/dev/null | head -5 || true

ENV_FILE="${HOME}/.config/forge/atlassian.env"
if [ -z "${FORGE_EMAIL:-}" ] && [ -f "$ENV_FILE" ]; then
  set -a; . "$ENV_FILE"; set +a
fi
if [ -z "${FORGE_EMAIL:-}" ] || [ -z "${FORGE_API_TOKEN:-}" ]; then
  if ! forge whoami >/dev/null 2>&1; then
    echo "ERROR: no Forge credentials and not logged in." >&2
    echo "  Run: forge login   (or fill ~/.config/forge/atlassian.env, chmod 600)" >&2
    exit 1
  fi
fi
case "${FORGE_EMAIL:-}:${FORGE_API_TOKEN:-}" in
  *REPLACE_WITH*|*example.com*)
    echo "ERROR: ~/.config/forge/atlassian.env still has placeholder values." >&2
    exit 1 ;;
esac

echo "== whoami =="
forge whoami

# Inject the real app id for this deploy only; placeholder restored on exit.
APP_ID="${FORGE_APP_ID:-35d1adc9-dcae-49f6-b836-3d249c69b612}"
if [ -z "${FORGE_APP_ID:-}" ]; then
  echo "WARNING: FORGE_APP_ID unset — using the author's dev-space default." >&2
  echo "  Judges: export your own FORGE_APP_ID (from forge register), or:" >&2
  echo "    forge register \"Physis Impact\" --personal -s <developer-space-id> -y" >&2
fi
restore_manifest() { git checkout -- manifest.yml 2>/dev/null || true; }
trap restore_manifest EXIT
if grep -q 'REPLACE_WITH_FORGE_APP_ID' manifest.yml; then
  python3 - "$APP_ID" <<'PY'
import sys
ari = f"ari:cloud:ecosystem::app/{sys.argv[1]}"
s = open("manifest.yml").read()
assert "REPLACE_WITH_FORGE_APP_ID" in s
open("manifest.yml", "w").write(s.replace("ari:cloud:ecosystem::app/REPLACE_WITH_FORGE_APP_ID", ari))
print(f"injected app id {ari[:45]}…")
PY
fi

echo "== lint =="
forge lint

echo "== deploy (development) =="
# --approve MAJOR_VERSION_RULE: required since v3.x (RoA trust-signal upgrade).
forge deploy -e development --approve MAJOR_VERSION_RULE

cat <<'EOF'

== next ==
Jira + Confluence installs (first install, or --upgrade after a major bump):
  forge install -e development -p Jira       -s one-atlas-fodo.atlassian.net --confirm-scopes --non-interactive
  forge install -e development -p Confluence -s one-atlas-fodo.atlassian.net --confirm-scopes --non-interactive
  # upgrades instead:
  forge install --upgrade -e development -p Jira       -s one-atlas-fodo.atlassian.net --non-interactive
  forge install --upgrade -e development -p Confluence -s one-atlas-fodo.atlassian.net --non-interactive

Then open any DEMO issue in Jira -> "Physis Impact" panel (reads as-user).
Seed a fresh site from the panel's "Seed demo" button (idempotent: re-clicks
reuse issues by summary). Set PHYSIS_DEMO_SCENARIOS=1 on the function to
show contradiction/withdrawal/what-if live on seeded DEMO issues (F2).
EOF
