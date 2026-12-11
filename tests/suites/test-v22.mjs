/**
 * v1.12 suite: guest orders become visible after signing in with the same email.
 */
const base = process.env.TEST_BASE || 'http://localhost:5080';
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
  try { data = await res.json(); } catch { /* empty */ }
  return { status: res.status, data };
}

const stamp = Date.now();
const guestId = 'v22-guest-' + stamp;
const email = `v22-${stamp}@test.local`;
const otherEmail = `v22-other-${stamp}@test.local`;
const address = {
  address: '22 Claim Street', city: 'Testville', zip: '12345',
  phone: '+1 555 0220', country: 'US', paymentMethod: 'Card'
};
let product = null;

try {
  const catalog = await call('/api/products?pageSize=1');
  product = catalog.data.items[0];
  check('catalog returns a product', !!product, JSON.stringify(catalog.data).slice(0, 120));

  // ── Guest places an order without an account ─────────────────────────────
  let r = await call('/api/cart/items', {
    method: 'POST', cart: guestId, body: { productId: product.id, quantity: 1 }
  });
  check('guest cart accepts the product', r.status === 200, JSON.stringify(r.data).slice(0, 120));

  r = await call('/api/checkout', {
    method: 'POST', cart: guestId,
    body: { customerName: 'V22 Guest', email, ...address }
  });
  check('guest checkout creates an order', r.status === 200 && !!r.data?.number,
    JSON.stringify(r.data).slice(0, 160));
  const guestOrder = r.data;

  // ── Sign up with the same email and merge the browser cart ──────────────
  r = await call('/api/auth/register', {
    method: 'POST', body: { name: 'V22 Customer', email, password: 'Str0ngPass!77' }
  });
  check('registration succeeds', r.status === 200 && !!r.data?.token, JSON.stringify(r.data).slice(0, 120));
  const user = r.data;

  r = await call('/api/cart/merge', { method: 'POST', token: user.token, cart: guestId });
  check('cart merge succeeds', r.status === 200, JSON.stringify(r.data).slice(0, 120));

  r = await call('/api/orders', { token: user.token });
  const orders = Array.isArray(r.data) ? r.data : [];
  check('account history includes the claimed guest order',
    orders.some(o => o.id === guestOrder.id), JSON.stringify(orders).slice(0, 200));

  // ── A different email must not claim someone else's guest order ─────────
  const otherGuest = 'v22-other-guest-' + stamp;
  await call('/api/cart/items', {
    method: 'POST', cart: otherGuest, body: { productId: product.id, quantity: 1 }
  });
  r = await call('/api/checkout', {
    method: 'POST', cart: otherGuest,
    body: { customerName: 'V22 Other', email: otherEmail, ...address }
  });
  check('second guest checkout creates an order', r.status === 200 && !!r.data?.number);
  const otherOrder = r.data;

  r = await call('/api/auth/register', {
    method: 'POST', body: { name: 'V22 Stranger', email: `v22-stranger-${stamp}@test.local`, password: 'Str0ngPass!77' }
  });
  const stranger = r.data;
  r = await call('/api/cart/merge', { method: 'POST', token: stranger.token, cart: otherGuest });
  check('merge for an unrelated account succeeds', r.status === 200);
  r = await call('/api/orders', { token: stranger.token });
  const strangerOrders = Array.isArray(r.data) ? r.data : [];
  check('unrelated account cannot see the guest order',
    !strangerOrders.some(o => o.id === otherOrder.id), JSON.stringify(strangerOrders).slice(0, 200));
} catch (err) {
  fail++;
  console.log('FAIL suite crashed: ' + (err && err.stack ? err.stack : err));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
