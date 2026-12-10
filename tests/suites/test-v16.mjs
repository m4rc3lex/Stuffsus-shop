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
const email = `v16-${stamp}@test.local`;
const contactEmail = `v16-contact-${stamp}@test.local`;
let user = null;
let order = null;
let addressId = null;
let contactId = null;
let alertId = null;
let product = null;
let originalStock = null;

try {
  const health = await call('/api/health');
  check('health reports version 1.6', health.status === 200 &&
    String(health.data.version).startsWith(appVersion()), health.data && health.data.version);

  let r = await call('/api/auth/register', {
    method: 'POST', body: { name: 'V16 Tester', email, password: 'V16Pass123!' }
  });
  check('test customer registered', r.status === 200 && !!r.data.token, JSON.stringify(r.data).slice(0, 140));
  user = { ...r.data.user, token: r.data.token };

  const products = (await call('/api/products?pageSize=60')).data.items;
  product = products.find(p => p.stock > 2) || products[0];
  originalStock = product.stock;
  check('catalog has a product to test with', !!product);

  // ── Saved addresses ─────────────────────────────────────────────────────
  r = await call('/api/addresses', {
    method: 'POST', token: user.token,
    body: {
      label: 'Home', recipient: 'V16 Tester', phone: '+1 555 0100',
      line1: '10 Address Ave', city: 'Testville', zip: '12345', country: 'US'
    }
  });
  check('address created', r.status === 200 && !!r.data.id && r.data.isDefault,
    JSON.stringify(r.data).slice(0, 160));
  addressId = r.data?.id;

  r = await call('/api/addresses', {
    method: 'POST', token: user.token,
    body: {
      label: 'Office', recipient: 'V16 Tester', phone: '+1 555 0101',
      line1: '20 Work Road', city: 'Testville', zip: '12345', country: 'US'
    }
  });
  const officeId = r.data?.id;
  check('second address created', r.status === 200 && !!officeId);

  r = await call('/api/addresses', { token: user.token });
  check('addresses list returns both', r.status === 200 && r.data.length === 2);
  check('first address stays default', r.data.find(a => a.id === addressId)?.isDefault === true);

  r = await call('/api/addresses/' + officeId, {
    method: 'PUT', token: user.token,
    body: {
      label: 'Office', recipient: 'V16 Tester', phone: '+1 555 0102',
      line1: '21 Work Road', city: 'Testville', zip: '12345', country: 'US'
    }
  });
  check('address can be edited', r.status === 200 && r.data.line1 === '21 Work Road');

  r = await call('/api/addresses/' + officeId + '/default', { method: 'POST', token: user.token });
  check('address can become default', r.status === 200 && r.data.isDefault === true);
  r = await call('/api/addresses', { token: user.token });
  check('only one address is default', r.data.filter(a => a.isDefault).length === 1);

  r = await call('/api/addresses/' + officeId, { method: 'DELETE', token: user.token });
  check('address can be deleted', r.status === 200);
  r = await call('/api/addresses', { token: user.token });
  check('deleting the default promotes another address',
    r.data.length === 1 && r.data[0].isDefault === true);

  r = await call('/api/addresses/999999', { method: 'DELETE', token: user.token });
  check('unknown addresses 404', r.status === 404, String(r.status));

  r = await call('/api/addresses', { method: 'GET' });
  check('addresses require a session', r.status === 401, String(r.status));

  // ── Checkout with delivery details and notes ────────────────────────────
  await call('/api/cart/items', {
    method: 'POST', token: user.token, body: { productId: product.id, quantity: 1 }
  });
  r = await call('/api/checkout', {
    method: 'POST', token: user.token,
    body: {
      customerName: 'V16 Tester', email,
      address: '10 Address Ave', city: 'Testville', zip: '12345',
      phone: '+1 555 0100', country: 'US', note: 'Leave at the front desk',
      paymentMethod: 'Card'
    }
  });
  check('checkout stores delivery details', r.status === 200 &&
    r.data.phone === '+1 555 0100' && r.data.country === 'US' &&
    r.data.customerNote === 'Leave at the front desk',
    JSON.stringify(r.data).slice(0, 180));
  order = r.data;
  check('new order starts a timeline', Array.isArray(order.events) && order.events.length === 1 &&
    order.events[0].status === 'Pending', JSON.stringify(order.events));

  r = await call('/api/orders', { token: user.token });
  const mine = r.data.find(o => o.id === order.id);
  check('customer order list includes the note', mine?.customerNote === 'Leave at the front desk');
  check('customer never sees the admin note', mine?.adminNote === '');

  // ── Admin order notes and timeline ──────────────────────────────────────
  r = await call('/api/admin/orders/' + order.id + '/notes', {
    method: 'PATCH', token: admin.token, body: { adminNote: 'Fragile — wrap twice' }
  });
  check('admin saves an internal note', r.status === 200 && r.data.adminNote === 'Fragile — wrap twice');

  r = await call('/api/admin/orders/' + order.id + '/tracking', {
    method: 'PATCH', token: admin.token,
    body: { carrier: 'UPS', trackingNumber: 'UP' + stamp }
  });
  check('tracking update works', r.status === 200 && r.data.trackingNumber === 'UP' + stamp);

  r = await call('/api/admin/orders/' + order.id + '/status', {
    method: 'PATCH', token: admin.token, body: { status: 'Paid' }
  });
  check('status change is recorded', r.status === 200 && r.data.status === 'Paid');

  r = await call('/api/admin/orders/' + order.id, { token: admin.token });
  check('order timeline has every step', r.data.events.length >= 3 &&
    r.data.events.some(e => e.status === 'Paid') &&
    r.data.events.some(e => e.note.includes('Seguimiento')),
    JSON.stringify(r.data.events).slice(0, 220));
  check('admin sees their internal note', r.data.adminNote === 'Fragile — wrap twice');

  r = await call('/api/admin/orders/' + order.id + '/notes', {
    method: 'PATCH', token: admin.token, body: { adminNote: 'x'.repeat(1200) }
  });
  check('overlong internal notes are rejected', r.status === 400, String(r.status));

  // ── Stock alerts ────────────────────────────────────────────────────────
  product = (await call('/api/products/' + product.id)).data;
  r = await call('/api/admin/products/' + product.id + '/stock', {
    method: 'PATCH', token: admin.token, body: { stock: 0 }
  });
  check('admin can mark a product out of stock', r.status === 200 && r.data.stock === 0);

  r = await call('/api/products/' + product.id + '/notify', {
    method: 'POST', body: { email: contactEmail }
  });
  check('stock alert accepted', r.status === 200, JSON.stringify(r.data));
  r = await call('/api/products/' + product.id + '/notify', {
    method: 'POST', body: { email: contactEmail }
  });
  check('duplicate stock alerts are idempotent', r.status === 200);

  r = await call('/api/admin/stock-notifications?status=pending', { token: admin.token });
  const pendingAlert = r.data.find(a => a.email === contactEmail && a.productId === product.id);
  check('admin sees the pending alert', r.status === 200 && !!pendingAlert,
    JSON.stringify(r.data).slice(0, 180));
  alertId = pendingAlert?.id;

  r = await call('/api/products/' + product.id + '/notify', {
    method: 'POST', body: { email: 'not-an-email' }
  });
  check('stock alerts validate the email', r.status === 400, String(r.status));

  r = await call('/api/admin/products/' + product.id + '/stock', {
    method: 'PATCH', token: admin.token, body: { stock: originalStock }
  });
  check('admin restores stock', r.status === 200 && r.data.stock === originalStock);
  if (outboxDir) {
    const restock = await waitForEmail(
      t => t.includes(contactEmail) && t.includes(product.name) && t.includes('vuelve a estar disponible'),
      'back in stock email');
    check('restocking emails waiting customers', !!restock);
  }
  r = await call('/api/admin/stock-notifications?status=notified', { token: admin.token });
  check('notified alerts move out of the pending list',
    r.data.some(a => a.email === contactEmail && a.notifiedAt));
  alertId = null;

  // ── Contact form and inbox ──────────────────────────────────────────────
  r = await call('/api/contact', {
    method: 'POST',
    body: {
      name: 'V16 Contact', email: contactEmail,
      subject: 'Question about order', body: 'Hello, where is my order? It has been a while.'
    }
  });
  check('contact form accepts a message', r.status === 200, JSON.stringify(r.data));
  if (outboxDir) {
    const mail = await waitForEmail(t => t.includes(contactEmail) && t.includes('Question about order'),
      'contact notification');
    check('contact form notifies the store', !!mail);
  }

  r = await call('/api/contact', {
    method: 'POST',
    body: {
      name: 'Bot', email: contactEmail, subject: 'Spam', body: 'This should be discarded.',
      website: 'https://spam.example'
    }
  });
  check('honeypot submissions are silently accepted', r.status === 200);

  r = await call('/api/admin/messages?status=unread', { token: admin.token });
  const message = r.data.find(m => m.email === contactEmail && m.subject === 'Question about order');
  check('admin inbox lists the new message', r.status === 200 && !!message,
    JSON.stringify(r.data).slice(0, 180));
  check('honeypot messages are not stored', !r.data.some(m => m.subject === 'Spam'));
  contactId = message?.id;

  r = await call('/api/admin/messages/' + contactId, {
    method: 'PATCH', token: admin.token, body: { isRead: true }
  });
  check('message can be marked as read', r.status === 200 && r.data.isRead === true);
  r = await call('/api/admin/messages?status=unread', { token: admin.token });
  check('read messages leave the unread view', !r.data.some(m => m.id === contactId));

  r = await call('/api/admin/messages/' + contactId, { token: admin.token, method: 'DELETE' });
  check('message can be deleted', r.status === 200);
  contactId = null;

  // ── Search suggestions ──────────────────────────────────────────────────
  const term = String(product.name).split(' ')[0];
  r = await call('/api/products/suggest?q=' + encodeURIComponent(term) + '&limit=5');
  check('search suggestions respond', r.status === 200 && Array.isArray(r.data));
  check('search suggestions never exceed the limit', r.data.length <= 5);
  check('search suggestions carry the fields the UI needs',
    r.data.every(p => p.id && p.name && p.slug && p.image && p.category !== undefined));
  r = await call('/api/products/suggest?q=a');
  check('short search terms return nothing', r.status === 200 && r.data.length === 0);

  // ── Account export and deletion ─────────────────────────────────────────
  r = await call('/api/account/export', { token: user.token });
  check('account export returns the profile', r.status === 200 && r.data.account.email === email);
  check('account export includes addresses and orders',
    Array.isArray(r.data.addresses) && r.data.addresses.length >= 1 &&
    r.data.orders.some(o => o.id === order.id));
  check('account export hides admin notes',
    r.data.orders.every(o => o.adminNote === ''));

  r = await call('/api/auth/me', { method: 'DELETE', token: user.token, body: { password: 'wrong' } });
  check('account deletion checks the password', r.status === 400, String(r.status));

  const late = (await call('/api/auth/register', {
    method: 'POST', body: { name: 'V16 Delete', email: 'v16-del-' + stamp + '@test.local', password: 'V16Pass123!' }
  })).data;
  r = await call('/api/auth/me', { method: 'DELETE', token: late.token, body: { password: 'V16Pass123!' } });
  check('account can be deleted', r.status === 200 && r.data.deleted === true);
  r = await call('/api/auth/me', { token: late.token });
  check('deleted accounts lose their session', r.status === 401, String(r.status));

  // ── Static pages and admin UI ───────────────────────────────────────────
  const contactPage = await fetch(base + '/contact.html');
  const contactHtml = await contactPage.text();
  check('contact page is served', contactPage.ok && contactHtml.includes('id="contact-form"'));
  const contactScript = await fetch(base + '/js/contact.js');
  check('contact script is served', contactScript.ok);

  const home = await (await fetch(base + '/')).text();
  check('storefront includes the search suggestion box', home.includes('id="search-suggest"'));
  check('checkout collects phone and country', home.includes('name="phone"') && home.includes('name="country"'));
  check('account panel includes addresses and privacy', home.includes('id="address-form"') &&
    home.includes('id="export-data-btn"') && home.includes('id="delete-account-btn"'));
  check('out-of-stock products can request an alert', home.includes('id="pd-notify-form"'));

  const adminPage = await (await fetch(base + '/admin.html')).text();
  check('admin has a contact inbox', adminPage.includes('id="panel-messages"'));
  check('admin has a stock alerts panel', adminPage.includes('id="panel-stockAlerts"'));
  check('admin order modal renders a timeline', adminPage.includes('adm-order-timeline'));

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
      w.confirm = function () { return true; };
    }
  });
  const doc = dom.window.document;
  const deadline = Date.now() + 10000;
  while (!doc.querySelector('#shop-products .shop__card') && Date.now() < deadline) await sleep(200);
  check('storefront renders with the v1.6 scripts', !!doc.querySelector('#shop-products .shop__card'));

  const search = doc.getElementById('main-search');
  search.value = 'usb';
  search.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  await sleep(900);
  check('typing shows product suggestions',
    !doc.getElementById('search-suggest').hidden &&
    doc.querySelectorAll('#search-suggest [data-suggest-id]').length > 0);

  doc.getElementById('nav-user-btn').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
  await sleep(900);
  check('account panel exposes saved addresses', !!doc.getElementById('address-add-btn') &&
    !!doc.getElementById('user-addresses-list'));
  check('account panel exposes privacy actions', !!doc.getElementById('export-data-btn') &&
    !!doc.getElementById('delete-account-btn'));
  check('checkout offers saved addresses', !!doc.getElementById('checkout-address-wrap'));
  check('storefront has no JS errors', errors.length === 0, errors.join(' | '));
  dom.window.close();
} finally {
  if (alertId) await call('/api/admin/stock-notifications/' + alertId, { method: 'DELETE', token: admin.token });
  if (contactId) await call('/api/admin/messages/' + contactId, { method: 'DELETE', token: admin.token });
  if (order) await call('/api/admin/orders/' + order.id, { method: 'DELETE', token: admin.token });
  if (addressId) await call('/api/addresses/' + addressId, { method: 'DELETE', token: user.token });
  if (user) await call('/api/admin/users/' + user.id, { method: 'DELETE', token: admin.token });
  if (product && originalStock !== null) {
    await call('/api/admin/products/' + product.id + '/stock', {
      method: 'PATCH', token: admin.token, body: { stock: originalStock }
    });
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
