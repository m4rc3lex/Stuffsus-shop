/**
 * v1.11 suite: email verification for customer accounts.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const base = process.env.TEST_BASE || 'http://localhost:5080';
const dataDir = process.env.TEST_DATA_DIR;
const outboxDir = dataDir ? join(dataDir, 'outbox') : null;
const sleep = ms => new Promise(r => setTimeout(r, ms));

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('OK  ' + name); }
  else { fail++; console.log('FAIL  ' + name + ' ' + extra); }
};

async function call(path, options = {}) {
  const headers = {};
  if (options.token) headers.Authorization = 'Bearer ' + options.token;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch { /* html */ }
  return { status: res.status, data };
}

function outboxFiles() {
  if (!outboxDir || !existsSync(outboxDir)) return [];
  return readdirSync(outboxDir)
    .filter(name => name.endsWith('.txt'))
    .sort()
    .map(name => ({ name, text: readFileSync(join(outboxDir, name), 'utf8') }));
}

async function waitForEmail(predicate, label, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const matches = outboxFiles().filter(file => predicate(file.text));
    if (matches.length > 0) return matches[matches.length - 1];
    await sleep(100);
  }
  console.log('      no email found for: ' + label);
  return null;
}

const stamp = Date.now();
const email = `verify-${stamp}@test.local`;
let token = null;

try {
  // ── Registration issues an unverified account and a verify link ─────────
  const reg = await call('/api/auth/register', {
    method: 'POST', body: { name: 'Verify Tester', email, password: 'Str0ngPass!77' }
  });
  check('registration succeeds', reg.status === 200 && !!reg.data?.token, JSON.stringify(reg.data));
  check('new customer starts unverified', reg.data?.user?.emailVerified === false);
  token = reg.data?.token;

  if (!outboxDir) {
    console.log('SKIP email assertions: TEST_DATA_DIR is not set (external server).');
  } else {
    const welcome = await waitForEmail(
      t => t.includes(email) && t.includes('/verify.html?token='), 'welcome + verify link');
    check('welcome email contains a verification link', !!welcome);

    const match = welcome && welcome.text.match(/\/verify\.html\?token=([A-Za-z0-9_-]{20,})/);
    check('verification token looks well formed', !!match);
    const verifyToken = match ? match[1] : '';

    // ── Verify and consume the token ─────────────────────────────────────
    let r = await call('/api/auth/verify-email', { method: 'POST', body: { token: verifyToken } });
    check('valid token verifies the account', r.status === 200 && r.data?.verified === true,
      JSON.stringify(r.data));

    r = await call('/api/auth/me', { token });
    check('/auth/me reports a verified email', r.data?.emailVerified === true, JSON.stringify(r.data));

    r = await call('/api/auth/verify-email', { method: 'POST', body: { token: verifyToken } });
    check('a used token is rejected', r.status === 400, JSON.stringify(r.data));

    r = await call('/api/auth/verify-email', { method: 'POST', body: { token: 'x'.repeat(40) } });
    check('an unknown token is rejected', r.status === 400, JSON.stringify(r.data));

    r = await call('/api/auth/verify-email', { method: 'POST', body: { token: '' } });
    check('an empty token is rejected', r.status === 400, JSON.stringify(r.data));

    r = await call('/api/auth/verify-email/resend', { method: 'POST', token, body: {} });
    check('resend on a verified account is a no-op', r.status === 200 && /verificado/i.test(r.data?.message || ''),
      JSON.stringify(r.data));
  }

  // ── Resend requires a session ────────────────────────────────────────────
  let r = await call('/api/auth/verify-email/resend', { method: 'POST', body: {} });
  check('resend without a session returns 401', r.status === 401, String(r.status));

  // ── Changing the email resets the verification flag ──────────────────────
  r = await call('/api/auth/me', {
    method: 'PUT', token, body: { email: `changed-${stamp}@test.local` }
  });
  check('email change succeeds', r.status === 200, JSON.stringify(r.data));
  check('email change clears the verified flag', r.data?.emailVerified === false, JSON.stringify(r.data));

  r = await call('/api/auth/verify-email/resend', { method: 'POST', token, body: {} });
  check('resend works after an email change', r.status === 200 && /enlace/i.test(r.data?.message || ''),
    JSON.stringify(r.data));

  // ── Admin-created accounts are trusted ────────────────────────────────────
  const admin = (await call('/api/auth/login', {
    method: 'POST', body: { email: 'admin@example.com', password: 'Admin123!' }
  })).data;
  check('admin login works', !!admin?.token, JSON.stringify(admin?.user));

  r = await call('/api/admin/users', {
    method: 'POST', token: admin.token,
    body: { name: 'Trusted User', email: `trusted-${stamp}@test.local`, password: 'Str0ngPass!77' }
  });
  check('admin-created user is verified', r.status === 200 && r.data?.emailVerified === true,
    JSON.stringify(r.data));

  // ── Page and asset are served ─────────────────────────────────────────────
  const page = await fetch(base + '/verify.html');
  const html = await page.text();
  check('verify page responds 200', page.status === 200, String(page.status));
  check('verify page loads the script', html.includes('/js/verify.js'));

  const script = await fetch(base + '/js/verify.js');
  check('verify script is served', script.status === 200 && (script.headers.get('content-type') || '').includes('javascript'));
} catch (err) {
  fail++;
  console.log('FAIL suite crashed: ' + (err && err.stack ? err.stack : err));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
