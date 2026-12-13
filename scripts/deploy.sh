#!/usr/bin/env bash
# Register (once) + deploy the Physis Impact Forge app, then print install steps.
# Auth: either run `forge login` first, or put credentials in
#   ~/.config/forge/atlassian.env   (chmod 600):
#     FORGE_EMAIL=you@example.com
#     FORGE_API_TOKEN=...
# Secrets are sourced, never echoed.
set -euo pipefail
cd "$(dirname "$0")/.."

ENV_FILE="${HOME}/.config/forge/atlassian.env"
if [ -z "${FORGE_EMAIL:-}" ] && [ -f "$ENV_FILE" ]; then
  set -a; . "$ENV_FILE"; set +a
fi
if [ -z "${FORGE_EMAIL:-}" ] || [ -z "${FORGE_API_TOKEN:-}" ]; then
  echo "ERROR: no Forge credentials." >&2
  echo "  Either: forge login" >&2
  echo "  Or:     edit ~/.config/forge/atlassian.env (already created; fill the two values, chmod 600)" >&2
  exit 1
fi

case "${FORGE_EMAIL}:${FORGE_API_TOKEN}" in
  *REPLACE_WITH*|*example.com*)
    echo "ERROR: ~/.config/forge/atlassian.env still has placeholder values. Fill FORGE_EMAIL + FORGE_API_TOKEN." >&2
    exit 1
    ;;
esac

echo "== whoami =="
forge whoami

if grep -q 'REPLACE_WITH_FORGE_APP_ID' manifest.yml; then
  echo "== register (assigns app id) =="
  forge register physis-impact --personal -y
else
  echo "== already registered =="
fi

echo "== deploy (development) =="
forge deploy -e development

cat <<'EOF'

== next ==
Install on your dev site:
  forge install --product Jira --site <your-site>.atlassian.net -e development
Then open any issue -> "Physis Impact" panel. Or seed the DEMO project:
  (call the seedDemo resolver from the panel/dev console)
EOF
