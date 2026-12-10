import assert from 'node:assert/strict';
import { appVersion } from '../lib/version.mjs';

const base = process.env.TEST_BASE || 'http://localhost:5080';
const version = appVersion();
const stamp = Date.now();
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('OK  ' + name); }
  else { fail++; console.log('FAIL ' + name + ' ' + extra); }
};

async function call(path, opts = {}) {
  const headers = {};
  if (opts.token) headers.Authorization = 'Bearer ' + opts.token;
  if (opts.cart) headers['X-Cart-Id'] = opts.cart;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch { /* binary or empty */ }
  return { status: res.status, data, headers: res.headers, res };
}

const login = await call('/api/auth/login', {
  method: 'POST',
  body: { email: 'admin@example.com', password: 'Admin123!' }
});
const admin = login.data.token;
check('admin login', login.status === 200 && !!admin);

// ── Health & security headers ───────────────────────────────────────────────
let r = await call('/api/health');
check('health ok', r.status === 200 && r.data.status === 'ok' && r.data.database === true, JSON.stringify(r.data));
check('health version matches csproj', String(r.data.version).startsWith(version), r.data.version + ' vs ' + version);
check('health uptime is process uptime', r.data.uptimeSeconds >= 0 && r.data.uptimeSeconds < 86400, String(r.data.uptimeSeconds));

r = await call('/index.html');
check('security: nosniff', r.headers.get('x-content-type-options') === 'nosniff');
check('security: frame options', r.headers.get('x-frame-options') === 'SAMEORIGIN');
check('security: referrer policy', (r.headers.get('referrer-policy') || '').includes('strict-origin'));
check('security: CSP present', (r.headers.get('content-security-policy') || '').includes("default-src 'self'"),
  r.headers.get('content-security-policy') || '');
check('security: permissions policy', (r.headers.get('permissions-policy') || '').includes('camera=()'));

// CORS must not echo untrusted origins.
let cors = await fetch(base + '/api/products', { headers: { Origin: 'https://evil.example' } });
check('cors: untrusted origin rejected', !cors.headers.get('access-control-allow-origin'),
  cors.headers.get('access-control-allow-origin') || 'none');
cors = await fetch(base + '/api/products', { headers: { Origin: base } });
check('cors: trusted origin allowed',
  cors.headers.get('access-control-allow-origin') === base,
  cors.headers.get('access-control-allow-origin') || 'none');

// ── Static pages / PWA ──────────────────────────────────────────────────────
r = await call('/this-page-does-not-exist');
check('404 page returns html', r.status === 404 && (r.headers.get('content-type') || '').includes('text/html'));

r = await call('/manifest.webmanifest');
check('manifest served', r.status === 200 && r.data?.short_name === 'Stuffsus');
check('manifest icons', Array.isArray(r.data?.icons) && r.data.icons.length >= 2);

r = await call('/sw.js');
check('service worker served', r.status === 200, String(r.status));
r = await call('/img/favicon.svg');
check('favicon served', r.status === 200 && (r.headers.get('content-type') || '').includes('svg'));
r = await call('/img/icon-192.png');
check('192 icon served', r.status === 200 && (r.headers.get('content-type') || '').includes('png'));

let seo = await fetch(base + '/robots.txt');
let seoText = await seo.text();
check('robots.txt served', seo.status === 200 && (seo.headers.get('content-type') || '').includes('text/plain'));
check('robots blocks admin/api', seoText.includes('Disallow: /admin.html') && seoText.includes('Disallow: /api/'));
check('robots references sitemap', seoText.includes('Sitemap: ' + base + '/sitemap.xml'));

seo = await fetch(base + '/sitemap.xml');
seoText = await seo.text();
check('sitemap served', seo.status === 200 && (seo.headers.get('content-type') || '').includes('xml'));
check('sitemap has urlset + home', seoText.includes('<urlset') && seoText.includes('<loc>' + base + '/</loc>'));
check('sitemap lists categories', seoText.includes('?category=') && seoText.includes('<priority>0.8</priority>'));

const indexRes = await fetch(base + '/index.html');
const indexHtml = await indexRes.text();
check('index has PWA + social meta', indexHtml.includes('rel="manifest"') &&
  indexHtml.includes('property="og:title"') && indexHtml.includes('name="theme-color"'));
check('index has JSON-LD', indexHtml.includes('application/ld+json') && indexHtml.includes('SearchAction'));
check('index has skip link', indexHtml.includes('class="skip-link"'));

// ── Dashboard ───────────────────────────────────────────────────────────────
r = await call('/api/admin/summary?days=7', { token: admin });
check('dashboard clamps/reports days', r.status === 200 && r.data.days === 7, JSON.stringify(r.data).slice(0, 120));
check('dashboard sales series', Array.isArray(r.data.salesByDay) && r.data.salesByDay.length === 7);
check('dashboard sales point shape',
  r.data.salesByDay.every(p => typeof p.date === 'string' && typeof p.revenue === 'number' && typeof p.orders === 'number'));
check('dashboard status chart', Array.isArray(r.data.ordersByStatus) && r.data.ordersByStatus.length === 5 &&
  r.data.ordersByStatus.some(s => s.status === 'Cancelled'));
check('dashboard top products', Array.isArray(r.data.topProducts));
check('dashboard low stock count', typeof r.data.lowStockCount === 'number');

// ── CSV exports ─────────────────────────────────────────────────────────────
for (const type of ['products', 'orders', 'users', 'subscribers']) {
  const res = await fetch(base + '/api/admin/export/' + type, { headers: { Authorization: 'Bearer ' + admin } });
  const bytes = new Uint8Array(await res.arrayBuffer());
  const text = new TextDecoder().decode(bytes);
  check('csv ' + type + ' served', res.status === 200 &&
    (res.headers.get('content-type') || '').includes('text/csv'), String(res.status));
  check('csv ' + type + ' has BOM + header', bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF && text.split('\n')[0].includes(','));
  check('csv ' + type + ' filename', (res.headers.get('content-disposition') || '').includes('stuffsus-' + type));
}
r = await call('/api/admin/export/nope', { token: admin });
check('csv unknown type rejected', r.status === 404);
r = await call('/api/admin/export/products');
check('csv requires admin', r.status === 403);

// ── Audit trail ─────────────────────────────────────────────────────────────
const beforeAudit = (await call('/api/admin/audit?limit=500', { token: admin })).data.length;
r = await call('/api/admin/categories', {
  method: 'POST', token: admin,
  body: { name: 'Audit Cat ' + stamp, icon: 'file.svg', sortOrder: 99, isActive: true }
});
const auditCat = r.data;
check('audit category created', r.status === 200 && auditCat.id > 0);
await call('/api/admin/categories/' + auditCat.id, { method: 'DELETE', token: admin });

r = await call('/api/admin/audit?limit=50&entity=category&actor=admin@example.com', { token: admin });
check('audit filter by entity+actor', r.status === 200 && r.data.length >= 2 &&
  r.data.every(a => a.entity === 'category' && a.actor.includes('admin')), JSON.stringify(r.data).slice(0, 160));
check('audit records create and delete',
  r.data.some(a => a.action === 'create') && r.data.some(a => a.action === 'delete'));
const afterAudit = (await call('/api/admin/audit?limit=500', { token: admin })).data.length;
check('audit log grows', afterAudit >= beforeAudit + 2, beforeAudit + ' -> ' + afterAudit);

// Product lifecycle is audited too.
const cats = (await call('/api/categories')).data;
r = await call('/api/admin/products', {
  method: 'POST', token: admin,
  body: {
    name: 'Audit Product ' + stamp, description: 'audit', price: 12.5,
    categoryId: cats[0].id, rating: 4, reviewCount: 0, stock: 5,
    image: '/img/product1.png', isActive: true, featured: false
  }
});
const auditProduct = r.data;
check('audit product created', r.status === 200 && auditProduct.id > 0);
await call('/api/admin/products/' + auditProduct.id, {
  method: 'PUT', token: admin,
  body: {
    name: 'Audit Product ' + stamp + ' v2', description: 'audit', price: 13.5,
    categoryId: cats[0].id, rating: 4, reviewCount: 0, stock: 2,
    image: '/img/product1.png', isActive: true, featured: false
  }
});
await call('/api/admin/products/' + auditProduct.id, { method: 'DELETE', token: admin });
r = await call('/api/admin/audit?limit=50&entity=product', { token: admin });
check('audit product lifecycle', r.data.some(a => a.entityId === String(auditProduct.id) && a.action === 'create') &&
  r.data.some(a => a.entityId === String(auditProduct.id) && a.action === 'update') &&
  r.data.some(a => a.entityId === String(auditProduct.id) && a.action === 'delete'),
  JSON.stringify(r.data.filter(a => a.entityId === String(auditProduct.id))).slice(0, 300));

// ── Newsletter bulk delete ──────────────────────────────────────────────────
const subs = [];
for (const suffix of ['a', 'b']) {
  const email = `bulk-${suffix}-${stamp}@test.com`;
  await call('/api/newsletter', { method: 'POST', body: { email } });
  subs.push(email);
}
let list = (await call('/api/admin/newsletter', { token: admin })).data;
const subIds = list.filter(s => subs.includes(s.email)).map(s => s.id);
check('newsletter test subscribers created', subIds.length === 2, JSON.stringify(list.filter(s => subs.includes(s.email))));
r = await call('/api/admin/newsletter/bulk-delete', { method: 'POST', token: admin, body: { ids: subIds } });
check('newsletter bulk delete', r.status === 200 && r.data.deleted === 2, JSON.stringify(r.data));
list = (await call('/api/admin/newsletter', { token: admin })).data;
check('newsletter subscribers removed', !list.some(s => subs.includes(s.email)));
r = await call('/api/admin/audit?limit=50&entity=newsletter', { token: admin });
check('newsletter bulk delete audited', r.data.some(a => a.action === 'bulk-delete' && a.details.includes('2 suscriptores')),
  JSON.stringify(r.data).slice(0, 200));

// ── Users bulk actions ──────────────────────────────────────────────────────
const userIds = [];
for (const suffix of ['a', 'b']) {
  r = await call('/api/admin/users', {
    method: 'POST', token: admin,
    body: { name: 'Bulk User ' + suffix, email: `bulkuser-${suffix}-${stamp}@test.com`, password: 'Bulk1234!' }
  });
  check('bulk test user created ' + suffix, r.status === 200 && r.data.id > 0, JSON.stringify(r.data));
  userIds.push(r.data.id);
}
r = await call('/api/admin/users/bulk-active', { method: 'POST', token: admin, body: { ids: userIds, status: 'inactive' } });
check('users bulk disable', r.status === 200 && r.data.updated === 2, JSON.stringify(r.data));
let users = (await call('/api/admin/users', { token: admin })).data;
check('users actually disabled', userIds.every(id => users.find(u => u.id === id)?.isActive === false));
r = await call('/api/admin/users/bulk-active', { method: 'POST', token: admin, body: { ids: userIds, status: 'active' } });
check('users bulk enable', r.status === 200 && r.data.updated === 2, JSON.stringify(r.data));
r = await call('/api/admin/users/bulk-delete', { method: 'POST', token: admin, body: { ids: userIds } });
check('users bulk delete', r.status === 200 && r.data.deleted === 2, JSON.stringify(r.data));
users = (await call('/api/admin/users', { token: admin })).data;
check('bulk users gone', !users.some(u => userIds.includes(u.id)));

// ── Orders bulk status / delete with stock restoration ──────────────────────
const products = (await call('/api/products?pageSize=100')).data.items;
const product = products.find(p => p.stock >= 3 && p.isActive);
check('order product available', !!product);
const stockBefore = product.stock;
const cart = 'bulkorder-' + stamp;
await call('/api/cart/items', { method: 'POST', cart, body: { productId: product.id, quantity: 2 } });
r = await call('/api/checkout', {
  method: 'POST', cart,
  body: {
    customerName: 'Bulk Order Buyer', email: `bulkorder-${stamp}@test.com`, address: 'Street 9',
    city: 'Madrid', zip: '28001', paymentMethod: 'Card'
  }
});
check('bulk order created', r.status === 200 && r.data.id > 0, JSON.stringify(r.data).slice(0, 160));
const orderId = r.data.id;
let prod = (await call('/api/admin/products', { token: admin })).data.find(p => p.id === product.id);
const stockAfterOrder = prod.stock;
check('checkout takes stock', stockAfterOrder === stockBefore - 2, stockAfterOrder + ' vs ' + (stockBefore - 2));
r = await call('/api/admin/orders/bulk-status', { method: 'POST', token: admin, body: { ids: [orderId], status: 'Cancelled' } });
check('orders bulk cancel', r.status === 200 && r.data.updated === 1, JSON.stringify(r.data));
prod = (await call('/api/admin/products', { token: admin })).data.find(p => p.id === product.id);
check('cancel restores stock', prod.stock === stockBefore, prod.stock + ' vs ' + stockBefore);
r = await call('/api/admin/orders/bulk-status', { method: 'POST', token: admin, body: { ids: [orderId], status: 'Paid' } });
check('orders bulk status', r.status === 200 && r.data.updated === 1, JSON.stringify(r.data));
prod = (await call('/api/admin/products', { token: admin })).data.find(p => p.id === product.id);
check('uncancel takes stock again', prod.stock === stockAfterOrder, prod.stock + ' vs ' + stockAfterOrder);
r = await call('/api/admin/orders/bulk-delete', { method: 'POST', token: admin, body: { ids: [orderId] } });
check('orders bulk delete', r.status === 200 && r.data.deleted === 1, JSON.stringify(r.data));

// ── Backup & restore guards ─────────────────────────────────────────────────
let backupRes = await fetch(base + '/api/admin/backup', {
  headers: { Authorization: 'Bearer ' + admin }
});
const backupBytes = new Uint8Array(await backupRes.arrayBuffer());
check('backup downloads sqlite', backupRes.status === 200 &&
  new TextDecoder().decode(backupBytes.slice(0, 15)) === 'SQLite format 3', String(backupRes.status));
check('backup filename header', (backupRes.headers.get('content-disposition') || '').includes('.db'),
  backupRes.headers.get('content-disposition') || '');
r = await call('/api/admin/restore', { method: 'POST', token: admin });
check('restore requires confirmation', r.status === 400);

const form = new FormData();
form.append('file', new Blob([new TextEncoder().encode('not a database')]), 'bad.db');
let res = await fetch(base + '/api/admin/restore?confirm=RESTORE', {
  method: 'POST', headers: { Authorization: 'Bearer ' + admin }, body: form
});
let data = null;
try { data = await res.json(); } catch { /* ignore */ }
check('restore rejects invalid file', res.status === 400, JSON.stringify(data));

// ── Magic-number upload validation ──────────────────────────────────────────
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64');
form.append('file', new Blob([new TextEncoder().encode('plain text')]), 'picture.png');
res = await fetch(base + '/api/admin/upload', {
  method: 'POST', headers: { Authorization: 'Bearer ' + admin }, body: form
});
data = null;
try { data = await res.json(); } catch { /* ignore */ }
check('upload rejects fake png', res.status === 400, JSON.stringify(data));

const good = new FormData();
good.append('file', new Blob([png]), 'photo.txt');
res = await fetch(base + '/api/admin/upload', {
  method: 'POST', headers: { Authorization: 'Bearer ' + admin }, body: good
});
data = null;
try { data = await res.json(); } catch { /* ignore */ }
check('upload sniffs real png regardless of name', res.status === 200 && data.url.endsWith('.png'),
  JSON.stringify(data));
if (res.status === 200) {
  await call('/api/admin/upload/' + data.url.split('/').pop(), { method: 'DELETE', token: admin });
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
