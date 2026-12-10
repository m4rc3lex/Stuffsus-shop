import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';

const base = process.env.TEST_BASE || 'http://localhost:5080';
const dataDir = process.env.TEST_DATA_DIR;
const outboxDir = dataDir ? join(dataDir, 'outbox') : null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('OK  ' + name); }
  else { fail++; console.log('FAIL ' + name + ' ' + extra); }
};

async function call(path, options = {}) {
  const headers = {};
  if (options.token) headers.Authorization = 'Bearer ' + options.token;
  if (options.cart) headers['X-Cart-Id'] = options.cart;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch { /* binary or empty */ }
  return { status: res.status, data, headers: res.headers };
}

const login = async (email, password) => {
  const r = await call('/api/auth/login', { method: 'POST', body: { email, password } });
  return r;
};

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

const resetTokenFrom = text => {
  const match = text.match(/\/login\.html\?reset=([A-Za-z0-9_%.-]+)/);
  return match ? decodeURIComponent(match[1]) : null;
};

const admin = (await login('admin@example.com', 'Admin123!')).data;
const stamp = Date.now();
const email = `reset-${stamp}@test.local`;
const oldPassword = 'OldPass123!';
const newPassword = 'NewPass456!';
let user = null, order = null, subscriberId = null;

try {
  // ── Setup: a disposable customer ────────────────────────────────────────
  let r = await call('/api/auth/register', {
    method: 'POST', body: { name: 'Reset Tester', email, password: oldPassword }
  });
  check('register test customer', r.status === 200 && !!r.data.token, JSON.stringify(r.data).slice(0, 140));
  user = { ...r.data.user, token: r.data.token };
  const originalSession = r.data.token;

  r = await call('/api/auth/me', { token: originalSession });
  check('original session works', r.status === 200 && r.data.email === email);

  // ── Forgot password: unknown email must not reveal anything ─────────────
  if (!outboxDir) {
    console.log('SKIP email assertions: TEST_DATA_DIR is not set (external server).');
  } else {
    const before = outboxFiles().length;
    check('registration sends a welcome email', outboxFiles().some(t =>
      t.text.includes(email) && t.text.includes('Tu cuenta se ha creado correctamente')),
      outboxFiles().map(t => t.name).join(','));
    r = await call('/api/auth/forgot-password', {
      method: 'POST', body: { email: `unknown-${stamp}@test.local` }
    });
    check('forgot unknown email returns 200', r.status === 200 && !!r.data.message, JSON.stringify(r.data));
    await sleep(400);
    check('forgot unknown email sends nothing', outboxFiles().length === before);

    // ── Forgot password: known email sends a single-use link ──────────────
    r = await call('/api/auth/forgot-password', { method: 'POST', body: { email } });
    check('forgot known email returns generic 200', r.status === 200 && !!r.data.message, JSON.stringify(r.data));
    check('forgot response never contains the token', !JSON.stringify(r.data).includes('reset='));

    const mail = await waitForEmail(t => t.includes(email) && t.includes('/login.html?reset='), 'reset link');
    check('reset email delivered to outbox', !!mail);
    check('reset email has no-store token in subject/body', !!mail && /60 minutos/.test(mail.text));
    const token = mail ? resetTokenFrom(mail.text) : null;
    check('reset token extracted', typeof token === 'string' && token.length >= 30, String(token).slice(0, 12));

    // ── Invalid inputs ────────────────────────────────────────────────────
    r = await call('/api/auth/reset-password', { method: 'POST', body: { token, password: '123' } });
    check('reset rejects short password', r.status === 400, JSON.stringify(r.data));
    r = await call('/api/auth/reset-password', {
      method: 'POST', body: { token: 'x'.repeat(43), password: newPassword }
    });
    check('reset rejects unknown token', r.status === 400, JSON.stringify(r.data));

    // ── Successful reset ──────────────────────────────────────────────────
    r = await call('/api/auth/reset-password', {
      method: 'POST', body: { token, password: newPassword }
    });
    check('reset with valid token succeeds', r.status === 200, JSON.stringify(r.data));

    r = await call('/api/auth/reset-password', {
      method: 'POST', body: { token, password: 'AnotherPass789!' }
    });
    check('reset token is single use', r.status === 400, JSON.stringify(r.data));

    r = await call('/api/auth/me', { token: originalSession });
    check('password reset closes open sessions', r.status === 401, String(r.status));

    r = await login(email, oldPassword);
    check('old password no longer works', r.status === 401, String(r.status));
    r = await login(email, newPassword);
    check('new password works', r.status === 200 && !!r.data.token, JSON.stringify(r.data).slice(0, 120));
    const currentSession = r.data?.token;

    // Requesting a second link invalidates the first pending one.
    await call('/api/auth/forgot-password', { method: 'POST', body: { email } });
    const first = await waitForEmail(t => t.includes(email) && t.includes('/login.html?reset='), 'first new link');
    await call('/api/auth/forgot-password', { method: 'POST', body: { email } });
    const second = await waitForEmail(t => t.includes(email) && t.includes('/login.html?reset=') &&
      (!first || t !== first.text), 'second new link');
    check('two reset links were sent', !!first && !!second && first.name !== second.name);
    if (first && second) {
      r = await call('/api/auth/reset-password', {
        method: 'POST', body: { token: resetTokenFrom(first.text), password: 'ShouldFail123!' }
      });
      check('newer request invalidates older link', r.status === 400, String(r.status));
      r = await call('/api/auth/reset-password', {
        method: 'POST', body: { token: resetTokenFrom(second.text), password: newPassword }
      });
      check('latest link still works', r.status === 200, JSON.stringify(r.data));
    }

    // ── Order confirmation email ──────────────────────────────────────────
    const cartId = 'v14-' + stamp;
    const product = (await call('/api/products?pageSize=1')).data.items[0];
    await call('/api/cart/items', {
      method: 'POST', cart: cartId, body: { productId: product.id, quantity: 1 }
    });
    const buyerEmail = `buyer-${stamp}@test.local`;
    r = await call('/api/checkout', {
      method: 'POST', cart: cartId,
      body: {
        customerName: 'Buyer Test', email: buyerEmail, address: '1 Test Street',
        city: 'Testville', zip: '12345', paymentMethod: 'Card'
      }
    });
    check('checkout creates order', r.status === 200 && !!r.data.id, JSON.stringify(r.data).slice(0, 160));
    order = r.data;
    const confirmation = await waitForEmail(
      t => t.includes(buyerEmail) && t.includes(order.number) && t.includes('confirmado'), 'order confirmation');
    check('order confirmation email sent', !!confirmation);
    check('confirmation includes the total', !!confirmation &&
      confirmation.text.includes('$' + Number(order.total).toFixed(2)), order.total);

    // ── Shipping email (only on transition to Shipped) ────────────────────
    r = await call('/api/admin/orders/' + order.id + '/status', {
      method: 'PATCH', token: admin.token, body: { status: 'Shipped' }
    });
    check('admin marks order as shipped', r.status === 200 && r.data.status === 'Shipped');
    const shipped = await waitForEmail(
      t => t.includes(buyerEmail) && t.includes(order.number) && t.includes('en camino'), 'shipping email');
    check('shipping email sent', !!shipped);

    const shippedCount = outboxFiles().filter(t => t.text.includes(buyerEmail) && t.text.includes('en camino')).length;
    r = await call('/api/admin/orders/' + order.id + '/status', {
      method: 'PATCH', token: admin.token, body: { status: 'Shipped' }
    });
    await sleep(400);
    const shippedAgain = outboxFiles().filter(t => t.text.includes(buyerEmail) && t.text.includes('en camino')).length;
    check('repeating Shipped does not resend email', r.status === 200 && shippedAgain === shippedCount,
      shippedCount + ' -> ' + shippedAgain);

    // ── Delivery email (only on transition to Delivered) ──────────────────
    r = await call('/api/admin/orders/' + order.id + '/status', {
      method: 'PATCH', token: admin.token, body: { status: 'Delivered' }
    });
    check('admin marks order as delivered', r.status === 200 && r.data.status === 'Delivered');
    const delivered = await waitForEmail(
      t => t.includes(buyerEmail) && t.includes(order.number) && t.includes('ha llegado'), 'delivery email');
    check('delivery email sent', !!delivered);
    check('delivery email invites a review', !!delivered && /reseña/i.test(delivered.text));

    const deliveredCount = outboxFiles().filter(t => t.text.includes(buyerEmail) && t.text.includes('ha llegado')).length;
    r = await call('/api/admin/orders/' + order.id + '/status', {
      method: 'PATCH', token: admin.token, body: { status: 'Delivered' }
    });
    await sleep(400);
    const deliveredAgain = outboxFiles().filter(t => t.text.includes(buyerEmail) && t.text.includes('ha llegado')).length;
    check('repeating Delivered does not resend email', r.status === 200 && deliveredAgain === deliveredCount,
      deliveredCount + ' -> ' + deliveredAgain);

    // ── Newsletter welcome email ──────────────────────────────────────────
    const newsEmail = `news-${stamp}@test.local`;
    r = await call('/api/newsletter', { method: 'POST', body: { email: newsEmail } });
    check('newsletter subscription accepted', r.status === 200, JSON.stringify(r.data));
    const newsWelcome = await waitForEmail(
      t => t.includes(newsEmail) && t.includes('newsletter de Stuffsus'), 'newsletter welcome');
    check('newsletter welcome email sent', !!newsWelcome);
    const newsCount = outboxFiles().filter(t => t.text.includes(newsEmail)).length;
    r = await call('/api/newsletter', { method: 'POST', body: { email: newsEmail } });
    await sleep(400);
    const newsAgain = outboxFiles().filter(t => t.text.includes(newsEmail)).length;
    check('re-subscribing does not resend the welcome email',
      r.status === 200 && newsAgain === newsCount, newsCount + ' -> ' + newsAgain);
    const subscribers = (await call('/api/admin/newsletter', { token: admin.token })).data;
    const subscriber = subscribers.find(s => s.email === newsEmail);
    subscriberId = subscriber ? subscriber.id : null;
    check('newsletter subscriber stored once', !!subscriber && subscribers.filter(s => s.email === newsEmail).length === 1);

    // ── Login page: reset form and forgot form ────────────────────────────
    async function loadLogin(query) {
      const errors = [];
      const vc = new VirtualConsole();
      vc.on('jsdomError', e => { if (!/Not implemented: navigation/.test(e.message)) errors.push(e.message); });
      vc.on('error', e => errors.push(String(e)));
      const dom = await JSDOM.fromURL(base + '/login.html' + query, {
        runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
        beforeParse(w) {
          w.fetch = (url, opts) => fetch(new URL(url, base), opts);
          w.HTMLElement.prototype.scrollIntoView = function () {};
        }
      });
      await sleep(500);
      return { dom, doc: dom.window.document, errors };
    }

    // A link opens the reset panel directly.
    await call('/api/auth/forgot-password', { method: 'POST', body: { email } });
    const uiMail = await waitForEmail(t => t.includes(email) && t.includes('/login.html?reset='), 'UI reset link');
    const uiToken = uiMail ? resetTokenFrom(uiMail.text) : null;
    check('UI reset link available', !!uiToken);

    let { dom, doc, errors } = await loadLogin('?reset=' + encodeURIComponent(uiToken || ''));
    check('login ui: no JS errors', errors.length === 0, errors.join(' | '));
    check('login ui: reset panel visible', !doc.getElementById('reset-panel').hidden);
    check('login ui: tabs hidden during reset', doc.querySelector('.auth-tabs').hidden &&
      doc.querySelector('.auth-forms-wrap').hidden);
    doc.getElementById('reset-pass').value = 'BrowserPass321!';
    doc.getElementById('reset-pass2').value = 'BrowserPass321!';
    doc.getElementById('btn-reset').click();
    await sleep(600);
    check('login ui: reset submitted', doc.getElementById('reset-info').classList.contains('auth-info--show'),
      doc.getElementById('reset-error').textContent);
    check('login ui: browser reset changed the password', (await login(email, 'BrowserPass321!')).status === 200);
    dom.window.close();

    // Forgot form reachable from the login tab.
    ({ dom, doc, errors } = await loadLogin(''));
    check('login ui: clean page has no JS errors', errors.length === 0, errors.join(' | '));
    doc.getElementById('login-email').value = email;
    doc.getElementById('btn-forgot').click();
    await sleep(150);
    check('login ui: forgot panel visible', !doc.getElementById('forgot-panel').hidden);
    check('login ui: forgot pre-fills email', doc.getElementById('forgot-email').value === email);
    doc.getElementById('btn-forgot-send').click();
    await sleep(600);
    check('login ui: forgot shows generic info',
      doc.getElementById('forgot-info').classList.contains('auth-info--show'),
      doc.getElementById('forgot-error').textContent);
    dom.window.close();
  }
} finally {
  if (order) await call('/api/admin/orders/' + order.id, { method: 'DELETE', token: admin.token });
  if (user) await call('/api/admin/users/' + user.id, { method: 'DELETE', token: admin.token });
  if (subscriberId) await call('/api/admin/newsletter/' + subscriberId, { method: 'DELETE', token: admin.token });
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
