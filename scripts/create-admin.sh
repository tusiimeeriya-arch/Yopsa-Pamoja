#!/bin/sh
# Create a staff login, once, out of band (the bootstrap path).
#
#   ADMIN_EMAIL=you@yopsa.co.ug ADMIN_NAME="Your Name" sh scripts/create-admin.sh
#   ADMIN_EMAIL=staff@yopsa.co.ug ADMIN_NAME="Staff Name" \
#     ADMIN_ROLE=secretary ADMIN_SCOPE_TYPE=Org sh scripts/create-admin.sh
#
# ADMIN_ROLE defaults to it_admin and must be one of: it_admin, secretary,
# treasurer, field_officer, verifier, management. ADMIN_SCOPE_TYPE defaults to
# Org (ADMIN_SCOPE_ID "org"); Branch and Group scopes need ADMIN_SCOPE_ID set to
# the branch or group id. Anything else is refused.
#
# A strong one-time password is generated and printed ONCE if ADMIN_PASSWORD is
# not supplied. The account is flagged to change it at first sign-in, and the
# API refuses every other call until the change is made.
#
# The owner role is used only by this one-shot container; the API never sees it.
set -eu
PROJECT_NAME="${COMPOSE_PROJECT_NAME:-pamoja}"
APP_DIR="${APP_DIR:-/opt/pamoja/app}"
ENV_FILE="${ENV_FILE:-/opt/pamoja/.env.production}"
: "${ADMIN_EMAIL:?set ADMIN_EMAIL}"
: "${ADMIN_NAME:?set ADMIN_NAME}"
ADMIN_ROLE="${ADMIN_ROLE:-it_admin}"
ADMIN_SCOPE_TYPE="${ADMIN_SCOPE_TYPE:-Org}"
if [ "$ADMIN_SCOPE_TYPE" = "Org" ]; then
  ADMIN_SCOPE_ID="${ADMIN_SCOPE_ID:-org}"
else
  : "${ADMIN_SCOPE_ID:?set ADMIN_SCOPE_ID for a ${ADMIN_SCOPE_TYPE} scope}"
fi

if [ -z "${ADMIN_PASSWORD:-}" ]; then
  # 24 random bytes -> 32 base64url characters; add a symbol and a digit so the
  # password policy (12+, upper, lower, digit, symbol) always passes.
  ADMIN_PASSWORD="$(openssl rand -base64 24 | tr -d '\n=' | tr '+/' '-_')Aa1!"
  GENERATED=1
fi

docker compose --project-name "$PROJECT_NAME" --env-file "$ENV_FILE" \
  -f "$APP_DIR/deploy/docker-compose.prod.yml" \
  run --rm --no-deps -T \
  -e ADMIN_EMAIL="$ADMIN_EMAIL" -e ADMIN_NAME="$ADMIN_NAME" -e ADMIN_PASSWORD="$ADMIN_PASSWORD" \
  -e ADMIN_ROLE="$ADMIN_ROLE" -e ADMIN_SCOPE_TYPE="$ADMIN_SCOPE_TYPE" -e ADMIN_SCOPE_ID="$ADMIN_SCOPE_ID" \
  migrate node src/createAdmin.js

if [ "${GENERATED:-0}" = "1" ]; then
  cat <<EOF

One-time password for ${ADMIN_EMAIL} (shown once, not stored by this script):

  ${ADMIN_PASSWORD}

Sign in now and set a new password. Do not paste it into chat, tickets or logs.
EOF
fi
