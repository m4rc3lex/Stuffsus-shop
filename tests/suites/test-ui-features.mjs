import { JSDOM, VirtualConsole } from 'jsdom';

const base = process.env.TEST_BASE || 'http://localhost:5080';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const api = async (path, { method = 'GET', token, body, cart = 'ui-feat' } = {}) => {
  const headers = { 'X-Cart-Id': cart };
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, {
    method, headers, body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data; try { data = await res.json(); } catch { /* empty */ }
  return { status: res.status, data };
};
const login = async (email, password) =>
  (await api('/api/auth/login', { method: 'POST', body: { email, password } })).data;

const user = await login('demo@example.com', 'Demo1234!');
const admin = await login('admin@example.com', 'Admin123!');
const stamp = Date.now();
const code = 'UI' + stamp.toString().slice(-7);

let coupon = (await api('/api/admin/coupons', {
  method: 'POST', token: admin.token,
  body: { code, percent: 10, amount: 0, minSubtotal: 0, isActive: true, maxUses: 0 }
})).data;
const product = (await api('/api/admin/products', {
  method: 'POST', token: admin.token,
  body: {
    name: 'UI Feature Product ' + stamp, description: 'ui test', price: 30,
    categoryId: 1, image: 'img/product1.png', rating: 4.5, reviewCount: 1,
    stock: 10, isActive: true, featured: false
  }
})).data;

async function load(path, session) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push(e.message));
  vc.on('error', e => errors.push(String(e)));
  const dom = await JSDOM.fromURL(base + path, {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(window) {
      window.fetch = (url, opts) => fetch(new URL(url, base), opts);
      if (session.token) window.localStorage.setItem('stuffsus_token', session.token);
      if (session.user) window.localStorage.setItem('stuffsus_user', JSON.stringify(session.user));
      window.localStorage.setItem('stuffsus_cart_id', 'ui-' + Math.random());
      window.HTMLElement.prototype.scrollIntoView = function () {};
      window.scrollTo = function () {};
    }
  });
  await sleep(2500);
  return { dom, doc: dom.window.document, win: dom.window, errors };
}

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('OK  ' + name); }
  else { fail++; console.log('FAIL ' + name + ' ' + extra); }
};

// ── Storefront filters, wishlist and checkout ─────────────────────────────
let { doc, win, errors, dom } = await load('/index.html', user);
check('store: no JS errors', errors.length === 0, errors.join(' | '));

const sort = doc.getElementById('sort-select');
sort.value = 'price-asc';
sort.dispatchEvent(new win.Event('change', { bubbles: true }));
await sleep(900);
const sortedPrices = [...doc.querySelectorAll('#shop-products .shop__card')]
  .map(c => Number(c.dataset.price));
check('filters: sort ascending', sortedPrices.every((v, i) => i === 0 || sortedPrices[i - 1] <= v),
  JSON.stringify(sortedPrices));
check('filters: sort in URL', win.location.search.includes('sort=price-asc'), win.location.search);
check('filters: sort chip', [...doc.querySelectorAll('#filter-chips .ss-chip')]
  .some(c => c.textContent.includes('Orden')), doc.getElementById('filter-chips').textContent);

doc.getElementById('price-min').value = '50';
doc.getElementById('price-max').value = '100';
doc.getElementById('filter-apply').click();
await sleep(900);
const ranged = [...doc.querySelectorAll('#shop-products .shop__card')].map(c => Number(c.dataset.price));
check('filters: price range applied', ranged.length > 0 && ranged.every(p => p >= 50 && p <= 100),
  JSON.stringify(ranged));
check('filters: range chips', doc.getElementById('filter-chips').textContent.includes('Desde $50') &&
  doc.getElementById('filter-chips').textContent.includes('Hasta $100'), doc.getElementById('filter-chips').textContent);
check('filters: range in URL', win.location.search.includes('min=50') && win.location.search.includes('max=100'), win.location.search);

doc.getElementById('filter-reset').click();
await sleep(900);
check('filters: reset clears chips', doc.querySelectorAll('#filter-chips .ss-chip').length === 0,
  doc.getElementById('filter-chips').textContent);
check('filters: reset clears URL', !win.location.search.includes('min=') && !win.location.search.includes('max='), win.location.search);

// Wishlist
const heart = doc.querySelector('#shop-products .card__wish');
const wishedId = Number(heart.dataset.wishId);
heart.click();
await sleep(800);
check('wishlist: card active', doc.querySelector('[data-wish-id="' + wishedId + '"]').classList.contains('card__wish--active'));
check('wishlist: panel lists item', doc.querySelectorAll('#wishlist-list .ss-wish-row').length >= 1,
  doc.getElementById('wishlist-list').textContent);
doc.querySelector('[data-wish-id="' + wishedId + '"]').click();
await sleep(700);
check('wishlist: toggles off', !doc.querySelector('[data-wish-id="' + wishedId + '"]').classList.contains('card__wish--active'));

// Add the first visible product through the UI so local cart state is fresh.
const cartId = win.localStorage.getItem('stuffsus_cart_id');
doc.querySelector('#shop-products .card__add-btn').click();
await sleep(800);
doc.getElementById('nav-cart-btn').click();
await sleep(500);
check('checkout: cart drawer opens', doc.getElementById('cart-drawer').classList.contains('cart-drawer--open'),
  doc.getElementById('cart-drawer').className);
doc.getElementById('cart-checkout').click();
await sleep(1000);
check('checkout: modal opens', doc.getElementById('checkout-modal').classList.contains('ss-modal--open'));
check('checkout: breakdown rendered', doc.querySelectorAll('#checkout-breakdown .ss-breakdown__row').length >= 4,
  doc.getElementById('checkout-breakdown').textContent);
check('checkout: breakdown total', doc.getElementById('checkout-breakdown').textContent.includes('Total'));

doc.getElementById('coupon-code').value = code;
doc.getElementById('coupon-apply').click();
await sleep(900);
check('checkout: coupon applied', doc.getElementById('coupon-msg').textContent.includes(code),
  doc.getElementById('coupon-msg').textContent);
check('checkout: discount row', doc.getElementById('checkout-breakdown').textContent.includes('Descuento') || doc.getElementById('checkout-breakdown').textContent.includes('Discount'),
  doc.getElementById('checkout-breakdown').textContent);

const form = doc.getElementById('checkout-form');
form.elements.customerName.value = 'UI Buyer';
form.elements.email.value = 'uibuyer' + stamp + '@mail.com';
form.elements.address.value = 'UI Street 1';
form.elements.city.value = 'Madrid';
form.elements.zip.value = '28001';
form.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
await sleep(1500);
check('checkout: success visible', doc.getElementById('order-success').hidden === false,
  doc.getElementById('order-success-text').textContent);
check('checkout: total shown', doc.getElementById('order-success-text').textContent.includes('$'),
  doc.getElementById('order-success-text').textContent);

let history = (await api('/api/orders', { token: user.token, cart: cartId })).data;
const uiOrder = history.find(o => o.email.startsWith('uibuyer' + stamp));
check('orders: history contains order', !!uiOrder, JSON.stringify(history).slice(0, 150));
check('orders: history panel rendered', doc.querySelectorAll('#user-orders-list .ss-order-row').length >= 1,
  doc.getElementById('user-orders-list').textContent);
if (uiOrder) {
  doc.querySelector('#user-orders-list [data-order-id="' + uiOrder.id + '"]').click();
  await sleep(300);
  check('orders: detail modal opens', doc.getElementById('order-modal').classList.contains('ss-modal--open'));
  check('orders: detail has breakdown', doc.getElementById('order-modal-body').textContent.includes('Subtotal'),
    doc.getElementById('order-modal-body').textContent);
}
dom.window.close();

// ── Admin coupons and shipping settings ───────────────────────────────────
({ doc, win, errors, dom } = await load('/admin.html', admin));
check('admin: no JS errors', errors.length === 0, errors.join(' | '));
doc.querySelector('[data-panel="coupons"]').click();
await sleep(900);
check('admin: coupons panel active', doc.getElementById('panel-coupons').classList.contains('adm-panel--active'));
check('admin: coupon row visible', doc.getElementById('coupons-table').textContent.includes(code),
  doc.getElementById('coupons-table').textContent.slice(0, 100));
doc.getElementById('coupon-new').click();
check('admin: coupon modal opens', doc.getElementById('adm-modal').classList.contains('adm-modal--open') &&
  !!doc.getElementById('adm-modal-form').elements.code);
const modalForm = doc.getElementById('adm-modal-form');
const newCode = 'MODAL' + stamp.toString().slice(-6);
modalForm.elements.code.value = newCode;
modalForm.elements.percent.value = '15';
modalForm.elements.amount.value = '0';
modalForm.elements.minSubtotal.value = '10';
modalForm.elements.maxUses.value = '5';
modalForm.elements.isActive.checked = true;
modalForm.dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
await sleep(900);
check('admin: coupon created from modal', doc.getElementById('coupons-table').textContent.includes(newCode),
  doc.getElementById('coupons-table').textContent.slice(0, 120));

doc.querySelector('[data-panel="site"]').click();
await sleep(700);
check('admin: shipping fields present',
  !!doc.getElementById('site-form').elements.freeShippingThreshold &&
  !!doc.getElementById('site-form').elements.shippingFee &&
  !!doc.getElementById('site-form').elements.taxRate);
check('admin: tax shown as percent', String(doc.getElementById('site-form').elements.taxRate.value).length > 0,
  doc.getElementById('site-form').elements.taxRate.value);
dom.window.close();

// ── Clean up ───────────────────────────────────────────────────────────────
if (uiOrder) await api('/api/admin/orders/' + uiOrder.id, { method: 'DELETE', token: admin.token });
await api('/api/admin/coupons/' + coupon.id, { method: 'DELETE', token: admin.token });
const allCoupons = (await api('/api/admin/coupons', { token: admin.token })).data;
const modalCoupon = allCoupons.find(c => c.code === newCode);
if (modalCoupon) await api('/api/admin/coupons/' + modalCoupon.id, { method: 'DELETE', token: admin.token });
await api('/api/admin/products/' + product.id, { method: 'DELETE', token: admin.token });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
