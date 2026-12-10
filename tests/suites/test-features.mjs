const base = process.env.TEST_BASE || 'http://localhost:5080';
let pass = 0, fail = 0;
function check(name, cond, extra = '') {
  if (cond) { pass++; console.log('OK  ' + name); }
  else { fail++; console.log('FAIL ' + name + ' ' + extra); }
}
async function call(path, { method = 'GET', token, body, cart = 'features-cart' } = {}) {
  const headers = { 'X-Cart-Id': cart };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, {
    method, headers, body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data; try { data = await res.json(); } catch { /* empty */ }
  return { status: res.status, data };
}

const stamp = Date.now();
const admin = (await call('/api/auth/login', {
  method: 'POST', body: { email: 'admin@example.com', password: 'Admin123!' }
})).data.token;
check('admin login', !!admin);

// Fresh products so the test does not depend on seed ids.
const mkProduct = async (name, price) => (await call('/api/admin/products', {
  method: 'POST', token: admin,
  body: {
    name, description: 'feature test', price, categoryId: 1,
    image: 'img/product1.png', rating: 4.5, reviewCount: 1,
    stock: 20, isActive: true, featured: false
  }
})).data;
const p1 = await mkProduct('Feature Alpha ' + stamp, 20);
const p2 = await mkProduct('Feature Beta ' + stamp, 75);
check('test products created', p1.id && p2.id);

// ── Filters and sorting ───────────────────────────────────────────────────
let r = await call('/api/products?pageSize=100&search=' + encodeURIComponent('Feature Alpha ' + stamp));
check('search finds new product', r.status === 200 && r.data.total === 1, JSON.stringify(r.data).slice(0, 120));
r = await call('/api/products?pageSize=100&search=' + encodeURIComponent('Feature ') +
  '&minPrice=50&maxPrice=100&sort=price-asc');
check('price range filter', r.status === 200 && r.data.items.length >= 1 && r.data.items.every(p => p.price >= 50 && p.price <= 100),
  JSON.stringify(r.data).slice(0, 150));
r = await call('/api/products?pageSize=100&search=' + encodeURIComponent('Feature ') + '&sort=price-desc');
const featurePrices = r.data.items.map(p => p.price);
check('sort price desc', featurePrices.every((v, i) => i === 0 || featurePrices[i - 1] >= v), JSON.stringify(featurePrices));

// ── Quote / shipping / coupon ─────────────────────────────────────────────
const cart = 'feat-' + stamp;
await call('/api/cart/items', { method: 'POST', cart, body: { productId: p1.id, quantity: 1 } });
r = await call('/api/checkout/quote', { method: 'POST', cart, body: {} });
check('quote subtotal', r.status === 200 && r.data.subtotal === 20, JSON.stringify(r.data));
check('quote shipping below threshold', r.data.shipping > 0, JSON.stringify(r.data));
check('quote total adds shipping', Math.abs(r.data.total - (20 + r.data.shipping + r.data.tax)) < 0.001, JSON.stringify(r.data));

await call('/api/cart/items', { method: 'POST', cart, body: { productId: p2.id, quantity: 1 } });
r = await call('/api/checkout/quote', { method: 'POST', cart, body: {} });
check('quote free shipping over threshold', r.data.shipping === 0, JSON.stringify(r.data));

const code = 'T' + stamp.toString().slice(-8);
r = await call('/api/admin/coupons', {
  method: 'POST', token: admin,
  body: { code, percent: 10, amount: 0, minSubtotal: 0, isActive: true, maxUses: 0 }
});
check('admin creates coupon', r.status === 200 && r.data.code === code, JSON.stringify(r.data));
const couponId = r.data.id;

r = await call('/api/checkout/quote', { method: 'POST', cart, body: { couponCode: code.toLowerCase() } });
check('quote applies percent coupon', r.status === 200 && r.data.discount === 9.5 && r.data.couponCode === code,
  JSON.stringify(r.data));

r = await call('/api/checkout/quote', { method: 'POST', cart, body: { couponCode: 'NOPE' + stamp } });
check('quote rejects unknown coupon', r.data.discount === 0 && !!r.data.couponError, JSON.stringify(r.data));

// ── Tax from site settings ────────────────────────────────────────────────
const siteBefore = (await call('/api/site')).data;
r = await call('/api/admin/site', {
  method: 'PUT', token: admin,
  body: { freeShippingThreshold: 100, shippingFee: 7, taxRate: 0.1 }
});
check('site saves shipping/tax', r.status === 200 && r.data.shippingFee === 7 && r.data.taxRate === 0.1, JSON.stringify(r.data));
r = await call('/api/checkout/quote', { method: 'POST', cart, body: { couponCode: code } });
check('quote uses tax rate', Math.abs(r.data.tax - Math.round((95 - 9.5) * 0.1 * 100) / 100) < 0.001, JSON.stringify(r.data));
check('quote uses new shipping fee', r.data.shipping === 7, JSON.stringify(r.data));

// ── Checkout persists the breakdown ───────────────────────────────────────
r = await call('/api/checkout', {
  method: 'POST', cart,
  body: {
    customerName: 'Feature Buyer', email: 'feature@test.com', address: 'Street 1',
    city: 'Madrid', zip: '28001', paymentMethod: 'Card', couponCode: code
  }
});
check('checkout succeeds', r.status === 200 && r.data.number, JSON.stringify(r.data).slice(0, 160));
const order = r.data;
check('order stores subtotal', order.subtotal === 95, JSON.stringify(order));
check('order stores discount', order.discount === 9.5, JSON.stringify(order));
check('order stores shipping', order.shipping === 7, JSON.stringify(order));
check('order stores tax', Math.abs(order.tax - 8.55) < 0.001, JSON.stringify(order));
check('order coupon recorded', order.couponCode === code, JSON.stringify(order));

r = await call('/api/admin/coupons', { token: admin });
check('coupon usage incremented', r.data.find(c => c.id === couponId).usedCount === 1, JSON.stringify(r.data));

r = await call('/api/orders', { cart });
check('order history for cart', r.status === 200 && r.data.some(o => o.number === order.number && o.subtotal === 95), JSON.stringify(r.data).slice(0, 200));

// ── Wishlist ──────────────────────────────────────────────────────────────
const wishCart = 'wish-' + stamp;
r = await call('/api/wishlist/' + p1.id, { method: 'POST', cart: wishCart });
check('wishlist add', r.status === 200);
r = await call('/api/wishlist', { cart: wishCart });
check('wishlist lists product', r.status === 200 && r.data.some(p => p.id === p1.id), JSON.stringify(r.data).slice(0, 150));
r = await call('/api/wishlist/' + p1.id, { method: 'DELETE', cart: wishCart });
check('wishlist remove', r.status === 200);
r = await call('/api/wishlist', { cart: wishCart });
check('wishlist empty after remove', r.status === 200 && r.data.length === 0, JSON.stringify(r.data));

// ── Guest cart merge on login ─────────────────────────────────────────────
const mergeCart = 'merge-' + stamp;
await call('/api/cart/items', { method: 'POST', cart: mergeCart, body: { productId: p1.id, quantity: 2 } });
const demo = (await call('/api/auth/login', {
  method: 'POST', body: { email: 'demo@example.com', password: 'Demo1234!' }
})).data.token;
r = await call('/api/cart/merge', { method: 'POST', token: demo, cart: mergeCart });
check('cart merge responds', r.status === 200, JSON.stringify(r.data));
r = await call('/api/cart', { token: demo, cart: mergeCart });
check('merged cart has guest item', r.data.items.some(i => i.productId === p1.id && i.quantity >= 2), JSON.stringify(r.data));
r = await call('/api/cart', { cart: mergeCart });
check('guest cart emptied', r.data.count === 0, JSON.stringify(r.data));

// ── Restore site settings and clean up ────────────────────────────────────
await call('/api/admin/site', {
  method: 'PUT', token: admin,
  body: {
    freeShippingThreshold: siteBefore.freeShippingThreshold,
    shippingFee: siteBefore.shippingFee,
    taxRate: siteBefore.taxRate
  }
});
await call('/api/admin/orders/' + order.id, { method: 'DELETE', token: admin });
await call('/api/admin/coupons/' + couponId, { method: 'DELETE', token: admin });
await call('/api/admin/products/' + p1.id, { method: 'DELETE', token: admin });
await call('/api/admin/products/' + p2.id, { method: 'DELETE', token: admin });
r = await call('/api/admin/coupons', { token: admin });
check('coupon deleted', !r.data.some(c => c.id === couponId));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
