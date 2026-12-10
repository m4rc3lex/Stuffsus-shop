import { JSDOM, VirtualConsole } from 'jsdom';
const base = process.env.TEST_BASE || 'http://localhost:5080';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const login = async (email, password) => {
  const r = await fetch(base + '/api/auth/login', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({email,password})});
  return r.json();
};
const user = await login('demo@example.com', 'Demo1234!');
const admin = await login('admin@example.com', 'Admin123!');
async function load(path, session) {
  const errors = []; const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/Not implemented: navigation/.test(e.message)) errors.push(e.message); });
  const dom = await JSDOM.fromURL(base + path, {
    runScripts:'dangerously', resources:'usable', pretendToBeVisual:true, virtualConsole:vc,
    beforeParse(w) {
      w.fetch = (url, opts) => fetch(new URL(url, base), opts);
      if (session.token) { w.localStorage.setItem('stuffsus_token', session.token); w.localStorage.setItem('stuffsus_user', JSON.stringify(session.user)); }
      w.localStorage.setItem('stuffsus_cart_id', 'jsdom2-' + Math.random());
      w.HTMLElement.prototype.scrollIntoView = function(){};
      w.scrollTo = function(){};
    }
  });
  await sleep(2200);
  return {dom, doc:dom.window.document, win:dom.window, errors};
}
let pass=0, fail=0;
const check=(n,c,x='')=>{ if(c){pass++;console.log('OK  '+n);} else {fail++;console.log('FAIL '+n+' '+x);} };

let {doc, win, errors, dom} = await load('/index.html', user);
check('no JS errors', errors.length===0, errors.join(' | '));
// pagination
doc.querySelector('#pager-numbers [data-p="2"]').click();
await sleep(800);
const firstCard = doc.querySelector('#shop-products .shop__card');
check('page 2 loads 9 products', doc.querySelectorAll('#shop-products .shop__card').length === 9,
  String(doc.querySelectorAll('#shop-products .shop__card').length));
// product detail
doc.querySelector('#shop-products .card__image-wrap').click();
await sleep(200);
check('detail opens', doc.getElementById('product-detail').classList.contains('product-detail--open'));
check('detail title', doc.getElementById('pd-title').textContent === firstCard.dataset.name,
  doc.getElementById('pd-title').textContent + ' vs ' + firstCard.dataset.name);
check('detail image valid', doc.getElementById('pd-main-img').getAttribute('src') === firstCard.dataset.image,
  doc.getElementById('pd-main-img').getAttribute('src'));
doc.getElementById('pd-close').click();
await sleep(400);
check('detail closes', !doc.getElementById('product-detail').classList.contains('product-detail--open'));
// currency
doc.getElementById('pref-curr-card').click();
doc.querySelector('#curr-picker [data-curr="EUR"]').click();
await sleep(100);
check('currency changes prices', doc.querySelector('.card__price').textContent.startsWith('€'), doc.querySelector('.card__price').textContent);
check('cart total currency', doc.getElementById('cart-total').textContent.startsWith('€'));
// theme
doc.getElementById('theme-row').click();
check('dark theme', doc.documentElement.getAttribute('data-theme') === 'dark');
// language
doc.getElementById('pref-lang-card').click();
doc.querySelector('#lang-picker [data-lang="es"]').click();
await sleep(100);
check('language changes buttons', doc.querySelector('.card__add-btn').textContent === 'Añadir al Carrito',
  doc.querySelector('.card__add-btn').textContent);
dom.window.close();

// Admin create product through modal
({doc, win, errors, dom} = await load('/admin.html', admin));
doc.querySelector('[data-panel="products"]').click();
await sleep(600);
doc.getElementById('product-new').click();
const form = doc.getElementById('adm-modal-form');
for (const [name, value] of Object.entries({name:'JSDOM Test Product', description:'Created from UI test', price:'9.99', image:'img/product1.png', rating:'4.5', reviewCount:'0', stock:'7'})) {
  if (form.elements[name]) form.elements[name].value = value;
}
form.dispatchEvent(new win.Event('submit', {bubbles:true, cancelable:true}));
await sleep(900);
check('admin creates product via modal', !doc.getElementById('adm-modal').classList.contains('adm-modal--open'));
const products = await (await fetch(base + '/api/admin/products', {headers:{Authorization:'Bearer '+admin.token}})).json();
const created = products.find(p => p.name === 'JSDOM Test Product');
check('created product persisted', !!created && created.price === 9.99);
if (created) await fetch(base + '/api/admin/products/' + created.id, {method:'DELETE', headers:{Authorization:'Bearer '+admin.token}});
check('admin no JS errors', errors.length===0, errors.join(' | '));
dom.window.close();

// Login flow
({doc, win, errors, dom} = await load('/login.html', {token:null,user:null}));
doc.getElementById('login-email').value = 'demo@example.com';
doc.getElementById('login-pass').value = 'Demo1234!';
doc.getElementById('btn-login').click();
await sleep(900);
check('login stores token', !!dom.window.localStorage.getItem('stuffsus_token'));
dom.window.close();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
