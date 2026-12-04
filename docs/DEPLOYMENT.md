# Deployment runbook — staging on Vultr

Status of this document: **staging executed, production documented only.**
Everything marked `NOT VERIFIED HERE` needs the real server and has to be
confirmed by the operator, with the output pasted back into the deployment
record. Nothing in this file contains a password, key or token.

| Phase | State |
|---|---|
| Staging on Vultr Cloud Compute (Ubuntu 24.04 LTS x64, Frankfurt) | Steps S1–S11, executed with the operator |
| Production | Steps P1–P8, written but **not executed** until staging passes |

Related documents: [OWNER_ACCESS.md](OWNER_ACCESS.md) (who may hold the database
owner credential), [VERIFICATION_REPORT.md](VERIFICATION_REPORT.md) (raw proof
for every claim below), [PROGRESS.md](PROGRESS.md) (what changed in this pass).

---

## 1. What is deployed

```
                    internet
                       │  80/443 (+ 443/udp)
                 ┌─────▼──────┐
                 │   caddy    │  TLS, HTTP→HTTPS, security headers,
                 │  (edge)    │  /api → api, everything else → web
                 └──┬──────┬──┘
          edge  ┌───▼──┐ ┌─▼────┐
                │ web  │ │ api  │  React SPA (nginx)  ·  Node/Express
                └──────┘ └──┬───┘
                            │ internal (no published port)
                       ┌────▼─────┐        ┌──────────┐
                       │ postgres │◀───────│ migrate  │ one-shot, owner role
                       └────┬─────┘        └──────────┘
                            │ internal
                       ┌────▼─────┐
                       │  backup  │ ── egress ─▶ Vultr Object Storage (S3)
                       └──────────┘
```

| Service | Image (pinned) | Runs as | Published | Purpose |
|---|---|---|---|---|
| `caddy` | `caddy:2.9.1-alpine` | uid 1000 | 80, 443, 443/udp | TLS + reverse proxy; the only public service |
| `web` | `nginxinc/nginx-unprivileged:1.27.4-alpine` | nginx unprivileged | – | static SPA build |
| `api` | built from `deploy/api.Dockerfile` (`node:22.17.0-alpine`) | `node` (uid 1000) | – | Express API on `:8080` |
| `postgres` | `postgres:16.9-alpine` | postgres | **none** | database, internal network only |
| `migrate` | same image as `api` | `node` | – | one-shot: apply migrations, set the app role password |
| `backup` | built from `deploy/backup.Dockerfile` | `postgres` | – | one-shot: encrypted dump → object storage |

Networks: `edge` (caddy, api, web), `internal` (postgres, api, migrate, backup —
`internal: true`, no route out), `egress` (backup only). Volumes:
`pamoja-pgdata`, `caddy-data`, `caddy-config`, `backup-logs`.

Every service runs with `no-new-privileges`, a read-only root filesystem, a
tmpfs for what it must write, memory and CPU limits, and rotated JSON logs.
Health checks: `pg_isready`, `/api/health` inside the API, nginx `GET /`,
`nc -z 127.0.0.1 80` for Caddy.

### Two roles, one database

* `pamoja_owner` — owns the schema. Used **only** by the one-shot `migrate`
  service and the CLI scripts (`seed`, `create-admin`, `purge-demo`,
  `system-checks`). Never present in the API container.
* `pamoja_app` — the least-privilege role the API connects as. Row-level
  security applies to it; it has no `DELETE` on the protected identity tables
  and no `UPDATE` on `audit_logs`.

`src/migrate.js` sets `pamoja_app`'s password from `APP_DB_PASSWORD` on every
run, so the real application password never appears in a migration file or in
the API's environment as owner access. The API refuses to start if
`ADMIN_DATABASE_URL`, `PGPASSWORD`, `POSTGRES_PASSWORD` or another owner
credential is in its environment (see `server/src/prodGuards.js`).

### Two application stacks in this repository

Two independent stacks share the `pamoja` database name but not a schema or a
migration ledger:

| Stack | Code | Schema | Migration files | Ledger | Migrate runner |
|---|---|---|---|---|---|
| Deployed Node API + web | `server/`, `web/` | `public` | `server/migrations/NNNN_name.sql` | `pamoja_migrations.schema_migrations` | `node src/migrate.js` |
| Go service (P1/P2 rewrite) | `backend/` | `pamoja` | `backend/db/migrations/NNNNNN_name.up.sql` | `public.schema_migrations` | `psql` loop over `*.up.sql` |

The two runners read disjoint directories and write different ledgers, so
`0003_force_password_change.sql` (Node) and `000003_p2_registration` (Go) cannot
collide or be applied out of order. `000003` and `000004` apply only to the Go
stack, which is not the stack this runbook deploys.

### Applying `000003` (P2 registration) — Go service only

Do not run this on the Node staging stack. When the Go service is deployed:

1. **Back up first.** Take a `pg_dump` of the database and confirm the file is
   non-empty and readable before touching the schema:
   `docker compose --project-name pamoja --env-file /opt/pamoja/.env.production \
     -f deploy/docker-compose.prod.yml exec -T postgres \
     pg_dump -U pamoja_owner -Fc pamoja > /tmp/pamoja-pre-000003.dump`
   Record the size and SHA-256. Do not continue if the dump is empty.
2. **Run the one-shot migrate service and confirm it exits 0.**
   `docker compose ... run --rm --no-deps -T migrate; echo "exit=$?"` must print
   `exit=0`, and the log must show `applying …/000003_p2_registration.up.sql`
   (and `000004_p2_registration_hardening.up.sql`). The service applies every
   `*.up.sql` in sorted order; it never applies a `.down.sql`.
   That `applying …` line is printed by the Go/dev migrate runner in
   `deploy/docker-compose.dev.yml` (a `psql` loop over `backend/db/migrations`).
   The production `migrate` service runs `node src/migrate.js` over
   `server/migrations` and will not print it.
3. **Rebuild both images on the same commit.** The API and the web client ship
   the registration endpoints together:
   `docker compose ... build --pull api web && docker compose ... up -d api web`.
4. Confirm `SELECT max(version) FROM public.schema_migrations` is `4` and
   `/readyz` reports `schema: ok`.

The `000003` down migration drops every registration row. It is for throwaway
databases only and must never be run on staging or production with real member
data. `scripts/deploy.sh` and both compose `migrate` services apply `*.up.sql`
files only.

---

## 2. Prerequisites

### 2.1 Server

| Item | Staging value |
|---|---|
| Provider / plan | Vultr Cloud Compute, `vc2-2c-4gb` (2 vCPU / 4 GB / 80 GB SSD) |
| Image | Ubuntu 24.04 LTS x64 |
| Region | `fra` (Frankfurt). The backup bucket is a separate Object Storage resource and may be in a different region — see §2.3 |
| Label / hostname | `pamoja-staging` |
| Instance IP | read it from the Vultr console; it is the value the DNS record points at |
| Vultr automatic backups | enabled |

`deploy/terraform/` contains an illustrative provider configuration for this
instance. It has **never been applied** and is documentation only; the server
is created in the Vultr console. Do not run it against production.

### 2.2 DNS

Staging uses a free `duckdns.org` subdomain, e.g. `pamoja-staging.duckdns.org`,
pointed at the instance IP. Caddy obtains a Let's Encrypt certificate through
the HTTP-01 challenge, which needs **port 80 reachable from the internet** and
the name resolving correctly before the first start.

```sh
# from your workstation — expect the instance IP, then a 200 or 404 from Caddy
dig +short pamoja-staging.duckdns.org
```

`duckdns.org` is a staging convenience only. Production must use a
Yopsa-owned domain (P2).

### 2.3 Object Storage

One **private** Vultr Object Storage bucket, plus an access key / secret pair
scoped to it. Bucket name suggestion: `pamoja-backups-staging`. Nothing is
public; the `backup` container reaches it over `egress`.

`BACKUP_S3_ENDPOINT` and `BACKUP_S3_REGION` must match **where the bucket was
created**, not where the server runs. They are independent choices:

| Bucket location | `BACKUP_S3_ENDPOINT` | `BACKUP_S3_REGION` |
|---|---|---|
| Frankfurt | `https://fra.vultrobjects.com` | `fra` |
| Amsterdam | `https://ams1.vultrobjects.com` | `ams1` |

The staging bucket is in **Amsterdam (`ams1`)**, while the staging server is in
`fra`. `deploy/docker-compose.prod.yml` defaults `BACKUP_S3_REGION` to `fra`, so
set it explicitly in `/opt/pamoja/.env.production` whenever the bucket is
elsewhere. A region that does not match the endpoint can make the AWS CLI fail
with a signature/region error, and the monitor then reports a backup problem.

Because the bucket and the server sit in two different, non-Ugandan regions,
that is a data-residency question for the data-protection/legal review: record
it in `docs/ASSUMPTIONS.md` (A-042) before go-live.

### 2.4 Backup key pair (age)

Generate the key pair **on your own machine**, never on the server:

```sh
age-keygen -o pamoja-backup-key.txt     # keep this offline; never upload it
grep '^# public key:' pamoja-backup-key.txt   # age1... goes into the env file
```

The server only ever holds the **public** key (`BACKUP_AGE_RECIPIENT`). Without
the private key an object in the bucket is unreadable, which is the point.

### 2.5 Workstation tools

`ssh`, `git`, `openssl`, `age` (for the restore drill), and optionally `aws` for
inspecting the bucket. Docker is **not** required on your workstation.

---

## 3. Secrets: where they live

| Rule | Detail |
|---|---|
| Location | `/opt/pamoja/.env.production` on the server, mode `0600`, owned by `pamoja-deploy` |
| Source of truth | this file only — never a chat message, ticket, commit or shell history |
| In the repository | nothing. `.gitignore` excludes `.env*`; only `deploy/.env.production.example` (empty values) is committed |
| In logs | the scripts print key names and counts, never values. `gitleaks` runs in CI on every push |
| Rotation | edit the file, then `scripts/deploy.sh` (or a compose `up -d` with the same `--env-file`) picks it up |

Generate each secret **on the server**, directly into the file, so it never
crosses a terminal you might copy from:

```sh
# 64 hex characters: URL-safe, so it can go inside DATABASE_URL unchanged
openssl rand -hex 32
# for AUTH_TOKEN_SECRET / PAMOJA_MASTER_KEY (base64 is fine, they are not URLs)
openssl rand -base64 48
```

> **Passwords inside URLs must be URL-safe.** `DATABASE_URL` and
> `ADMIN_DATABASE_URL` embed the password. `openssl rand -base64` can emit `+`,
> `/` and `=`, which break the URL. Use `openssl rand -hex 32` for
> `POSTGRES_PASSWORD` and `APP_DB_PASSWORD`, or percent-encode the value.

When you paste output back into the deployment record, redact: any line
containing `PASSWORD`, `SECRET`, `TOKEN`, `DATABASE_URL`, `ACCESS_KEY`,
`AGE_RECIPIENT`'s private half, and the one-time admin password.

### 3.1 SMS delivery provider

`SMS_PROVIDER` picks the adapter. None of them has a default credential in the
repository: `deploy/.env.production.example` ships every SMS value empty.

| `SMS_PROVIDER` | Settings | Behaviour |
|---|---|---|
| `stub` (default) | none | records the message in `outbound_messages` and delivers nothing; actions that need a one-time code fail closed with a clear message |
| `http` | `SMS_HTTP_URL`, `SMS_HTTP_TOKEN`, `SMS_HTTP_FROM` | POSTs JSON `{to, from, text, channel}` to your own gateway |
| `africastalking` | `SMS_AT_USERNAME`, `SMS_AT_API_KEY`, `SMS_AT_FROM` | POSTs the documented form-encoded body to Africa's Talking `/version1/messaging` |

Africa's Talking host selection follows the official documentation
(`developers.africastalking.com/docs/sms`): the live endpoint is
`https://api.africastalking.com/version1/messaging` and the sandbox endpoint is
`https://api.sandbox.africastalking.com/version1/messaging`. The adapter uses
the sandbox host only when `SMS_AT_USERNAME` is exactly `sandbox`; any other
username (the live application username) uses the live host. `SMS_AT_FROM` is
optional and is sent only when it is set.

A missing `SMS_AT_USERNAME` or `SMS_AT_API_KEY` is a configuration error: the
send is refused before anything is recorded, and the error names the variable to
set. Nothing is defaulted, so a half-configured provider cannot look healthy.

Verify a provider with a number you control (the body is a fixed test marker,
never a one-time code):

```sh
TEST_DELIVERY_TO=+2567… sh scripts/test-delivery.sh
```

Sandbox credentials cannot reach real handsets: use the Africa's Talking
simulator for a sandbox run, and live credentials only on the live host.

---

## 4. Staging, step by step

Every command below is run **by the operator**. Where output is needed, the
expected result is stated; paste that line back.

### S1 — Create the instance and its firewall

In the Vultr console: deploy `pamoja-staging` as in §2.1, attach a firewall
group with exactly these rules, then add your SSH public key to the instance.

| Direction | Protocol | Port | Source |
|---|---|---|---|
| inbound | TCP | 22 | any (staging choice; production restricts this — P2) |
| inbound | TCP | 80 | any — ACME HTTP-01 and the HTTPS redirect |
| inbound | TCP | 443 | any |
| inbound | UDP | 443 | any — HTTP/3 |

Port 5432 is **never** opened. The database has no published port either.

```sh
ssh root@<STAGING_IP> 'lsb_release -ds; uname -m; free -m | head -2'
```

Expected: `Ubuntu 24.04.x LTS`, `x86_64`, and about 3900 MB total memory.

### S2 — Harden the server

```sh
# as root, over SSH; keep this session open until S2's check passes
ssh root@<STAGING_IP>
curl -fsSLO https://raw.githubusercontent.com/<org>/<repo>/deploy-staging/scripts/harden-server.sh
sudo DEPLOY_USER=pamoja-deploy sh harden-server.sh
```

The script installs base packages, creates `pamoja-deploy` with key-only sudo,
turns on unattended security upgrades, hardens sshd, enables `ufw`
(22/80/443), `fail2ban`, Docker from Docker's repository, journald limits,
`chrony`, a 2 GB swap file and `vm.swappiness=10`.

**Do the second-session check it prints before closing anything:**

```sh
ssh pamoja-deploy@<STAGING_IP> 'sudo -n true && echo SECOND_SESSION_OK'
```

Paste back: `SECOND_SESSION_OK`, `sudo ufw status verbose`, and
`docker version --format '{{.Server.Version}}'`.

Recovery if SSH locks you out: the Vultr web console. Revert with
`rm /etc/ssh/sshd_config.d/99-pamoja-hardening.conf && systemctl reload ssh`.

### S3 — Check out the code and create the environment file

```sh
sudo install -d -o pamoja-deploy -g pamoja-deploy -m 755 /opt/pamoja
sudo -u pamoja-deploy git clone https://github.com/<org>/<repo>.git /opt/pamoja/app
sudo -u pamoja-deploy git -C /opt/pamoja/app checkout deploy-staging

sudo -u pamoja-deploy install -m 600 /dev/null /opt/pamoja/.env.production
sudo -u pamoja-deploy cp /opt/pamoja/app/deploy/.env.production.example /opt/pamoja/.env.production
sudo -u pamoja-deploy chmod 600 /opt/pamoja/.env.production
```

Fill it in. Read the header of `deploy/.env.production.example` first: it lists
every variable, whether it is required, and whether it is secret. The values
that must not be left empty are `PAMOJA_DOMAIN`, `POSTGRES_*`,
`ADMIN_DATABASE_URL`, `APP_DB_PASSWORD`, `DATABASE_URL`, `AUTH_TOKEN_SECRET`,
`PAMOJA_MASTER_KEY`, the five `BACKUP_*` values, and `PAMOJA_DEMO_TOOLING=on`
(staging only).

Shape of the two database URLs (hex passwords, so no encoding is needed):

```
POSTGRES_PASSWORD=<hex>
APP_DB_PASSWORD=<hex>

ADMIN_DATABASE_URL=postgres://pamoja_owner:<POSTGRES_PASSWORD>@postgres:5432/pamoja
DATABASE_URL=postgres://pamoja_app:<APP_DB_PASSWORD>@postgres:5432/pamoja
```

Note the host `postgres`: it is the Compose service name, resolved on the
internal network — not `localhost`.

Verify without printing secrets:

```sh
sudo -u pamoja-deploy sh -c 'set -a; . /opt/pamoja/.env.production; set +a
  for k in PAMOJA_DOMAIN POSTGRES_PASSWORD ADMIN_DATABASE_URL APP_DB_PASSWORD \
           DATABASE_URL AUTH_TOKEN_SECRET PAMOJA_MASTER_KEY BACKUP_S3_BUCKET \
           BACKUP_S3_ACCESS_KEY BACKUP_S3_SECRET_KEY BACKUP_AGE_RECIPIENT; do
    eval "v=\${$k}"
    if [ -n "$v" ]; then echo "$k present"; else echo "$k MISSING"; fi
  done'
```

Expected: one `present` line per key, no `MISSING`.

### S4 — First deploy

```sh
sudo -u pamoja-deploy FIRST_DEPLOY=1 /opt/pamoja/app/scripts/deploy.sh
```

`FIRST_DEPLOY=1` skips the pre-deploy backup (there is no database yet) and is
only ever used once. `scripts/deploy.sh` then, in order:

1. `git fetch` + `git checkout deploy-staging` + `git pull --ff-only`
2. tag the release images with the commit SHA
3. build `api`, `web`, `caddy`, `backup`
4. run the one-shot `migrate` service (owner role): apply `0001_core.sql` and
   `0002_invariants.sql`, then set the `pamoja_app` password from
   `APP_DB_PASSWORD`
5. `compose up -d`
6. poll `https://$PAMOJA_DOMAIN/health` and `/ready` for up to 120 s; on failure
   the previous image tags are restarted
7. run `scripts/smoke-test.sh`

Use `DRY_RUN=1` first if you want to see the plan without changing anything.

Expected tail of the output:

```
deploy ok: <sha>
smoke test: PASS
```

Paste back: the `commit <sha> <subject>`, `migrations complete: 2 applied, 2 total`,
`application role password updated`, `deploy ok:`, and the `smoke test:` line.

If the certificate cannot be issued yet, the health poll fails and the deploy
reports `health check failed`. Almost always DNS (§2.2) or port 80 in the
firewall (§S1); fix that and re-run — migrations are idempotent.

### S5 — Load synthetic data (staging only)

The demo seed refuses to run when `NODE_ENV` or `APP_ENV` is `production`, and
the stack runs both. Load the synthetic data as an explicit one-off, as the
owner, inside the same stack:

```sh
cd /opt/pamoja/app
sudo -u pamoja-deploy docker compose --project-name pamoja \
  --env-file /opt/pamoja/.env.production -f deploy/docker-compose.prod.yml \
  run --rm --no-deps -T \
  -e NODE_ENV=development -e APP_ENV=development -e DEMO_PASSWORD='<demo password>' \
  migrate node src/seed.js
```

Expected: `demo seed complete`. It creates 5 demo groups, 13 users and the
associated meetings, payments, receipts, loans and audit rows, all flagged
`is_demo`. Dates are relative to the day it runs, so the data stays coherent.

The override affects **only that one container**, never the API. Production
never runs this step; `scripts/production-preflight.sh` fails if any demo row
exists.

`PAMOJA_DEMO_TOOLING=on` in the staging env file makes the read-only admin demo
guide reachable at Admin → Demo (still administrator-only). With the variable
unset, that path answers 404 at the edge — which is the production posture.

### S6 — Create the first administrator (and other staff)

```sh
cd /opt/pamoja/app
sudo -u pamoja-deploy ADMIN_EMAIL='<you>@yopsa.co.ug' ADMIN_NAME='<Your Name>' \
  sh scripts/create-admin.sh
```

It prints a generated one-time password **once**. Sign in immediately and set a
new password: the account is flagged `must_change_password` and the API refuses
every other call until the change is made. Keep the temporary password out of
chat, tickets and logs.

The script defaults to `it_admin` at Org scope, which is the role that
administers users, roles and policy — not a financial approval role. To
bootstrap a different staff login, set `ADMIN_ROLE` (one of `it_admin`,
`secretary`, `treasurer`, `field_officer`, `verifier`, `management`) and, for a
branch or group scope, `ADMIN_SCOPE_TYPE`/`ADMIN_SCOPE_ID`:

```sh
sudo -u pamoja-deploy ADMIN_EMAIL='secretary@yopsa.co.ug' ADMIN_NAME='Group Secretary' \
  ADMIN_ROLE=secretary ADMIN_SCOPE_TYPE=Group ADMIN_SCOPE_ID='<group uuid>' \
  sh scripts/create-admin.sh
```

Unknown roles are refused. Additional staff accounts can also be created in the
app at Admin → Users (IT Admin only, password confirmation required); those
roles are proposed as pending and a second administrator must approve them.

### S7 — Smoke test and production-parity checks

```sh
BASE_URL=https://pamoja-staging.duckdns.org bash scripts/smoke-test.sh
```

13 checks: TLS certificate ≥14 days, the four security headers plus HSTS, CSRF
refusal, the login rate limit (or account lockout with
`SMOKE_LOCKOUT_EMAIL=<dedicated account>`), port 5432 closed from the internet,
demo tooling absent (the demo guide is either 404 or requires sign-in),
`/health` and `/ready`.

Run the production-only gate **after** the production deploy (P6), not on
staging: it asserts zero demo rows, so it is meant to fail on a seeded staging
database.

### S8 — Install the scheduled jobs

```sh
cd /opt/pamoja/app
sudo cp deploy/systemd/pamoja-backup.* deploy/systemd/pamoja-monitor.* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now pamoja-backup.timer pamoja-monitor.timer
systemctl list-timers 'pamoja-*' --all
```

| Timer | When | What |
|---|---|---|
| `pamoja-backup.timer` | daily 02:15 UTC (+ up to 5 min jitter) | encrypted dump → object storage |
| `pamoja-monitor.timer` | hourly (+ up to 2 min jitter) | disk, certificate, failed jobs, audit chain, backup age |

The monitor unit hard-codes `Environment=BASE_URL=https://pamoja-staging.duckdns.org`.
Change it when the domain changes (production, P7).

Run both once by hand before trusting the timers:

```sh
sudo systemctl start pamoja-backup.service; journalctl -u pamoja-backup -n 20 --no-pager
sudo systemctl start pamoja-monitor.service; journalctl -u pamoja-monitor -n 30 --no-pager
```

Expected: `OK key=s3://…/daily/pamoja-<stamp>.sql.gz.age bytes=… seconds=…` and
`monitor: all checks passed`. The first backup is the first real proof that the
bucket, the keys and the age recipient are right.

### S9 — Restore drill (staging)

Prove a backup can actually be read. On **staging only**, copy the key in for
the drill and shred it immediately afterwards. The production drill never puts
the key on the server; it runs from a separate machine (§P8).

```sh
# on your workstation
scp pamoja-backup-key.txt pamoja-deploy@<STAGING_IP>:/tmp/

# on the server
cd /opt/pamoja/app
sudo -u pamoja-deploy docker compose --project-name pamoja \
  --env-file /opt/pamoja/.env.production -f deploy/docker-compose.prod.yml \
  run --rm --no-deps -T -v /tmp/pamoja-backup-key.txt:/key.txt:ro \
  -e AGE_IDENTITY_FILE=/key.txt backup bash /scripts/restore-drill.sh

# remove the key from the server as soon as the drill prints its verdict
shred -u /tmp/pamoja-backup-key.txt
```

Expected: a table of live vs restored row counts that match, then
`PASS restore drill completed in <n>s`. Repeat monthly. Production does not use
this method: the production drill runs from a separate machine (§P8), so the
age private key never goes on the server at all.

### S10 — Point an external uptime check at it

Nothing on the server can report that the server is down. Add a free external
monitor (or the Vultr one) for `https://pamoja-staging.duckdns.org/health`,
expecting `200` with `"status":"ok"`, alerting to the same channel as
`ALERT_WEBHOOK_URL`. One-minute interval is enough.

### S11 — Record the result

Paste into the deployment record: commit SHA, `docker compose ps` (all
`healthy`), `systemctl list-timers 'pamoja-*'`, the smoke-test summary, the
backup `OK` line, the restore-drill `PASS` line, and the monitor's first run.

---

## 5. Everyday operations

### Deploy a new commit

```sh
sudo -u pamoja-deploy /opt/pamoja/app/scripts/deploy.sh
```

Always deploys the tip of `deploy-staging` (override with `DEPLOY_BRANCH`). It
backs up first, builds by SHA, migrates, starts, health-checks, and rolls back
to the previous SHA if the health check fails. One deploy at a time is enforced
with `flock`.

### Roll back

Automatic on a failed health check. By hand:

```sh
cd /opt/pamoja/app
export API_IMAGE=pamoja-api:<previous-sha> WEB_IMAGE=pamoja-web:<previous-sha> \
       CADDY_IMAGE=pamoja-caddy:<previous-sha> BACKUP_IMAGE=pamoja-backup:<previous-sha>
docker compose --project-name pamoja --env-file /opt/pamoja/.env.production \
  -f deploy/docker-compose.prod.yml up -d
```

**Migrations are forward-only.** Rolling the images back does not undo a
migration. `migrate.js` records each applied file's SHA-256 and refuses an
edited file, so a bad migration is fixed by adding the next one, not by editing
history. Any release with a non-backward-compatible migration needs a forward
fix, not a rollback.

### Logs

```sh
docker compose --project-name pamoja --env-file /opt/pamoja/.env.production \
  -f /opt/pamoja/app/deploy/docker-compose.prod.yml logs -f --tail 100 api caddy
journalctl -u pamoja-monitor -n 50 --no-pager
```

Application logs are JSON with identifiers only — no names, phone numbers,
national ids, addresses, passwords or tokens. Docker rotates them at 10 MB × 3.

### Backup and restore

```sh
# backup now
sudo systemctl start pamoja-backup.service
# what is in the bucket — the CLI reads AWS_*, so map them from the
# BACKUP_S3_* names inside the container (the variables must expand there,
# hence the single quotes)
docker compose --project-name pamoja --env-file /opt/pamoja/.env.production \
  -f /opt/pamoja/app/deploy/docker-compose.prod.yml run --rm -T backup \
  bash -c 'AWS_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY" \
    AWS_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_KEY" \
    AWS_DEFAULT_REGION="$BACKUP_S3_REGION" \
    AWS_EC2_METADATA_DISABLED=true \
    aws --endpoint-url "$BACKUP_S3_ENDPOINT" s3 ls "s3://$BACKUP_S3_BUCKET/daily/" | tail -5'
```

Retention: `daily/` 7, `weekly/` 4, `monthly/` 6 (Sundays also copy to
`weekly/`, the 1st also to `monthly/`). Objects are `pg_dump | gzip | age`;
without the private key they are unreadable. `backup.sh` alerts to
`ALERT_WEBHOOK_URL` and exits non-zero on any failure, and refuses a dump
smaller than 1 KB. Run the restore drill monthly: on the server on staging
(§S9), from a separate machine on production (§P8), so the age private key
never touches the production server.

### Rotate a secret

1. Edit `/opt/pamoja/.env.production` (mode 0600 stays).
2. `AUTH_TOKEN_SECRET` or `PAMOJA_MASTER_KEY`:
   `docker compose --project-name pamoja --env-file /opt/pamoja/.env.production -f /opt/pamoja/app/deploy/docker-compose.prod.yml up -d api`
   — every session is invalidated, users sign in again.
3. `APP_DB_PASSWORD` **and** the password inside `DATABASE_URL` together, then
   `scripts/deploy.sh` (the migrate step re-sets the role password).
4. `POSTGRES_PASSWORD` **and** `ADMIN_DATABASE_URL`: change the role password
   inside the database first, then the file, then redeploy.
5. Object Storage keys: create the new key in Vultr, update the file, run the
   backup once by hand, then delete the old key.

### Incident response

| Symptom | First check | Then |
|---|---|---|
| 502/503 from the edge | `docker compose ps` | `docker compose logs api`; if the API is crash-looping, read the one-line JSON `refusing to start` reason — a production guard fired, fix the environment |
| `refusing to start … ADMIN_DATABASE_URL must not be set` | `docker compose exec api printenv ADMIN_DATABASE_URL` | remove the owner credential from the API service; it belongs to `migrate` only |
| `/ready` 503 but `/health` 200 | schema missing or DB unreachable | `docker compose logs postgres`, confirm the `migrate` service completed |
| certificate not issued | DNS, port 80, rate limit | `docker compose logs caddy`; Let's Encrypt rate-limits repeated failures |
| disk filling | `df -h`, `docker system df` | rotate images (`docker image prune -f`), check `backup-logs` volume |
| monitor says `no backup object found` / `cannot list backups` | run the bucket listing by hand (see "Backup and restore") | `Unable to locate credentials` means the `AWS_*` mapping is missing from `scripts/monitor.sh`; a genuinely empty listing means no daily object exists — start `pamoja-backup.service` and read its log |
| suspected credential leak | which credential | rotate per §"Rotate a secret"; audit chain check: `docker compose exec api node scripts/audit-chain.mjs` |
| database corruption | newest backup | restore into a new database with `restore-drill.sh`, then swap `DATABASE_URL` |

---

## 6. Production (documented, not executed)

Production is the same stack with a different environment file. The differences
are deliberate:

| # | Step | Difference from staging |
|---|---|---|
| P1 | Instance | Production-sized plan, `fra`, Vultr backups enabled, label `pamoja-prod` |
| P2 | Firewall and SSH | **Restrict 22** to named admin addresses or a VPN. Set `SSH_ALLOW_FROM=<cidr>` when running `harden-server.sh` |
| P3 | DNS and TLS | A Yopsa-owned domain with an A record; no `duckdns.org`. Caddy issues the certificate on first start |
| P4 | Environment file | New secrets for production (never copied from staging). Separate Object Storage bucket, e.g. `pamoja-backups-prod`. `PAMOJA_DEMO_TOOLING` **empty** |
| P5 | First deploy | `FIRST_DEPLOY=1 scripts/deploy.sh`, then `scripts/create-admin.sh`. **No seed step** |
| P6 | Preflight | `BASE_URL=https://<domain> sh scripts/production-preflight.sh` — must print `production preflight: PASS`: zero demo rows in every table, the seed refuses, the API holds no owner credential, demo tooling 404, health and ready 200 |
| P7 | Timers | Same units; change `Environment=BASE_URL=…` in `pamoja-monitor.service` to the production domain |
| P8 | Backups | Same schedule; keep the age private key off-site, and run the restore drill monthly from a separate machine (below) |

### P8 — Production restore drill (from a separate machine)

The age private key stays on the operator's workstation. Do not copy it to the
production server and do not give the workstation the production database
credential. The drill restores the newest backup into a **local** throwaway
database instead of comparing against live.

Prerequisites on the workstation: the repo checkout, `aws`, `age`, and a local
PostgreSQL 16 (`psql`, `createdb`, `dropdb`).

```sh
# read-only credentials for the production bucket
export BACKUP_S3_ENDPOINT=<endpoint> BACKUP_S3_BUCKET=pamoja-backups-prod
export BACKUP_S3_ACCESS_KEY=<key> BACKUP_S3_SECRET_KEY=<secret>
# the local scratch database the dump is restored into
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres PGPASSWORD=<local password>
export AGE_IDENTITY_FILE="$HOME/pamoja-backup-key.txt"

LIVE_COMPARE=0 sh scripts/restore-drill.sh
```

`LIVE_COMPARE=0` skips the live row-count comparison (there is no published
production port and the drill needs no production credential); it proves the
object downloads, decrypts with the offline key, and restores every expected
table with data.

Expected: a table of restored row counts, then
`PASS restore drill completed in <n>s (off-server, live comparison skipped, ...)`.
Repeat monthly. The strict live-vs-restored comparison stays in the staging
drill (§S9), which is the only place the key is ever copied to a server, and
only for the length of the drill.

Do not load member data until P6 passes. The go-live checklist also covers the
operational steps the schema cannot enforce — changing the bootstrap admin
password, setting `DEMO_PASSWORD` nowhere in production, and recording who owns
the domain, the bucket, the age key and the Vultr account.

---

## 7. What was verified, and where

Run in this repository's sandbox (Linux, Docker) unless marked otherwise.

| Check | Result |
|---|---|
| `docker compose config` on `deploy/docker-compose.prod.yml` | valid; only `caddy` publishes ports (80, 443, 443/udp) |
| Build `api`, `web`, `caddy`, `backup` images from `deploy/*.Dockerfile` | all four build |
| `caddy validate` / `caddy adapt` on `deploy/Caddyfile` | `Valid configuration`; the demo-guide matcher adapts to a single expression |
| `nginx -t` on `deploy/web-nginx.conf` | `syntax is ok`, `test is successful` |
| `sh -n` on every script in `scripts/` | clean |
| `bash scripts/check-monitor-credentials.sh` (stub `docker`/`aws`, no bucket, no credentials) | `check-monitor-credentials: PASS`; with the `AWS_*` mapping removed it fails with `ALERT cannot list backups: Unable to locate credentials…` instead of a false `no backup object found` |
| Full stack up (postgres → migrate → api → web → caddy), production env | `migrations complete: 2 applied, 2 total`; `application role password updated`; api `Up (healthy)`; log `"ownerCredentials":"absent","demoTooling":"absent"` |
| API connects as `pamoja_app` | `pg_stat_activity`: only `pamoja_app` from the API container |
| `/health`, `/ready` through the edge | `200 ok`, `200 ready` |
| Demo tooling, `PAMOJA_DEMO_TOOLING` empty | `purge-demo 404`, `system-checks 404`, `demo-guide 404` |
| Demo tooling, `PAMOJA_DEMO_TOOLING=on` | `demo-guide 401` anonymous, `200` for a signed-in admin with 13 demo accounts; `purge-demo`/`system-checks` still `404` |
| `scripts/smoke-test.sh` against the edge, both postures | `smoke test: PASS` (TLS check skipped with `SMOKE_ALLOW_HTTP=1`) |
| Synthetic seed on a production-mode database | one-off override → `demo seed complete`; 5 demo groups, 13 users |
| `scripts/create-admin.sh` path (`node src/createAdmin.js`) | `Created user …`, `Granted it_admin (Org)`, sign-in 200 |
| `scripts/production-preflight.sh` mechanics | correctly FAILS a database that holds demo rows; seed refusal, owner-credential absence, health and ready all PASS |
| TLS certificate issued for the real domain | **NOT VERIFIED HERE** — needs DNS and port 80 on the real server |
| `harden-server.sh`, systemd timers, Object Storage upload, restore drill against the real bucket | **NOT VERIFIED HERE** — need the real server and the real bucket; the off-server drill mode was exercised locally against a real age-encrypted dump |
| Production deploy | **NOT VERIFIED HERE** — not executed in this pass |

---

## 8. Command reference

```sh
# deploy the current branch tip (backup → build → migrate → up → health → smoke)
sudo -u pamoja-deploy /opt/pamoja/app/scripts/deploy.sh
DRY_RUN=1 /opt/pamoja/app/scripts/deploy.sh          # print the plan only

# status of everything
docker compose --project-name pamoja --env-file /opt/pamoja/.env.production \
  -f /opt/pamoja/app/deploy/docker-compose.prod.yml ps

# smoke test (staging)
BASE_URL=https://pamoja-staging.duckdns.org bash /opt/pamoja/app/scripts/smoke-test.sh

# production-only gate
BASE_URL=https://<domain> sh /opt/pamoja/app/scripts/production-preflight.sh

# monitoring and backups by hand
BASE_URL=https://pamoja-staging.duckdns.org sh /opt/pamoja/app/scripts/monitor.sh
sudo systemctl start pamoja-backup.service

# audit chain
docker compose --project-name pamoja --env-file /opt/pamoja/.env.production \
  -f /opt/pamoja/app/deploy/docker-compose.prod.yml exec -T api \
  node scripts/audit-chain.mjs

# send one test message through the configured SMS/HTTP provider
TEST_DELIVERY_TO=+2567… sh /opt/pamoja/app/scripts/test-delivery.sh
```
