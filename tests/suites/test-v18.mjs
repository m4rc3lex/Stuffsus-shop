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

async function waitForEmail(predicate, label, timeoutMs = 6000) {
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
const email = `v18-${stamp}@test.local`;
let user = null;
let order = null;
let secondOrder = null;
let product = null;
let originalStock = null;
let guestReturn = null;

try {
  const health = await call('/api/health');
  check('health reports version 1.8', health.status === 200 &&
    String(health.data.version).startsWith(appVersion()), health.data && health.data.version);

  let r = await call('/api/auth/register', {
    method: 'POST', body: { name: 'V18 Tester', email, password: 'V18Pass123!' }
  });
  check('test customer registered', r.status === 200 && !!r.data.token, JSON.stringify(r.data).slice(0, 160));
  user = { ...r.data.user, token: r.data.token };

  const products = (await call('/api/products?pageSize=60')).data.items;
  product = products.find(p => p.stock > 5 && p.price < 50) || products.find(p => p.stock > 2) || products[0];
  originalStock = product.stock;
  check('catalog has a product to test with', !!product);

  // ── Checkout for a returnable order ────────────────────────────────────
  r = await call('/api/cart/items', {
    method: 'POST', token: user.token, body: { productId: product.id, quantity: 2 }
  });
  check('product added to the cart', r.status === 200);
  r = await call('/api/checkout', {
    method: 'POST', token: user.token,
    body: {
      customerName: 'V18 Tester', email,
      address: '18 Returns Road', city: 'Testville', zip: '12345',
      phone: '+1 555 0180', country: 'US', paymentMethod: 'Card'
    }
  });
  check('checkout creates an order', r.status === 200 && !!r.data.number,
    JSON.stringify(r.data).slice(0, 200));
  order = r.data;
  const stockAfterOrder = product.stock - 2;

  // ── Public tracking lookup ─────────────────────────────────────────────
  r = await call('/api/orders/lookup', {
    method: 'POST', body: { number: order.number, email: email }
  });
  check('public lookup finds the order', r.status === 200 && r.data.id === order.id &&
    r.data.items.length === 1, JSON.stringify(r.data).slice(0, 200));
  check('public lookup hides the admin note', r.data.adminNote === '');
  r = await call('/api/orders/lookup', {
    method: 'POST', body: { number: order.number, email: 'someone-else@test.local' }
  });
  check('public lookup rejects the wrong email', r.status === 404, String(r.status));
  r = await call('/api/orders/lookup', {
    method: 'POST', body: { number: order.number.toLowerCase(), email: email.toUpperCase() }
  });
  check('public lookup is case-insensitive', r.status === 200 && r.data.id === order.id,
    String(r.status));
  r = await call('/api/orders/lookup', {
    method: 'POST', body: { number: '', email: 'not-an-email' }
  });
  check('public lookup validates its input', r.status === 400, String(r.status));

  // ── Return request validation ──────────────────────────────────────────
  r = await call('/api/orders/' + order.id + '/returns', {
    method: 'POST', token: user.token,
    body: { reason: 'The item does not fit properly', items: [{ orderItemId: order.items[0].id, quantity: 1 }] }
  });
  check('returns are only allowed after delivery', r.status === 409, String(r.status));

  r = await call('/api/admin/orders/' + order.id + '/status', {
    method: 'PATCH', token: admin.token, body: { status: 'Delivered' }
  });
  check('admin marks the order as delivered', r.status === 200 && r.data.status === 'Delivered',
    JSON.stringify(r.data).slice(0, 160));

  r = await call('/api/orders/' + order.id + '/returns', {
    method: 'POST', token: user.token,
    body: { reason: 'bad', items: [{ orderItemId: order.items[0].id, quantity: 1 }] }
  });
  check('return reason is validated', r.status === 400, String(r.status));
  r = await call('/api/orders/' + order.id + '/returns', {
    method: 'POST', token: user.token,
    body: { reason: 'The item does not fit properly', items: [] }
  });
  check('return items are required', r.status === 400, String(r.status));
  r = await call('/api/orders/' + order.id + '/returns', {
    method: 'POST', token: user.token,
    body: { reason: 'The item does not fit properly', items: [{ orderItemId: order.items[0].id, quantity: 9 }] }
  });
  check('return quantity is validated', r.status === 400, String(r.status));

  // ── Create and cancel a return ────────────────────────────────────────
  r = await call('/api/orders/' + order.id + '/returns', {
    method: 'POST', token: user.token,
    body: {
      reason: 'The item does not fit properly',
      items: [{ orderItemId: order.items[0].id, quantity: 1 }]
    }
  });
  check('customer can request a return', r.status === 200 && r.data.status === 'Requested' &&
    r.data.items.length === 1, JSON.stringify(r.data).slice(0, 240));
  const firstReturn = r.data;
  check('return estimates the refund', firstReturn.refundAmount === order.items[0].unitPrice,
    String(firstReturn.refundAmount));
  r = await call('/api/orders/' + order.id + '/returns', {
    method: 'POST', token: user.token,
    body: { reason: 'Duplicate request attempt', items: [{ orderItemId: order.items[0].id, quantity: 1 }] }
  });
  check('a second active return is rejected', r.status === 409, String(r.status));

  r = await call('/api/returns', { token: user.token });
  check('customer lists their returns', r.status === 200 &&
    r.data.some(x => x.id === firstReturn.id), JSON.stringify(r.data).slice(0, 200));
  r = await call('/api/returns/' + firstReturn.id + '/cancel', { method: 'POST', token: user.token });
  check('customer can cancel a pending return', r.status === 200 && r.data.status === 'Cancelled',
    JSON.stringify(r.data).slice(0, 160));

  // ── Admin approves and refunds a return ───────────────────────────────
  r = await call('/api/orders/' + order.id + '/returns', {
    method: 'POST', token: user.token,
    body: {
      reason: 'The colour is different from the photos',
      items: [{ orderItemId: order.items[0].id, quantity: 2 }]
    }
  });
  check('customer can request a return again', r.status === 200 && r.data.status === 'Requested',
    JSON.stringify(r.data).slice(0, 200));
  const ret = r.data;
  check('return total covers all units', ret.refundAmount === order.items[0].unitPrice * 2,
    String(ret.refundAmount));

  if (outboxDir) {
    const mail = await waitForEmail(t => t.includes(email) &&
      t.includes('Devolución solicitada'), 'return requested email');
    check('return request emails the customer', !!mail);
  }

  r = await call('/api/admin/returns?paged=true&search=' + encodeURIComponent(order.number),
    { token: admin.token });
  check('admin lists returns with pagination', r.status === 200 && Array.isArray(r.data.items) &&
    r.data.items.some(x => x.id === ret.id) && r.data.total >= 1,
    JSON.stringify(r.data).slice(0, 220));
  check('admin return counts include pending', (r.data.counts.requested || r.data.counts.Requested || 0) >= 1,
    JSON.stringify(r.data.counts));
  check('admin return page reports refunded total', typeof r.data.refundedTotal === 'number');

  r = await call('/api/admin/returns/' + ret.id, { token: admin.token });
  check('admin can open a return', r.status === 200 && r.data.id === ret.id &&
    r.data.orderNumber === order.number, JSON.stringify(r.data).slice(0, 200));

  r = await call('/api/admin/returns/' + ret.id, {
    method: 'PATCH', token: admin.token,
    body: { status: 'Approved', adminNote: 'Approved, send it back in the original box.' }
  });
  check('admin can approve a return', r.status === 200 && r.data.status === 'Approved' &&
    r.data.adminNote.includes('original box'), JSON.stringify(r.data).slice(0, 220));
  r = await call('/api/returns', { token: user.token });
  check('customers do not see the internal return note',
    r.data.every(x => !x.adminNote), JSON.stringify(r.data).slice(0, 200));
  if (outboxDir) {
    const mail = await waitForEmail(t => t.includes(email) && t.includes('Devolución aprobada'),
      'return approved email');
    check('return approval emails the customer', !!mail);
  }

  r = await call('/api/admin/returns/' + ret.id, {
    method: 'PATCH', token: admin.token, body: { status: 'Refunded' }
  });
  check('admin can mark a return as refunded', r.status === 200 && r.data.status === 'Refunded',
    JSON.stringify(r.data).slice(0, 200));
  r = await call('/api/admin/products?paged=true&search=' + encodeURIComponent(product.name),
    { token: admin.token });
  const refreshed = r.data.items.find(p => p.id === product.id);
  check('refunding a return restores stock', !!refreshed && refreshed.stock === stockAfterOrder + 2,
    refreshed && String(refreshed.stock));
  if (outboxDir) {
    const mail = await waitForEmail(t => t.includes(email) && t.includes('Reembolso emitido'),
      'return refunded email');
    check('refund emails the customer', !!mail);
  }
  r = await call('/api/admin/returns/' + ret.id, {
    method: 'PATCH', token: admin.token, body: { status: 'Refunded' }
  });
  check('closed returns cannot change status', r.status === 409, String(r.status));

  let csvRes = await fetch(base + '/api/admin/export/returns', {
    headers: { Authorization: 'Bearer ' + admin.token }
  });
  const csv = await csvRes.text();
  check('admin can export returns as CSV', csvRes.status === 200 &&
    (csvRes.headers.get('content-type') || '').includes('text/csv') &&
    csv.includes('admin_note') && csv.includes(order.number), csv.slice(0, 120));

  // ── Guest return request from the public tracking page ────────────────
  r = await call('/api/cart/items', {
    method: 'POST', token: user.token, body: { productId: product.id, quantity: 1 }
  });
  check('second order product added to the cart', r.status === 200);
  r = await call('/api/checkout', {
    method: 'POST', token: user.token,
    body: {
      customerName: 'V18 Tester', email,
      address: '18 Returns Road', city: 'Testville', zip: '12345',
      phone: '+1 555 0180', country: 'US', paymentMethod: 'Card'
    }
  });
  check('second order created for guest returns', r.status === 200 && !!r.data.number);
  secondOrder = r.data;
  await call('/api/admin/orders/' + secondOrder.id + '/status', {
    method: 'PATCH', token: admin.token, body: { status: 'Delivered' }
  });
  r = await call('/api/orders/lookup/returns', {
    method: 'POST',
    body: {
      number: secondOrder.number, email: 'wrong@test.local',
      reason: 'The size is not right for me',
      items: [{ orderItemId: secondOrder.items[0].id, quantity: 1 }]
    }
  });
  check('guest return rejects the wrong email', r.status === 404, String(r.status));
  r = await call('/api/orders/lookup/returns', {
    method: 'POST',
    body: {
      number: secondOrder.number, email: email, reason: 'bad',
      items: [{ orderItemId: secondOrder.items[0].id, quantity: 1 }]
    }
  });
  check('guest return validates the reason', r.status === 400, String(r.status));
  r = await call('/api/orders/lookup/returns', {
    method: 'POST',
    body: {
      number: secondOrder.number, email: email,
      reason: 'The size is not right for me',
      items: [{ orderItemId: secondOrder.items[0].id, quantity: 1 }]
    }
  });
  check('guests can request a return with number and email', r.status === 200 &&
    r.data.status === 'Requested', JSON.stringify(r.data).slice(0, 200));
  guestReturn = r.data;
  r = await call('/api/orders/lookup', {
    method: 'POST', body: { number: secondOrder.number, email: email }
  });
  check('guest return appears in the public tracking',
    r.status === 200 && r.data.returns.length === 1 &&
    r.data.returns[0].status === 'Requested' && r.data.returns[0].adminNote === '',
    JSON.stringify(r.data.returns).slice(0, 200));

  // ── Admin product filters and pagination ──────────────────────────────
  r = await call('/api/admin/products', { token: admin.token });
  check('legacy product endpoint still returns an array', r.status === 200 && Array.isArray(r.data));
  check('legacy product endpoint includes the catalog', r.data.length > 0);

  r = await call('/api/admin/products?paged=true&page=1&pageSize=5', { token: admin.token });
  check('paged products return a page object', r.status === 200 && Array.isArray(r.data.items) &&
    r.data.items.length <= 5 && r.data.page === 1 && r.data.pageSize === 5,
    JSON.stringify(r.data).slice(0, 180));
  check('product page reports catalog counts', r.data.counts.all >= r.data.counts.active &&
    typeof r.data.counts.lowStock === 'number' && typeof r.data.counts.outOfStock === 'number',
    JSON.stringify(r.data.counts));

  r = await call('/api/admin/products?paged=true&search=' + encodeURIComponent(product.name),
    { token: admin.token });
  check('product search finds the product', r.data.items.some(p => p.id === product.id) &&
    r.data.total >= 1, JSON.stringify(r.data).slice(0, 160));
  r = await call('/api/admin/products?paged=true&status=active&search=' +
    encodeURIComponent(product.name), { token: admin.token });
  check('product status filter keeps active products', r.data.items.some(p => p.id === product.id));
  r = await call('/api/admin/products?paged=true&status=hidden&search=' +
    encodeURIComponent(product.name), { token: admin.token });
  check('product status filter can exclude products', r.data.total === 0);
  r = await call('/api/admin/products?paged=true&stock=out&search=' +
    encodeURIComponent(product.name), { token: admin.token });
  check('product stock filter works', r.data.total === 0);
  r = await call('/api/admin/products?paged=true&category=' + product.categoryId,
    { token: admin.token });
  check('product category filter works', r.status === 200 && r.data.items.length >= 1 &&
    r.data.items.every(p => p.categoryId === product.categoryId),
    JSON.stringify(r.data.items.map(p => p.categoryId)));

  // ── Dashboard return metrics ───────────────────────────────────────────
  r = await call('/api/admin/summary?days=14', { token: admin.token });
  check('dashboard exposes return metrics', r.status === 200 &&
    typeof r.data.pendingReturns === 'number' &&
    typeof r.data.returnsTotal === 'number' &&
    typeof r.data.refundedAmount === 'number' &&
    r.data.returnsTotal >= 2 && r.data.refundedAmount > 0,
    JSON.stringify(r.data).slice(0, 260));

  // ── Static UI wiring ───────────────────────────────────────────────────
  const home = await (await fetch(base + '/index.html')).text();
  check('account panel exposes returns', home.includes('id="user-returns-list"'));
  check('store exposes a return modal', home.includes('id="return-modal"') &&
    home.includes('id="return-submit"'));
  check('checkout success links to public tracking', home.includes('id="order-success-track"'));
  check('footer links to public tracking', home.includes('href="/track.html"'));

  const trackPage = await (await fetch(base + '/track.html')).text();
  check('tracking page exposes its form', trackPage.includes('id="track-form"') &&
    trackPage.includes('name="number"') && trackPage.includes('name="email"'));
  const trackJs = await (await fetch(base + '/js/track.js')).text();
  check('tracking script calls the lookup endpoint', trackJs.includes('/api/orders/lookup'));
  check('tracking page supports guest returns',
    trackJs.includes('/api/orders/lookup/returns') && trackJs.includes('track-return-submit'));

  const adminPage = await (await fetch(base + '/admin.html')).text();
  check('admin has a returns panel', adminPage.includes('id="panel-returns"') &&
    adminPage.includes('id="returns-table"') && adminPage.includes('data-panel="returns"'));
  check('admin can export returns', adminPage.includes('data-export="returns"'));
  check('admin has product filters', adminPage.includes('id="product-search"') &&
    adminPage.includes('id="product-status"') && adminPage.includes('id="product-stock"'));
  check('admin has product pagination', adminPage.includes('id="products-pager"'));

  const sw = await (await fetch(base + '/sw.js')).text();
  check('service worker caches the tracking page', sw.includes('/track.html') && sw.includes('/js/track.js'));
  const manifest = JSON.parse(await (await fetch(base + '/manifest.webmanifest')).text());
  check('PWA exposes a tracking shortcut',
    (manifest.shortcuts || []).some(s => s.url === '/track.html'));

  // ── Admin UI in a real DOM ─────────────────────────────────────────────
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/Not implemented: (navigation|window\.scrollTo)/.test(e.message)) errors.push(e.message); });
  vc.on('error', e => errors.push(String(e)));
  const dom = await JSDOM.fromURL(base + '/admin.html', {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.fetch = (url, opts) => fetch(new URL(url, base), opts);
      w.localStorage.setItem('stuffsus_token', admin.token);
      w.localStorage.setItem('stuffsus_user', JSON.stringify(admin.user));
      w.HTMLElement.prototype.scrollIntoView = function () {};
      w.scrollTo = function () {};
      w.URL.createObjectURL = () => 'blob:mock';
      w.URL.revokeObjectURL = () => {};
    }
  });
  const doc = dom.window.document;
  await sleep(2600);
  doc.querySelector('[data-panel="returns"]').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await sleep(900);
  doc.getElementById('return-search').value = order.number;
  doc.getElementById('return-search').dispatchEvent(new dom.window.KeyboardEvent('keydown',
    { key: 'Enter', bubbles: true }));
  await sleep(900);
  check('admin return search renders the matching row',
    doc.getElementById('returns-table').textContent.includes(order.number),
    doc.getElementById('returns-table').textContent.slice(0, 160));
  doc.getElementById('return-search').value = secondOrder.number;
  doc.getElementById('return-search').dispatchEvent(new dom.window.KeyboardEvent('keydown',
    { key: 'Enter', bubbles: true }));
  await sleep(900);
  var openReturn = doc.querySelector('#returns-table [data-return-id]');
  check('admin can open a return from the table', !!openReturn);
  if (openReturn) {
    openReturn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    await sleep(600);
    var approve = doc.querySelector('[data-return-action="Approved"]');
    check('open return offers the approve action', !!approve);
    if (approve) {
      approve.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
      await sleep(900);
      var approved = await call('/api/admin/returns/' + guestReturn.id, { token: admin.token });
      check('admin UI approves the guest return', approved.status === 200 &&
        approved.data.status === 'Approved', JSON.stringify(approved.data).slice(0, 160));
    }
  }
  doc.querySelector('[data-panel="products"]').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await sleep(900);
  doc.getElementById('product-search').value = product.name;
  doc.getElementById('product-filter-apply').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await sleep(900);
  check('admin product search renders the matching row',
    doc.getElementById('products-table').textContent.includes(product.name),
    doc.getElementById('products-table').textContent.slice(0, 160));
  check('admin panel has no JS errors', errors.length === 0, errors.join(' | '));
  dom.window.close();
} finally {
  if (secondOrder) await call('/api/admin/orders/' + secondOrder.id, { method: 'DELETE', token: admin.token });
  if (order) await call('/api/admin/orders/' + order.id, { method: 'DELETE', token: admin.token });
  if (user) {
    await call('/api/cart', { method: 'DELETE', token: user.token });
    await call('/api/admin/users/' + user.id, { method: 'DELETE', token: admin.token });
  }
  if (product && originalStock !== null) {
    await call('/api/admin/products/' + product.id + '/stock', {
      method: 'PATCH', token: admin.token, body: { stock: originalStock }
    });
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
