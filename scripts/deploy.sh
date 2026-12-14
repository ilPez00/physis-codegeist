#!/usr/bin/env bash
# Deploy the Physis Impact Forge app (development) and print install/upgrade steps.
# App already exists: Developer Space "Physis Impact", app id
# ari:cloud:ecosystem::app/35d1adc9-dcae-49f6-b836-3d249c69b612 (see manifest.yml;
# inject the real id if the placeholder is still present).
# Auth: `forge login` beforehand, or credentials in ~/.config/forge/atlassian.env
# (chmod 600): FORGE_EMAIL / FORGE_API_TOKEN. Secrets are sourced, never echoed.
# Runs on omo (Forge 16.1.0) — see plan F4. To show demo scenarios live, set the
# PHYSIS_DEMO_SCENARIOS=1 function variable on the environment before deploy
# (`forge variables set`); default off keeps live packets scenario-free.
set -euo pipefail
cd "$(dirname "$0")/.."
export FORGE_NON_INTERACTIVE=on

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

if grep -q 'REPLACE_WITH_FORGE_APP_ID' manifest.yml; then
  echo "ERROR: manifest.yml app.id is still the placeholder." >&2
  echo "  Inject the real ARI (35d1adc9-dcae-49f6-b836-3d249c69b612) or re-register:" >&2
  echo "    forge register \"Physis Impact\" --personal -s <developer-space-id> -y" >&2
  exit 1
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
Seed a fresh site via the authenticated webtrigger (seedDemo action) or the
panel's seedDemo resolver. Set PHYSIS_DEMO_SCENARIOS=1 on the function to
show contradiction/withdrawal/what-if live on seeded DEMO issues (F2).
EOF
