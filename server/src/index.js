import express from 'express';
import { ready, als, pool } from './db.js';
import { AppError } from './errors.js';
import { attachCaller } from './authz.js';
import { isProduction } from './env.js';
import { router as authRouter } from './routes/auth.js';
import { router as meRouter } from './routes/me.js';
import { router as groupsRouter } from './routes/groups.js';
import { router as meetingsRouter } from './routes/meetings.js';
import { router as paymentsRouter } from './routes/payments.js';
import { router as loansRouter } from './routes/loans.js';
import { router as dashboardRouter } from './routes/dashboard.js';
import { router as supportRouter } from './routes/support.js';
import { router as adminRouter } from './routes/admin.js';
import { assertSchedulerConfig, startScheduler } from './scheduler.js';
import { assertProductionConfig } from './prodGuards.js';

// Fail closed before the server exists: a production process with a development
// secret, OTP_ON_SCREEN, an owner credential or a weak DB password must not run.
try {
  assertProductionConfig();
} catch (err) {
  console.error(JSON.stringify({ level: 'error', message: 'refusing to start', reason: err.message, problems: err.problems }));
  process.exit(1);
}

const app = express();
const PORT = Number(process.env.PORT || 8080);
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // HSTS only over TLS: sending it on a plain-HTTP sandbox would pin the
  // browser to https for localhost and break the preview.
  if (req.headers['x-forwarded-proto'] === 'https' || req.protocol === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'self' https://*.base44.com https://*.base44.app");
  next();
});

app.use(express.json({ limit: '10mb' }));

const buckets = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now > b.reset) { buckets.set(key, { count: 1, reset: now + windowMs }); return true; }
  b.count += 1;
  return b.count <= max;
}

app.get('/api/health', async (req, res) => {
  const db = await ready().catch(() => false);
  res.status(db ? 200 : 503).json({ status: db ? 'ok' : 'degraded', database: db, time: new Date().toISOString() });
});

// Readiness: the database answers and the P1 tables exist. Kept separate from
// /api/health so a load balancer can distinguish "process up" from "usable".
app.get('/api/ready', async (req, res) => {
  try {
    const r = await pool.query("select to_regclass('public.users') is not null as schema, now() as at");
    const ok = r.rows[0].schema === true;
    res.status(ok ? 200 : 503).json({ status: ok ? 'ready' : 'not-ready', database: true, schema: ok, time: r.rows[0].at });
  } catch {
    res.status(503).json({ status: 'not-ready', database: false, schema: false });
  }
});

app.get('/api/public/config', (req, res) => {
  res.json({ name: 'Yopsa Pamoja', org: 'Yopsa Microfinance', tagline: 'Stronger groups. Informed decisions.', currency: 'UGX', timezone: 'Africa/Kampala' });
});

app.post('/api/auth/login', (req, res, next) => {
  const key = `login:${req.ip}:${String(req.body?.email || '').toLowerCase()}`;
  if (!rateLimit(key, 10, 15 * 60 * 1000)) return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' } });
  next();
});

app.post('/api/auth/password-reset', (req, res, next) => {
  if (!rateLimit(`pwd-reset:${req.ip}`, 5, 15 * 60 * 1000)) return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Try again later.' } });
  next();
});

app.use(attachCaller);

// Every authenticated request carries the caller's identity into PostgreSQL, so
// the row-level security policies filter every statement it issues.
app.use((req, res, next) => {
  if (!req.caller) return next();
  als.run({ userId: req.caller.user.id, res }, () => next());
});

// A staff account created by an administrator starts with a temporary password
// (must_change_password = true). Until it is changed, the only authenticated
// calls allowed are the password change itself, sign-out and the identity
// lookup the client uses to show the change-password screen.
const PASSWORD_CHANGE_ALLOWED = new Set(['POST /api/auth/password', 'POST /api/auth/logout', 'GET /api/auth/me']);
app.use((req, res, next) => {
  if (!req.caller?.user?.mustChangePassword) return next();
  if (PASSWORD_CHANGE_ALLOWED.has(`${req.method} ${req.path}`)) return next();
  return res.status(403).json({ error: { code: 'PASSWORD_CHANGE_REQUIRED', message: 'Set a new password before continuing.' } });
});

app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers['x-pamoja-client'] !== 'web') {
    return res.status(403).json({ error: { code: 'CSRF_BLOCKED', message: 'Request rejected.' } });
  }
  next();
});

// Rate limiting on the routes that move money, change roles or export data.
const SENSITIVE_PREFIXES = ['/api/payments', '/api/loans', '/api/admin', '/api/meetings', '/api/groups', '/api/disputes', '/api/comments', '/api/tasks', '/api/learning'];
app.use(SENSITIVE_PREFIXES, (req, res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const who = req.caller?.user?.id || req.ip;
  if (!rateLimit(`sensitive:${who}:${req.method}`, Number(process.env.SENSITIVE_RATE_LIMIT || 60), 60 * 1000)) {
    return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many changes in a short time. Wait a moment and try again.' } });
  }
  next();
});

app.use('/api/auth', authRouter);
app.use('/api', (req, res, next) => {
  if (!req.caller) return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } });
  next();
});

app.use('/api/me', meRouter);
app.use('/api', groupsRouter);
app.use('/api', meetingsRouter);
app.use('/api', paymentsRouter);
app.use('/api', loansRouter);
app.use('/api', dashboardRouter);
app.use('/api', supportRouter);
app.use('/api', adminRouter);

app.use('/api', (req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found.' } }));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  let status = err.status || 500;
  let message = err.message;
  if (!err.status && err.code === '23505') { status = 409; message = 'That record already exists.'; }
  else if (!err.status && err.code === '23503') { status = 400; message = 'A linked record is missing or still in use.'; }
  else if (!err.status && (err.code === '22P02' || err.code === '22007')) { status = 400; message = 'One of the values is not in the expected format.'; }
  else if (!err.status && err.code === '23514') { status = 409; message = err.message; }
  else if (!err.status && err.code === '42501') { status = 403; message = 'That change is not permitted.'; }
  if (status >= 500) console.error(JSON.stringify({ level: 'error', message: err.message, stack: isProduction() ? undefined : err.stack, path: req.path }));
  // A missing messaging provider is an expected, actionable state: the caller
  // must see the clear message, not a generic 500. Other 5xx stay opaque.
  const actionable = err.code === 'OTP_DELIVERY_UNAVAILABLE';
  res.status(status).json({ error: { code: err.code || 'INTERNAL', message: status >= 500 && !actionable ? 'Something went wrong. Try again.' : message, ...(err.details ? { details: err.details } : {}) } });
});

// Refuse to boot a production process whose job intervals are below the floor.
try {
  assertSchedulerConfig();
} catch (err) {
  console.error(JSON.stringify({ level: 'error', message: 'refusing to start', reason: err.message }));
  process.exit(1);
}

// The production API must never hold the owner role's credentials: owner access
// belongs to command-line tooling (seed, create-admin, purge, self-tests). A
// process that starts with them fails closed instead of running with them.
if (isProduction() && process.env.ADMIN_DATABASE_URL) {
  console.error(JSON.stringify({
    level: 'error',
    message: 'refusing to start',
    reason: 'ADMIN_DATABASE_URL must not be set for the production API; owner access is CLI-only',
  }));
  process.exit(1);
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(JSON.stringify({
    level: 'info',
    message: `pamoja api listening on ${PORT}`,
    ownerCredentials: process.env.ADMIN_DATABASE_URL ? 'present' : 'absent',
    demoTooling: isProduction() ? 'absent' : 'mounted',
  }));
});

if (process.env.RUN_SCHEDULER !== '0') startScheduler();
