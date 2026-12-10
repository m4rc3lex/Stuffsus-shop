import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM, VirtualConsole } from 'jsdom';
import { appVersion } from '../lib/version.mjs';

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
  try { data = await res.json(); } catch { /* empty or html */ }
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

const admin = (await call('/api/auth/login', {
  method: 'POST', body: { email: 'admin@example.com', password: 'Admin123!' }
})).data;

const stamp = Date.now();
const email = `v15-${stamp}@test.local`;
const newsEmail = `v15-news-${stamp}@test.local`;
let user = null;
let order = null;
let cancelledOrder = null;
let subscriberId = null;

try {
  const health = await call('/api/health');
  check('health reports the current version', health.status === 200 &&
    String(health.data.version).startsWith(appVersion()), health.data && health.data.version);

  let r = await call('/api/auth/register', {
    method: 'POST', body: { name: 'V15 Tester', email, password: 'V15Pass123!' }
  });
  check('test customer registered', r.status === 200 && !!r.data.token, JSON.stringify(r.data).slice(0, 140));
  user = { ...r.data.user, token: r.data.token };

  const products = (await call('/api/products?pageSize=60')).data.items;
  const product = products.find(p => p.stock > 2) || products[0];
  check('catalog has a product to test with', !!product);

  // ── Related products ────────────────────────────────────────────────────
  r = await call('/api/products/' + product.id + '/related?limit=3');
  const related = Array.isArray(r.data) ? r.data : [];
  check('related products endpoint responds', r.status === 200 && related.length > 0);
  check('related products exclude the current product', related.every(p => p.id !== product.id));
  check('related products respect the limit', related.length <= 3, String(related.length));
  r = await call('/api/products/999999/related');
  check('related products 404 for unknown ids', r.status === 404, String(r.status));

  // ── Checkout used by the following checks ───────────────────────────────
  r = await call('/api/cart/items', {
    method: 'POST', token: user.token, body: { productId: product.id, quantity: 1 }
  });
  check('cart item added for tracking order', r.status === 200, JSON.stringify(r.data));
  r = await call('/api/checkout', {
    method: 'POST', token: user.token,
    body: {
      customerName: 'V15 Tester', email, address: '1 Tracking Street',
      city: 'Testville', zip: '12345', paymentMethod: 'Card'
    }
  });
  check('tracking order created', r.status === 200 && !!r.data.id, JSON.stringify(r.data).slice(0, 160));
  order = r.data;
  check('new orders have no tracking yet',
    !!order && order.carrier === '' && order.trackingNumber === '');

  r = await call('/api/admin/orders/' + order.id + '/tracking', {
    method: 'PATCH', token: admin.token,
    body: { carrier: 'DHL Express', trackingNumber: 'TRK-' + stamp }
  });
  check('admin saves tracking details', r.status === 200 &&
    r.data.carrier === 'DHL Express' && r.data.trackingNumber === 'TRK-' + stamp,
    JSON.stringify(r.data).slice(0, 160));

  r = await call('/api/orders', { token: user.token });
  const mine = r.data.find(o => o.id === order.id);
  check('customer sees tracking in their orders', !!mine &&
    mine.carrier === 'DHL Express' && mine.trackingNumber === 'TRK-' + stamp);

  r = await call('/api/admin/orders/' + order.id, { token: admin.token });
  check('admin order detail includes tracking', r.status === 200 && r.data.trackingNumber === 'TRK-' + stamp);

  const csvRes = await fetch(base + '/api/admin/export/orders', {
    headers: { Authorization: 'Bearer ' + admin.token }
  });
  const csvText = await csvRes.text();
  check('orders CSV exports carrier and tracking',
    csvRes.ok && csvText.includes('carrier') && csvText.includes('tracking') && csvText.includes('TRK-' + stamp));

  r = await call('/api/admin/orders/' + order.id + '/tracking', {
    method: 'PATCH', token: admin.token,
    body: { carrier: 'x'.repeat(140), trackingNumber: '123' }
  });
  check('tracking rejects overlong values', r.status === 400, String(r.status));

  r = await call('/api/admin/orders/' + order.id + '/status', {
    method: 'PATCH', token: admin.token, body: { status: 'Shipped' }
  });
  check('order marked as shipped', r.status === 200 && r.data.status === 'Shipped');
  if (outboxDir) {
    const shipped = await waitForEmail(t => t.includes(email) && t.includes('TRK-' + stamp), 'tracking email');
    check('shipping email includes the tracking number', !!shipped);
    check('shipping email includes the carrier', !!shipped && shipped.text.includes('DHL Express'));
  } else {
    console.log('SKIP email assertions: TEST_DATA_DIR is not set (external server).');
  }

  // ── Customer cancellation ───────────────────────────────────────────────
  const stockBefore = (await call('/api/products/' + product.id)).data.stock;
  await call('/api/cart/items', {
    method: 'POST', token: user.token, body: { productId: product.id, quantity: 2 }
  });
  r = await call('/api/checkout', {
    method: 'POST', token: user.token,
    body: {
      customerName: 'V15 Tester', email, address: '2 Cancel Street',
      city: 'Testville', zip: '12345', paymentMethod: 'Card'
    }
  });
  check('second order created for cancellation', r.status === 200 && !!r.data.id,
    JSON.stringify(r.data).slice(0, 160));
  cancelledOrder = r.data;
  const stockAfterCheckout = (await call('/api/products/' + product.id)).data.stock;
  check('checkout discounts stock', stockAfterCheckout === stockBefore - 2,
    stockBefore + ' -> ' + stockAfterCheckout);

  r = await call('/api/orders/' + cancelledOrder.id + '/cancel', { method: 'POST', token: user.token });
  check('customer cancels a pending order', r.status === 200 && r.data.status === 'Cancelled',
    JSON.stringify(r.data).slice(0, 160));
  const stockAfterCancel = (await call('/api/products/' + product.id)).data.stock;
  check('cancelling restores stock', stockAfterCancel === stockBefore,
    stockBefore + ' -> ' + stockAfterCancel);

  r = await call('/api/orders/' + cancelledOrder.id + '/cancel', { method: 'POST', token: user.token });
  check('an order cannot be cancelled twice', r.status === 409, String(r.status));

  r = await call('/api/orders/' + order.id + '/cancel', { method: 'POST', token: user.token });
  check('shipped orders cannot be cancelled by the customer', r.status === 409, String(r.status));

  r = await call('/api/orders', { token: user.token });
  const cancelledMine = r.data.find(o => o.id === cancelledOrder.id);
  check('cancelled order shows the new status', !!cancelledMine && cancelledMine.status === 'Cancelled');

  if (outboxDir) {
    const cancelledMail = await waitForEmail(
      t => t.includes(email) && t.includes(cancelledOrder.number) && t.includes('cancelado'),
      'cancellation email');
    check('cancellation email sent', !!cancelledMail);

    // ── Newsletter unsubscribe ────────────────────────────────────────────
    r = await call('/api/newsletter', { method: 'POST', body: { email: newsEmail } });
    check('newsletter subscription accepted', r.status === 200, JSON.stringify(r.data));
    const welcome = await waitForEmail(
      t => t.includes(newsEmail) && t.includes('newsletter de Stuffsus'), 'newsletter welcome');
    check('newsletter welcome includes an unsubscribe link', !!welcome &&
      welcome.text.includes('/unsubscribe.html?token='));
    const match = welcome ? welcome.text.match(/\/unsubscribe\.html\?token=([A-Za-z0-9_-]+)/) : null;
    const token = match ? match[1] : null;
    check('unsubscribe token extracted', !!token && token.length >= 20, String(token).slice(0, 10));

    const before = (await call('/api/admin/newsletter', { token: admin.token })).data;
    subscriberId = (before.find(s => s.email === newsEmail) || {}).id || null;
    check('newsletter subscriber stored', !!subscriberId);

    r = await call('/api/newsletter/unsubscribe?token=' + encodeURIComponent(token || ''));
    check('unsubscribe endpoint accepts the token', r.status === 200, JSON.stringify(r.data));
    const after = (await call('/api/admin/newsletter', { token: admin.token })).data;
    check('unsubscribe removes the subscriber', !after.some(s => s.email === newsEmail));
    subscriberId = null;

    r = await call('/api/newsletter/unsubscribe?token=' + 'x'.repeat(43));
    check('unknown unsubscribe token stays private', r.status === 200, String(r.status));
  }

  // ── Static assets for the new UI ────────────────────────────────────────
  const page = await fetch(base + '/');
  const html = await page.text();
  check('storefront loads', page.ok && html.includes('id="shop-products"'));
  check('storefront includes the cookie consent script', html.includes('/js/consent.js'));
  check('storefront has a recently viewed section', html.includes('id="recent-section"'));
  check('product detail has a related products block', html.includes('id="pd-related"'));

  const consent = await fetch(base + '/js/consent.js');
  const consentText = await consent.text();
  check('consent script is served', consent.ok && consentText.includes('stuffsus_cookie_consent'));

  const unsubPage = await fetch(base + '/unsubscribe.html');
  const unsubHtml = await unsubPage.text();
  check('unsubscribe page is served', unsubPage.ok && unsubHtml.includes('id="unsubscribe-status"'));
  check('unsubscribe page is not indexed', unsubHtml.includes('noindex'));

  const unsubScript = await fetch(base + '/js/unsubscribe.js');
  check('unsubscribe script is served', unsubScript.ok);

  // ── Storefront wiring in a real DOM ─────────────────────────────────────
  const demo = (await call('/api/auth/login', {
    method: 'POST', body: { email: 'demo@example.com', password: 'Demo1234!' }
  })).data;
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/Not implemented: (navigation|window\.scrollTo)/.test(e.message)) errors.push(e.message); });
  vc.on('error', e => errors.push(String(e)));
  const dom = await JSDOM.fromURL(base + '/', {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.fetch = (url, opts) => fetch(new URL(url, base), opts);
      w.localStorage.setItem('stuffsus_token', demo.token);
      w.localStorage.setItem('stuffsus_user', JSON.stringify(demo.user));
      w.HTMLElement.prototype.scrollIntoView = function () {};
      w.scrollTo = function () {};
    }
  });
  const doc = dom.window.document;
  const deadline = Date.now() + 10000;
  while (!doc.querySelector('#shop-products .shop__card') && Date.now() < deadline) await sleep(200);
  const firstCard = doc.querySelector('#shop-products .shop__card');
  check('storefront renders product cards in jsdom', !!firstCard);
  if (firstCard) {
    firstCard.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    await sleep(1200);
    check('product detail opens with related products',
      doc.getElementById('product-detail').classList.contains('product-detail--open') &&
      !doc.getElementById('pd-related').hidden &&
      doc.querySelectorAll('#pd-related-grid [data-related-id]').length > 0,
      doc.getElementById('pd-related').hidden + ' / ' +
      doc.querySelectorAll('#pd-related-grid [data-related-id]').length);
    check('recently viewed section remembers the product',
      !doc.getElementById('recent-section').hidden &&
      doc.querySelectorAll('#recent-products .recent__card').length > 0);
  }
  check('cookie banner is shown before consent', !!doc.querySelector('.ss-cookie'));
  check('storefront has no JS errors', errors.length === 0, errors.join(' | '));
  dom.window.close();
} finally {
  if (cancelledOrder) await call('/api/admin/orders/' + cancelledOrder.id, { method: 'DELETE', token: admin.token });
  if (order) await call('/api/admin/orders/' + order.id, { method: 'DELETE', token: admin.token });
  if (subscriberId) await call('/api/admin/newsletter/' + subscriberId, { method: 'DELETE', token: admin.token });
  if (user) await call('/api/admin/users/' + user.id, { method: 'DELETE', token: admin.token });
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
