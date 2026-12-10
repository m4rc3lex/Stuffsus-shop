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
const email = `v17-${stamp}@test.local`;
const email2 = `v17-new-${stamp}@test.local`;
const contactEmail = `v17-contact-${stamp}@test.local`;
const newsletterEmail = `v17-news-${stamp}@test.local`;
const couponCode = 'SHIP' + String(stamp).slice(-6);
const campaignSubject = `V17 campaign ${stamp}`;
let user = null;
let order = null;
let product = null;
let originalStock = null;
let couponId = null;
let contactId = null;
let subscriberId = null;

try {
  const health = await call('/api/health');
  check('health reports version 1.7', health.status === 200 &&
    String(health.data.version).startsWith(appVersion()), health.data && health.data.version);

  let r = await call('/api/auth/register', {
    method: 'POST', body: { name: 'V17 Tester', email, password: 'V17Pass123!' }
  });
  check('test customer registered', r.status === 200 && !!r.data.token, JSON.stringify(r.data).slice(0, 160));
  user = { ...r.data.user, token: r.data.token };

  const products = (await call('/api/products?pageSize=60')).data.items;
  product = products.find(p => p.stock > 3 && p.price < 50) || products.find(p => p.stock > 1) || products[0];
  originalStock = product.stock;
  check('catalog has a product to test with', !!product);

  // ── Profile editing ────────────────────────────────────────────────────
  r = await call('/api/auth/me', {
    method: 'PUT', token: user.token, body: { email: 'admin@example.com' }
  });
  check('profile rejects an email in use', r.status === 409, String(r.status));
  r = await call('/api/auth/me', {
    method: 'PUT', token: user.token, body: { email: 'not-an-email' }
  });
  check('profile rejects an invalid email', r.status === 400, String(r.status));
  r = await call('/api/auth/me', {
    method: 'PUT', token: user.token, body: { name: 'V17 Renamed', email: email2 }
  });
  check('profile updates the email', r.status === 200 && r.data.email === email2,
    JSON.stringify(r.data).slice(0, 160));
  r = await call('/api/auth/login', {
    method: 'POST', body: { email, password: 'V17Pass123!' }
  });
  check('old email can no longer sign in', r.status === 401, String(r.status));
  r = await call('/api/auth/login', {
    method: 'POST', body: { email: email2, password: 'V17Pass123!' }
  });
  check('new email signs in', r.status === 200 && !!r.data.token);
  user.token = r.data.token;

  // ── Password change ─────────────────────────────────────────────────────
  r = await call('/api/auth/change-password', {
    method: 'POST', token: user.token, body: { currentPassword: 'wrong', newPassword: 'V17NewPass123!' }
  });
  check('password change checks the current password', r.status === 400, String(r.status));
  r = await call('/api/auth/change-password', {
    method: 'POST', token: user.token, body: { currentPassword: 'V17Pass123!', newPassword: 'short' }
  });
  check('password change enforces a minimum length', r.status === 400, String(r.status));
  r = await call('/api/auth/change-password', {
    method: 'POST', token: user.token, body: { currentPassword: 'V17Pass123!', newPassword: 'V17Pass123!' }
  });
  check('password change rejects reusing the same password', r.status === 400, String(r.status));
  r = await call('/api/auth/change-password', {
    method: 'POST', token: user.token, body: { currentPassword: 'V17Pass123!', newPassword: 'V17NewPass123!' }
  });
  check('password can be changed', r.status === 200 && r.data.updated === true, String(r.status));
  r = await call('/api/auth/login', {
    method: 'POST', body: { email: email2, password: 'V17Pass123!' }
  });
  check('old password no longer works', r.status === 401, String(r.status));
  r = await call('/api/auth/login', {
    method: 'POST', body: { email: email2, password: 'V17NewPass123!' }
  });
  check('new password works', r.status === 200 && !!r.data.token);
  user.token = r.data.token;

  // ── Free shipping coupon ───────────────────────────────────────────────
  r = await call('/api/admin/coupons', {
    method: 'POST', token: admin.token,
    body: { code: couponCode, percent: 0, amount: 0, minSubtotal: 0, freeShipping: true, isActive: true }
  });
  check('free shipping coupon created', r.status === 200 && r.data.freeShipping === true,
    JSON.stringify(r.data).slice(0, 180));
  couponId = r.data?.id;

  r = await call('/api/cart/items', {
    method: 'POST', token: user.token, body: { productId: product.id, quantity: 1 }
  });
  check('product added to the cart', r.status === 200);
  r = await call('/api/checkout/quote', {
    method: 'POST', token: user.token, body: { couponCode: couponCode }
  });
  check('free shipping coupon is accepted', r.status === 200 && r.data.couponCode === couponCode,
    JSON.stringify(r.data));
  check('free shipping coupon removes the shipping fee', r.data.shipping === 0,
    JSON.stringify(r.data));

  // ── Checkout, reorder and invoice ──────────────────────────────────────
  r = await call('/api/checkout', {
    method: 'POST', token: user.token,
    body: {
      customerName: 'V17 Renamed', email: email2,
      address: '17 Upgrade Street', city: 'Testville', zip: '12345',
      phone: '+1 555 0170', country: 'US', note: 'Ring twice',
      paymentMethod: 'Card', couponCode: couponCode
    }
  });
  check('checkout records the free shipping coupon', r.status === 200 &&
    r.data.couponCode === couponCode && r.data.shipping === 0,
    JSON.stringify(r.data).slice(0, 200));
  order = r.data;
  check('checkout stores the delivery details', order.phone === '+1 555 0170' &&
    order.country === 'US' && order.customerNote === 'Ring twice');

  await call('/api/cart', { method: 'DELETE', token: user.token });
  r = await call('/api/orders/' + order.id + '/reorder', { method: 'POST', token: user.token });
  check('reorder adds the old items back', r.status === 200 && r.data.added >= 1,
    JSON.stringify(r.data).slice(0, 180));
  check('reorder returns the refreshed cart', r.data.cart.items.some(i => i.productId === product.id));
  await call('/api/cart', { method: 'DELETE', token: user.token });

  let invoice = await fetch(base + '/api/orders/' + order.id + '/invoice', {
    headers: { Authorization: 'Bearer ' + user.token }
  });
  let invoiceHtml = await invoice.text();
  check('customer can open the invoice', invoice.status === 200 &&
    (invoice.headers.get('content-type') || '').includes('text/html'));
  check('invoice contains the order, product and total', invoiceHtml.includes(order.number) &&
    invoiceHtml.includes(product.name) && invoiceHtml.includes('Total'));
  invoice = await fetch(base + '/api/orders/' + order.id + '/invoice', {
    headers: { Authorization: 'Bearer ' + admin.token }
  });
  check('admin can open any invoice', invoice.status === 200);
  invoice = await fetch(base + '/api/orders/' + order.id + '/invoice');
  check('invoices require the right session', invoice.status === 404, String(invoice.status));

  // ── Admin order filters and pagination ─────────────────────────────────
  r = await call('/api/admin/orders?paged=true&page=1&pageSize=25&search=' +
    encodeURIComponent(order.number), { token: admin.token });
  check('paged orders return a page object', r.status === 200 && Array.isArray(r.data.items) &&
    r.data.total >= 1 && r.data.page === 1 && r.data.pages >= 1,
    JSON.stringify(r.data).slice(0, 200));
  check('order search finds the order', r.data.items.some(o => o.id === order.id));
  check('order page reports revenue', r.data.revenue >= order.total);
  check('order page reports status counts', (r.data.statusCounts.Pending || r.data.statusCounts.pending || 0) >= 1,
    JSON.stringify(r.data.statusCounts));
  r = await call('/api/admin/orders?paged=true&status=Pending&search=' +
    encodeURIComponent(order.number), { token: admin.token });
  check('status filter matches pending orders', r.data.total === 1 && r.data.items[0].id === order.id);
  r = await call('/api/admin/orders?paged=true&status=Delivered&search=' +
    encodeURIComponent(order.number), { token: admin.token });
  check('status filter excludes other statuses', r.data.total === 0);
  const today = new Date().toISOString().slice(0, 10);
  r = await call('/api/admin/orders?paged=true&from=' + today + '&to=' + today +
    '&search=' + encodeURIComponent(order.number), { token: admin.token });
  check('date range filters orders', r.data.total === 1);
  r = await call('/api/admin/orders?paged=true&pageSize=5', { token: admin.token });
  check('page size is honoured', r.data.pageSize === 5 && r.data.items.length <= 5);
  r = await call('/api/admin/orders', { token: admin.token });
  check('legacy order endpoint still returns an array', r.status === 200 && Array.isArray(r.data));

  // ── Admin users filters and detail ─────────────────────────────────────
  r = await call('/api/admin/users?paged=true&search=' + encodeURIComponent(email2), { token: admin.token });
  check('paged users return a page object', r.status === 200 && Array.isArray(r.data.items) &&
    r.data.total === 1 && r.data.items[0].id === user.id, JSON.stringify(r.data).slice(0, 180));
  check('user page reports role counts', r.data.counts.admins >= 1 && r.data.counts.all >= 2);
  r = await call('/api/admin/users?paged=true&role=Customer&search=' +
    encodeURIComponent(email2), { token: admin.token });
  check('user role filter works', r.data.total === 1);
  r = await call('/api/admin/users?paged=true&role=Admin&search=' +
    encodeURIComponent(email2), { token: admin.token });
  check('user role filter excludes customers', r.data.total === 0);
  r = await call('/api/admin/users/' + user.id, { token: admin.token });
  check('admin user detail includes spend', r.status === 200 && r.data.ordersCount >= 1 &&
    r.data.totalSpent >= order.total, JSON.stringify(r.data).slice(0, 200));
  check('admin user detail includes orders', r.data.orders.some(o => o.id === order.id));
  check('admin user detail includes addresses array', Array.isArray(r.data.addresses));

  // ── Contact inbox reply ────────────────────────────────────────────────
  r = await call('/api/contact', {
    method: 'POST',
    body: {
      name: 'V17 Contact', email: contactEmail,
      subject: 'V17 support question', body: 'Could you check my upgrade order please?'
    }
  });
  check('contact form accepts a message', r.status === 200);
  r = await call('/api/admin/messages?status=unread&search=' + encodeURIComponent(contactEmail),
    { token: admin.token });
  const message = r.data.find(m => m.email === contactEmail);
  check('inbox lists the message', r.status === 200 && !!message);
  contactId = message?.id;
  r = await call('/api/admin/messages/' + contactId + '/reply', {
    method: 'POST', token: admin.token,
    body: { body: 'Thanks for reaching out — your order is on the way.' }
  });
  check('admin can reply from the inbox', r.status === 200 &&
    r.data.reply.includes('on the way') && !!r.data.repliedAt,
    JSON.stringify(r.data).slice(0, 200));
  check('replying marks the message as read', r.data.isRead === true);
  if (outboxDir) {
    const mail = await waitForEmail(t => t.includes(contactEmail) &&
      t.includes('your order is on the way'), 'contact reply');
    check('reply is emailed to the customer', !!mail);
  }
  r = await call('/api/admin/messages?status=unread&search=' + encodeURIComponent(contactEmail),
    { token: admin.token });
  check('replied messages leave the unread view', !r.data.some(m => m.id === contactId));

  // ── Newsletter campaign ────────────────────────────────────────────────
  r = await call('/api/newsletter', { method: 'POST', body: { email: newsletterEmail } });
  check('newsletter subscription works', r.status === 200);
  r = await call('/api/admin/newsletter', { token: admin.token });
  const subscriber = r.data.find(n => n.email === newsletterEmail);
  check('admin sees the subscriber', !!subscriber);
  subscriberId = subscriber?.id;
  r = await call('/api/admin/newsletter/campaign', {
    method: 'POST', token: admin.token,
    body: {
      subject: campaignSubject,
      body: 'This is the v1.7 campaign. New arrivals and free shipping offers are waiting for you.'
    }
  });
  check('campaign is sent to subscribers', r.status === 200 && r.data.sent >= 1,
    JSON.stringify(r.data));
  if (outboxDir) {
    const mail = await waitForEmail(t => t.includes(newsletterEmail) && t.includes(campaignSubject),
      'newsletter campaign');
    check('campaign email carries the subject', !!mail);
    check('campaign email carries an unsubscribe link', !!mail && mail.text.includes('unsubscribe.html?token='));
  }
  r = await call('/api/admin/newsletter/campaign', {
    method: 'POST', token: admin.token, body: { subject: 'x', body: 'short' }
  });
  check('campaign validates its content', r.status === 400, String(r.status));

  // ── Dashboard support metrics ──────────────────────────────────────────
  r = await call('/api/admin/summary?days=14', { token: admin.token });
  check('dashboard exposes support metrics', r.status === 200 &&
    typeof r.data.unreadMessages === 'number' &&
    typeof r.data.pendingAlerts === 'number' &&
    typeof r.data.pendingReviews === 'number' &&
    typeof r.data.avgOrderValue === 'number' &&
    typeof r.data.newUsers === 'number', JSON.stringify(r.data).slice(0, 240));
  check('average order value is positive', r.data.avgOrderValue > 0);

  // ── Static UI wiring ───────────────────────────────────────────────────
  const home = await (await fetch(base + '/index.html')).text();
  check('account panel exposes email editing', home.includes('id="user-email-input"'));
  check('account panel exposes password change', home.includes('id="password-form"'));
  const adminPage = await (await fetch(base + '/admin.html')).text();
  check('admin has order filters', adminPage.includes('id="order-search"') &&
    adminPage.includes('id="order-status"') && adminPage.includes('id="order-from"'));
  check('admin has order pagination', adminPage.includes('id="orders-pager"'));
  check('admin has user filters', adminPage.includes('id="user-search"') &&
    adminPage.includes('id="user-role"'));
  check('admin has a newsletter campaign form', adminPage.includes('id="campaign-subject"') &&
    adminPage.includes('id="campaign-send"'));

  // ── Admin UI in a real DOM ─────────────────────────────────────────────
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/Not implemented: (navigation|window\\.scrollTo)/.test(e.message)) errors.push(e.message); });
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
  doc.querySelector('[data-panel="orders"]').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await sleep(900);
  doc.getElementById('order-search').value = order.number;
  doc.getElementById('order-filter-apply').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await sleep(900);
  check('admin order search renders the matching row',
    doc.querySelectorAll('#orders-table tbody tr').length === 1 &&
    doc.getElementById('orders-table').textContent.includes(order.number),
    String(doc.querySelectorAll('#orders-table tbody tr').length));
  doc.querySelector('[data-panel="users"]').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await sleep(900);
  doc.getElementById('user-search').value = email2;
  doc.getElementById('user-filter-apply').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await sleep(900);
  check('admin user search renders the matching row',
    doc.querySelectorAll('#users-table tbody tr').length === 1 &&
    doc.getElementById('users-table').textContent.includes(email2));
  check('admin panel has no JS errors', errors.length === 0, errors.join(' | '));
  dom.window.close();
} finally {
  if (order) await call('/api/admin/orders/' + order.id, { method: 'DELETE', token: admin.token });
  if (couponId) await call('/api/admin/coupons/' + couponId, { method: 'DELETE', token: admin.token });
  if (contactId) await call('/api/admin/messages/' + contactId, { method: 'DELETE', token: admin.token });
  if (subscriberId) await call('/api/admin/newsletter/' + subscriberId, { method: 'DELETE', token: admin.token });
  if (user) {
    await call('/api/cart', { method: 'DELETE', token: user.token });
    await call('/api/admin/users/' + user.id, { method: 'DELETE', token: admin.token });
  }
  if (product && originalStock !== null && originalStock !== product.stock) {
    await call('/api/admin/products/' + product.id + '/stock', {
      method: 'PATCH', token: admin.token, body: { stock: originalStock }
    });
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
