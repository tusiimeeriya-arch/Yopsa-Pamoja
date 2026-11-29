#!/bin/bash
# Guard for scripts/monitor.sh: the backup freshness check must map the
# BACKUP_S3_* values onto the AWS_* names the CLI reads. Without that mapping
# aws answers "Unable to locate credentials", the monitor used to hide the
# error and report a false "no backup object found".
#
#   bash scripts/check-monitor-credentials.sh
#
# Runs monitor.sh against a stub `docker` that executes the container command
# locally, and a stub `aws` that fails exactly as the real CLI does when no
# credentials reach it. No network, no bucket, no real credentials.
set -uo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/bin"
cat >"$work/env" <<'EOF'
POSTGRES_DB=pamoja
POSTGRES_USER=pamoja_owner
BACKUP_S3_BUCKET=pamoja-backups-test
EOF

cat >"$work/bin/aws" <<'EOF'
#!/bin/bash
# The real CLI's behaviour when no credentials are in its environment.
if [ -z "${AWS_ACCESS_KEY_ID:-}" ] || [ -z "${AWS_SECRET_ACCESS_KEY:-}" ] \
  || [ -z "${AWS_DEFAULT_REGION:-}" ]; then
  echo 'Unable to locate credentials. You can configure credentials by running "aws configure".' >&2
  exit 255
fi
if [ "$AWS_ACCESS_KEY_ID" != "${BACKUP_S3_ACCESS_KEY:-}" ] \
  || [ "$AWS_SECRET_ACCESS_KEY" != "${BACKUP_S3_SECRET_KEY:-}" ]; then
  echo 'An error occurred (InvalidAccessKeyId) when calling the ListObjectsV2 operation' >&2
  exit 255
fi
date -u -d '2 hours ago' +%Y-%m-%dT%H:%M:%S.000Z
EOF

cat >"$work/bin/docker" <<'EOF'
#!/bin/bash
# Stub for `docker compose …`: dispatch on the compose subcommand.
shift # "compose"
while [ $# -gt 0 ]; do
  case "$1" in
    --project-name | --env-file | --project-directory | -f | --file) shift 2 ;;
    *) break ;;
  esac
done
verb="$1"
shift
case "$verb" in
  exec)
    # No failed jobs, healthy audit chain.
    case " $* " in
      *" psql "*) echo 0 ;;
      *"audit-chain"*) echo '{"ok":true}' ;;
      *) echo "" ;;
    esac
    ;;
  run)
    # compose run --rm -T backup bash -c '<command>'
    [ "$1" = "--rm" ] && shift
    [ "$1" = "-T" ] && shift
    shift # service name
    shift # bash
    [ "$1" = "-c" ] && shift
    # compose's own progress lines, which monitor.sh must not mistake for an
    # aws error.
    printf ' Container pamoja-backup-run-test Creating\n Container pamoja-backup-run-test Created\n' >&2
    # The service environment from the env file; deliberately no AWS_* names.
    exec env -u AWS_ACCESS_KEY_ID -u AWS_SECRET_ACCESS_KEY -u AWS_DEFAULT_REGION \
      PATH="$STUB_BIN:$PATH" \
      BACKUP_S3_ENDPOINT=https://ams1.vultrobjects.com \
      BACKUP_S3_REGION=ams1 \
      BACKUP_S3_BUCKET=pamoja-backups-test \
      BACKUP_S3_ACCESS_KEY=test-access-key \
      BACKUP_S3_SECRET_KEY=test-secret-key \
      bash -c "$1"
    ;;
  *) exit 0 ;;
esac
EOF
chmod +x "$work/bin/aws" "$work/bin/docker"

run_monitor() {
  PATH="$work/bin:$PATH" STUB_BIN="$work/bin" \
    BASE_URL=http://127.0.0.1:8080 ENV_FILE="$work/env" APP_DIR="$work" \
    DISK_LIMIT=100 bash "$1" 2>&1
}

fail=0

# 1. With the mapping in place the backup check must pass.
out="$(run_monitor "$repo_root/scripts/monitor.sh")"
status=$?
case "$out" in
  *"ok    backup"*) ;;
  *) echo "FAIL monitor.sh did not report a fresh backup; the S3 credentials are not reaching aws" >&2; fail=1 ;;
esac
case "$out" in
  *"monitor: all checks passed"*) ;;
  *) echo "FAIL monitor.sh did not pass" >&2; fail=1 ;;
esac
if [ "$status" -ne 0 ]; then
  echo "FAIL monitor.sh exited ${status}" >&2
  fail=1
fi

# 2. Without the mapping it must say it could not list backups, with the aws
#    error, and must never report the bucket as empty.
sed -E '/^ *(AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|AWS_DEFAULT_REGION|AWS_EC2_METADATA_DISABLED)=/d' \
  "$repo_root/scripts/monitor.sh" >"$work/monitor-no-mapping.sh"
no_mapping="$(run_monitor "$work/monitor-no-mapping.sh")"
case "$no_mapping" in
  *"cannot list backups: Unable to locate credentials"*) ;;
  *) echo "FAIL monitor.sh did not surface the aws credential error" >&2; fail=1 ;;
esac
case "$no_mapping" in
  *"no backup object found"*) echo "FAIL monitor.sh reported a missing backup instead of a listing error" >&2; fail=1 ;;
esac

if [ "$fail" -ne 0 ]; then
  printf '%s\n' "$out" >&2
  printf '%s\n' "$no_mapping" >&2
  exit 1
fi
echo "check-monitor-credentials: PASS"
