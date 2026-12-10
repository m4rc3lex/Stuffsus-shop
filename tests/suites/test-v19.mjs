/**
 * v1.9 suite: checkout concurrency, coupon limits, password policy,
 * login throttling, response compression and modal accessibility markup.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import http from 'node:http';

const base = process.env.TEST_BASE || 'http://localhost:5080';
const root = process.env.TEST_ROOT || join(process.cwd());
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('OK  ' + name); }
  else { fail++; console.log('FAIL  ' + name + ' ' + extra); }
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
  try { data = await res.json(); } catch { /* empty */ }
  return { status: res.status, data };
}

function gzipProbe(path) {
  return new Promise(resolve => {
    const url = new URL(base + path);
    const req = http.request({
      hostname: url.hostname, port: url.port, path: url.pathname + url.search,
      headers: { 'Accept-Encoding': 'gzip, br' }
    }, res => {
      res.resume();
      resolve({ status: res.statusCode, encoding: res.headers['content-encoding'] || '' });
    });
    req.on('error', () => resolve({ status: 0, encoding: '' }));
    req.end();
  });
}

const admin = (await call('/api/auth/login', {
  method: 'POST', body: { email: 'admin@example.com', password: 'Admin123!' }
})).data;
const stamp = Date.now();
const created = { users: [], products: [], coupons: [] };

try {
  // ── Password policy ────────────────────────────────────────────────────
  let r = await call('/api/auth/register', {
    method: 'POST', body: { name: 'Weak One', email: `v19-weak-${stamp}@test.local`, password: 'password' }
  });
  check('common password is rejected', r.status === 400, r.status);
  r = await call('/api/auth/register', {
    method: 'POST', body: { name: 'Short One', email: `v19-short-${stamp}@test.local`, password: 'Ab1!xyz' }
  });
  check('password shorter than 8 characters is rejected', r.status === 400, r.status);
  const strong = await call('/api/auth/register', {
    method: 'POST', body: { name: 'Strong One', email: `v19-strong-${stamp}@test.local`, password: 'Str0ngPass!23' }
  });
  check('strong password is accepted', strong.status === 200, strong.status);
  if (strong.data?.token) created.users.push(strong.data.token);

  // ── Login throttling per account ───────────────────────────────────────
  const throttleEmail = `v19-throttle-${stamp}@test.local`;
  const throttleUser = await call('/api/auth/register', {
    method: 'POST', body: { name: 'Throttle One', email: throttleEmail, password: 'Str0ngPass!23' }
  });
  if (throttleUser.data?.token) created.users.push(throttleUser.data.token);
  const statuses = [];
  for (let i = 0; i < 6; i++) {
    statuses.push((await call('/api/auth/login', {
      method: 'POST', body: { email: throttleEmail, password: 'wrong-pass' }
    })).status);
  }
  check('login failures are rate limited per account',
    statuses.slice(0, 5).every(s => s === 401) && statuses[5] === 429, statuses.join(','));
  const goodLogin = await call('/api/auth/login', {
    method: 'POST', body: { email: throttleEmail, password: 'Str0ngPass!23' }
  });
  check('locked account rejects the correct password too', goodLogin.status === 429, goodLogin.status);
  if (goodLogin.data?.token) created.users.push(goodLogin.data.token);

  // ── Product with a single unit for the race ────────────────────────────
  const categoryId = 1;
  const product = await call('/api/admin/products', {
    method: 'POST', token: admin.token,
    body: {
      name: `V19 race ${stamp}`, description: 'Concurrency fixture', price: 12.5,
      categoryId, stock: 1, isActive: true
    }
  });
  check('race fixture product created', product.status === 200 && product.data?.id > 0, product.status);
  const productId = product.data.id;
  created.products.push(productId);

  const cartA = `v19-cart-a-${stamp}`;
  const cartB = `v19-cart-b-${stamp}`;
  for (const cart of [cartA, cartB]) {
    r = await call('/api/cart/items', {
      method: 'POST', cart, body: { productId, quantity: 1 }
    });
    check('cart ' + cart.slice(-4) + ' has the fixture', r.status === 200, r.status);
  }

  const checkout = cart => call('/api/checkout', {
    method: 'POST', cart,
    body: {
      customerName: 'Race Buyer', email: `v19-${cart.slice(-1)}-${stamp}@test.local`,
      address: '1 Test Street', city: 'Test', zip: '0000', country: 'Test', paymentMethod: 'Card'
    }
  });
  const [first, second] = await Promise.all([checkout(cartA), checkout(cartB)]);
  const okCount = [first, second].filter(x => x.status === 200).length;
  const conflictCount = [first, second].filter(x => x.status === 409).length;
  check('concurrent checkouts for one unit: exactly one wins', okCount === 1 && conflictCount === 1,
    first.status + '/' + second.status);

  r = await call('/api/products/' + productId);
  check('stock never goes negative', r.data?.stock === 0, r.data?.stock);

  // ── Coupon race with MaxUses = 1 ───────────────────────────────────────
  const couponCode = 'V19C' + String(stamp).slice(-6);
  const coupon = await call('/api/admin/coupons', {
    method: 'POST', token: admin.token,
    body: { code: couponCode, percent: 0.1, amount: 0, minSubtotal: 0, isActive: true, maxUses: 1 }
  });
  check('coupon fixture created', coupon.status === 200, coupon.status);
  if (coupon.data?.id) created.coupons.push(coupon.data.id);

  const couponProduct = await call('/api/admin/products', {
    method: 'POST', token: admin.token,
    body: {
      name: `V19 coupon ${stamp}`, description: 'Coupon fixture', price: 20,
      categoryId, stock: 5, isActive: true
    }
  });
  check('coupon product created', couponProduct.status === 200, couponProduct.status);
  const couponProductId = couponProduct.data.id;
  created.products.push(couponProductId);

  const cartC = `v19-coupon-c-${stamp}`;
  const cartD = `v19-coupon-d-${stamp}`;
  for (const cart of [cartC, cartD]) {
    await call('/api/cart/items', { method: 'POST', cart, body: { productId: couponProductId, quantity: 1 } });
  }
  const couponCheckout = (cart, tag) => call('/api/checkout', {
    method: 'POST', cart,
    body: {
      customerName: 'Coupon Buyer', email: `v19-c-${tag}-${stamp}@test.local`,
      address: '2 Test Street', city: 'Test', zip: '0000', country: 'Test',
      paymentMethod: 'Card', couponCode
    }
  });
  const [c1, c2] = await Promise.all([couponCheckout(cartC, 'c'), couponCheckout(cartD, 'd')]);
  check('single-use coupon applied exactly once',
    [c1, c2].filter(x => x.status === 200).length === 1 &&
    [c1, c2].filter(x => x.status === 409).length === 1, c1.status + '/' + c2.status);

  const coupons = await call('/api/admin/coupons', { token: admin.token });
  const storedCoupon = (coupons.data || []).find(c => c.code === couponCode);
  check('coupon usage counter is 1', storedCoupon?.usedCount === 1, storedCoupon?.usedCount);

  r = await call('/api/products/' + couponProductId);
  check('failed coupon checkout restored the stock', r.data?.stock === 4, r.data?.stock);

  // ── Response compression ───────────────────────────────────────────────
  const compressed = await gzipProbe('/api/products?pageSize=5');
  check('JSON responses are compressed', compressed.status === 200 && /gzip|br/.test(compressed.encoding),
    compressed.status + ' ' + compressed.encoding);

  // ── Modal accessibility markup ─────────────────────────────────────────
  const indexHtml = readFileSync(join(root, 'wwwroot', 'index.html'), 'utf8');
  for (const id of ['checkout-modal', 'order-modal', 'return-modal']) {
    const match = indexHtml.match(new RegExp('<div class="ss-modal" id="' + id + '"[^>]*>'));
    check(id + ' is a labelled modal dialog',
      !!match && /role="dialog"/.test(match[0]) && /aria-modal="true"/.test(match[0]) &&
      /aria-labelledby=/.test(match[0]), match ? match[0] : 'missing');
  }
  const adminHtml = readFileSync(join(root, 'wwwroot', 'admin.html'), 'utf8');
  const adminModal = adminHtml.match(/<div class="adm-modal" id="adm-modal"[^>]*>/);
  check('admin modal is a labelled dialog',
    !!adminModal && /role="dialog"/.test(adminModal[0]) && /aria-modal="true"/.test(adminModal[0]),
    adminModal ? adminModal[0] : 'missing');
  const shopJs = readFileSync(join(root, 'wwwroot', 'js', 'shop.js'), 'utf8');
  check('modal focus trap is wired', /function openModal/.test(shopJs) && /e\.key !== 'Tab'/.test(shopJs));
} finally {
  for (const id of created.products) {
    await call('/api/admin/products/' + id, { method: 'DELETE', token: admin.token });
  }
  for (const id of created.coupons) {
    await call('/api/admin/coupons/' + id, { method: 'DELETE', token: admin.token });
  }
  for (const token of created.users) {
    await call('/api/auth/me', { method: 'DELETE', token, body: { password: 'Str0ngPass!23' } });
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
