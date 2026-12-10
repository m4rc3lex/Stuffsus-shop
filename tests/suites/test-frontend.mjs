import { JSDOM, VirtualConsole } from 'jsdom';

const base = process.env.TEST_BASE || 'http://localhost:5080';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const login = async (email, password) => {
  const res = await fetch(base + '/api/auth/login', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({email, password})
  });
  return res.json();
};
const user = await login('demo@example.com', 'Demo1234!');
await fetch(base + '/api/cart', { method: 'DELETE', headers: { Authorization: 'Bearer ' + user.token } });
await fetch(base + '/api/wishlist', { method: 'DELETE', headers: { Authorization: 'Bearer ' + user.token } });
const admin = await login('admin@example.com', 'Admin123!');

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
      window.localStorage.setItem('stuffsus_token', session.token);
      window.localStorage.setItem('stuffsus_user', JSON.stringify(session.user));
      window.localStorage.setItem('stuffsus_cart_id', 'jsdom-cart-' + Math.random());
      window.HTMLElement.prototype.scrollIntoView = function () {};
      window.scrollTo = function () {};
    }
  });
  await sleep(2500);
  return {dom, doc: dom.window.document, win: dom.window, errors};
}

let pass = 0, fail = 0;
const check = (name, cond, extra='') => {
  if (cond) { pass++; console.log('OK  ' + name); }
  else { fail++; console.log('FAIL ' + name + ' ' + extra); }
};

// Storefront
let {doc, win, errors, dom} = await load('/index.html', user);
check('store: no JS errors', errors.length === 0, errors.join(' | '));
check('store: 9 product cards', doc.querySelectorAll('#shop-products .shop__card').length === 9,
  String(doc.querySelectorAll('#shop-products .shop__card').length));
check('store: categories rendered', doc.querySelectorAll('#category-list [data-category]').length === 7);
check('store: pager rendered', doc.querySelectorAll('#pager-numbers .pager__number').length >= 3);
check('store: featured rendered', doc.querySelectorAll('#explore-products .shop__card').length === 6);
check('store: site tagline loaded', doc.getElementById('site-tagline').textContent === 'Give All You Need');
check('store: prices formatted', doc.querySelector('.card__price').textContent.startsWith('$'));
check('store: user name shown', doc.getElementById('user-name-display').textContent === 'Demo Customer');

// Search via API
const firstProductName = doc.querySelector('#shop-products .shop__card').dataset.name;
doc.getElementById('main-search').value = firstProductName;
doc.getElementById('search-form').dispatchEvent(new win.Event('submit', {bubbles:true, cancelable:true}));
await sleep(800);
check('store: search filters', doc.querySelectorAll('#shop-products .shop__card').length >= 1,
  String(doc.querySelectorAll('#shop-products .shop__card').length));

// Add to cart + drawer
doc.getElementById('main-search').value = '';
doc.getElementById('search-form').dispatchEvent(new win.Event('submit', {bubbles:true, cancelable:true}));
await sleep(800);
const addBtn = doc.querySelector('#shop-products .card__add-btn');
addBtn.click();
await sleep(700);
check('store: badge updates', doc.getElementById('cart-badge').textContent === '1',
  doc.getElementById('cart-badge').textContent);
check('store: cart item rendered', doc.querySelectorAll('#cart-body .cart-item').length === 1);
doc.getElementById('cart-checkout').click();
check('store: checkout modal opens', doc.getElementById('checkout-modal').classList.contains('ss-modal--open'));
dom.window.close();

// Admin
({doc, win, errors, dom} = await load('/admin.html', admin));
check('admin: no JS errors', errors.length === 0, errors.join(' | '));
check('admin: app visible', doc.getElementById('adm-app').hidden === false);
check('admin: dashboard cards', doc.querySelectorAll('#dash-cards .adm-card').length >= 8);
check('admin: recent orders area', doc.querySelectorAll('#dash-orders table').length === 1 || !!doc.querySelector('#dash-orders .adm-empty'));
doc.querySelector('[data-panel="products"]').click();
await sleep(800);
check('admin: products table', doc.querySelectorAll('#products-table tbody tr').length >= 1,
  String(doc.querySelectorAll('#products-table tbody tr').length));
doc.querySelector('[data-panel="categories"]').click();
await sleep(600);
check('admin: categories table', doc.querySelectorAll('#categories-table tbody tr').length === 6);
doc.querySelector('[data-panel="orders"]').click();
await sleep(600);
check('admin: orders table', doc.querySelectorAll('#orders-table tbody tr').length >= 1 || !!doc.querySelector('#orders-table .adm-empty'));
doc.getElementById('product-new').click();
check('admin: product modal', doc.getElementById('adm-modal').classList.contains('adm-modal--open') && !!doc.getElementById('adm-modal-form').elements.name);
dom.window.close();

// Login page
({doc, win, errors, dom} = await load('/login.html', {token:'', user:null}));
check('login: no JS errors', errors.length === 0, errors.join(' | '));
check('login: forms present', !!doc.getElementById('btn-login') && !!doc.getElementById('btn-register'));
dom.window.close();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
