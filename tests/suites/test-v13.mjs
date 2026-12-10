import { JSDOM, VirtualConsole } from 'jsdom';
import { appVersion } from '../lib/version.mjs';

const base = process.env.TEST_BASE || 'http://localhost:5080';
const version = appVersion();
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
  try { data = await res.json(); } catch (e) { data = await res.text(); }
  return { status: res.status, data };
}

const login = async (email, password) => {
  const r = await fetch(base + '/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  return r.json();
};
const admin = await login('admin@example.com', 'Admin123!');
const demo = await login('demo@example.com', 'Demo1234!');
const stamp = Date.now();
let tempProductA = null, tempProductB = null, tempCategory = null;

try {
  // ── API: versión, tasas y slugs ─────────────────────────────────────────
  let r = await call('/api/health');
  check('health version matches csproj', r.status === 200 && String(r.data.version).startsWith(version), JSON.stringify(r.data));

  r = await call('/api/site');
  check('site exposes rates', r.status === 200 && r.data.rates &&
    ['usd', 'eur', 'gbp', 'jpy', 'cad', 'aud'].every(k => Number(r.data.rates[k]) > 0),
    JSON.stringify(r.data.rates));
  check('site USD rate is 1', Number(r.data.rates.usd) === 1);

  r = await call('/api/products?pageSize=60');
  const products = r.data.items;
  check('products have slugs', r.status === 200 && products.length > 0 &&
    products.every(p => typeof p.slug === 'string' && p.slug.length > 0),
    JSON.stringify(products.slice(0, 2)));
  check('product slugs are unique', new Set(products.map(p => p.slug)).size === products.length);

  const first = products[0];
  r = await call('/api/products/slug/' + encodeURIComponent(first.slug));
  check('product by slug', r.status === 200 && r.data.id === first.id, JSON.stringify(r.data).slice(0, 120));
  r = await call('/api/products/slug/does-not-exist-' + stamp);
  check('unknown slug 404', r.status === 404, String(r.status));

  r = await call('/api/categories');
  check('categories have covers', r.status === 200 && r.data.length >= 6 &&
    r.data.every(c => typeof c.image === 'string' && c.image.length > 0),
    JSON.stringify(r.data.slice(0, 2)));
  check('category covers are real images', r.data.some(c => /img\/product\d+\.png/.test(c.image)),
    r.data.map(c => c.image).join(','));

  // ── SEO: sitemap, robots y legal ────────────────────────────────────────
  let text = await (await fetch(base + '/sitemap.xml')).text();
  check('sitemap lists products by slug', text.includes('?product=' + encodeURIComponent(first.slug)));
  check('sitemap lists legal page', text.includes('/legal.html'));
  check('sitemap lists categories', text.includes('?category='));
  text = await (await fetch(base + '/robots.txt')).text();
  check('robots points at sitemap', /Sitemap:\s*http/i.test(text), text.slice(0, 120));

  for (const id of ['terms', 'privacy', 'returns', 'shipping', 'cookies', 'faq']) {
    const html = await (await fetch(base + '/legal.html')).text();
    check('legal section ' + id, html.includes('id="' + id + '"'));
  }
  const legalRes = await fetch(base + '/legal.html');
  check('legal page 200', legalRes.status === 200 && (legalRes.headers.get('content-type') || '').includes('text/html'));

  const manifest = await (await fetch(base + '/manifest.webmanifest')).json();
  check('manifest has icons', Array.isArray(manifest.icons) && manifest.icons.length >= 2);
  const sw = await (await fetch(base + '/sw.js')).text();
  check('service worker version matches csproj', sw.includes('stuffsus-v' + version));
  check('service worker caches legal page', sw.includes("'/legal.html'"));

  // ── Admin: productos con slug único ────────────────────────────────────
  const cats = (await call('/api/admin/categories', { token: admin.token })).data;
  const name = 'Slug Test ' + stamp;
  const productBody = {
    name, description: 'slug test', price: 9.5, categoryId: cats[0].id,
    image: 'img/product1.png', rating: 4, reviewCount: 0, stock: 4,
    isActive: true, featured: false
  };
  r = await call('/api/admin/products', { method: 'POST', token: admin.token, body: productBody });
  check('create product with slug', r.status === 200 && r.data.slug && r.data.slug.startsWith('slug-test-'),
    JSON.stringify(r.data).slice(0, 160));
  tempProductA = r.data;

  r = await call('/api/admin/products', { method: 'POST', token: admin.token, body: productBody });
  check('duplicate name gets unique slug', r.status === 200 && r.data.slug !== tempProductA.slug &&
    r.data.slug.endsWith('-2'), tempProductA.slug + ' / ' + r.data.slug);
  tempProductB = r.data;

  r = await call('/api/admin/products/' + tempProductA.id, {
    method: 'PUT', token: admin.token,
    body: { ...productBody, name: name + ' Renamed' }
  });
  check('rename regenerates slug', r.status === 200 && r.data.slug === 'slug-test-' + stamp + '-renamed',
    r.data.slug);
  check('slug endpoint resolves renamed product',
    (await call('/api/products/slug/' + r.data.slug)).data.id === tempProductA.id);

  // ── Admin: imagen de categoría ─────────────────────────────────────────
  r = await call('/api/admin/categories', {
    method: 'POST', token: admin.token,
    body: { name: 'Cat Test ' + stamp, icon: 'img/bag.svg', image: 'img/product3.png', sortOrder: 80, isActive: true }
  });
  check('create category with image', r.status === 200 && r.data.image === 'img/product3.png',
    JSON.stringify(r.data));
  tempCategory = r.data;
  r = await call('/api/admin/categories/' + tempCategory.id, {
    method: 'PUT', token: admin.token,
    body: { name: 'Cat Test ' + stamp, icon: 'img/bag.svg', image: 'img/product4.png', sortOrder: 80, isActive: true }
  });
  check('update category image', r.status === 200 && r.data.image === 'img/product4.png');
  r = await call('/api/categories');
  check('public categories expose image', r.data.some(c => c.id === tempCategory.id && c.image === 'img/product4.png'));

  // ── Admin: tasas de cambio ─────────────────────────────────────────────
  r = await call('/api/admin/site', {
    method: 'PUT', token: admin.token, body: { rates: { EUR: 0.95, GBP: 0.8, JPY: 150, CAD: 1.4, AUD: 1.55 } }
  });
  check('admin updates rates', r.status === 200 && Number(r.data.rates.eur) === 0.95,
    JSON.stringify(r.data.rates));
  r = await call('/api/site');
  check('storefront sees new rate', Number(r.data.rates.eur) === 0.95, JSON.stringify(r.data.rates));
  r = await call('/api/admin/site', {
    method: 'PUT', token: admin.token, body: { rates: { EUR: 0.92, GBP: 0.79, JPY: 149, CAD: 1.36, AUD: 1.52 } }
  });
  check('rates restored', r.status === 200 && Number(r.data.rates.eur) === 0.92);

  // ── UI: idiomas, monedas, slugs y deep links ───────────────────────────
  async function load(path) {
    const errors = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => { if (!/Not implemented: navigation/.test(e.message)) errors.push(e.message); });
    vc.on('error', e => errors.push(String(e)));
    const dom = await JSDOM.fromURL(base + path, {
      runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
      beforeParse(w) {
        w.fetch = (url, opts) => fetch(new URL(url, base), opts);
        w.localStorage.setItem('stuffsus_token', demo.token);
        w.localStorage.setItem('stuffsus_user', JSON.stringify(demo.user));
        w.localStorage.setItem('stuffsus_cart_id', 'v13-' + Math.random());
        w.HTMLElement.prototype.scrollIntoView = function () {};
        w.scrollTo = function () {};
      }
    });
    await sleep(2600);
    return { dom, doc: dom.window.document, win: dom.window, errors };
  }

  let { dom, doc, win, errors } = await load('/index.html');
  check('ui: no JS errors', errors.length === 0, errors.join(' | '));
  check('ui: default document language', doc.documentElement.lang === 'en');
  check('ui: default nav English', doc.querySelector('.header__nav-item a').textContent === 'Home');
  check('ui: default price USD', doc.querySelector('.card__price').textContent.startsWith('$'));
  check('ui: canonical link exists', !!doc.getElementById('canonical-link'));

  // Language selector.
  doc.getElementById('pref-lang-card').click();
  doc.querySelector('#lang-picker [data-lang="es"]').click();
  await sleep(200);
  check('i18n: document language changes', doc.documentElement.lang === 'es');
  check('i18n: nav translated', doc.querySelector('.header__nav-item a').textContent === 'Inicio');
  check('i18n: search placeholder translated',
    doc.getElementById('main-search').placeholder === 'Buscar en Stuffsus',
    doc.getElementById('main-search').placeholder);
  check('i18n: sort options translated',
    doc.querySelector('#sort-select option[value="rating"]').textContent === 'Mejor valorados');
  check('i18n: category title translated',
    doc.querySelector('.shop__menu-title').textContent === 'Categoría');
  check('i18n: card button translated',
    doc.querySelector('.card__add-btn').textContent === 'Añadir al Carrito',
    doc.querySelector('.card__add-btn').textContent);

  // Currency selector uses the rates from /api/site.
  doc.getElementById('pref-curr-card').click();
  doc.querySelector('#curr-picker [data-curr="EUR"]').click();
  await sleep(250);
  check('currency: EUR applied', doc.querySelector('.card__price').textContent.includes('€'),
    doc.querySelector('.card__price').textContent);
  const usd = Number(doc.querySelector('.shop__card').dataset.price);
  const eurText = doc.querySelector('.card__price').textContent.replace(/[^\d,.-]/g, '').replace(',', '.');
  check('currency: rate applied', Math.abs(Number(eurText) - usd * 0.92) < 0.05,
    usd + ' -> ' + eurText);

  // Deep link when opening a product.
  const card = doc.querySelector('#shop-products .shop__card');
  const openedSlug = card.dataset.slug;
  card.querySelector('.card__image-wrap').click();
  await sleep(300);
  check('slug: detail opens', doc.getElementById('product-detail').classList.contains('product-detail--open'));
  check('slug: URL includes product slug',
    new URLSearchParams(dom.window.location.search).get('product') === openedSlug,
    dom.window.location.search);
  check('slug: canonical points at product',
    doc.getElementById('canonical-link').href.includes('product=' + openedSlug),
    doc.getElementById('canonical-link').href);
  check('slug: product JSON-LD injected', !!doc.getElementById('product-jsonld'));
  let jsonld = {};
  try { jsonld = JSON.parse(doc.getElementById('product-jsonld').textContent); } catch (e) { /* handled below */ }
  check('slug: JSON-LD has product name', jsonld['@type'] === 'Product' && jsonld.name === card.dataset.name,
    JSON.stringify(jsonld).slice(0, 120));
  check('slug: document title includes product',
    doc.title.startsWith(card.dataset.name + ' — '), doc.title);
  doc.getElementById('pd-close').click();
  await sleep(450);
  check('slug: closing detail clears product param',
    !new URLSearchParams(dom.window.location.search).get('product'));
  check('ui: footer links to legal page',
    doc.querySelector('.footer__legal-list a').getAttribute('href') === '/legal.html#terms');
  check('ui: category thumbnails use cover images',
    doc.querySelector('#category-list .shop__item-icon--image').getAttribute('src').includes('img/product'));
  dom.window.close();

  // Direct deep link opens the product after boot.
  ({ dom, doc, errors } = await load('/index.html?product=' + encodeURIComponent(first.slug)));
  check('deep link: no JS errors', errors.length === 0, errors.join(' | '));
  check('deep link: detail opens', doc.getElementById('product-detail').classList.contains('product-detail--open'));
  check('deep link: correct product', doc.getElementById('pd-title').textContent === first.name,
    doc.getElementById('pd-title').textContent + ' vs ' + first.name);
  dom.window.close();

  // Legal page loads with its styles and sections.
  ({ dom, doc, errors } = await load('/legal.html'));
  check('legal: no JS errors', errors.length === 0, errors.join(' | '));
  check('legal: has six sections', doc.querySelectorAll('.legal-page__section').length === 6,
    String(doc.querySelectorAll('.legal-page__section').length));
  check('legal: links back to store', doc.querySelector('.legal-page__back').getAttribute('href') === '/');
  dom.window.close();

  // Admin UI: rate inputs and category image field.
  async function loadAdmin() {
    const errors = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => { if (!/Not implemented: navigation/.test(e.message)) errors.push(e.message); });
    const d = await JSDOM.fromURL(base + '/admin.html', {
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
    await sleep(2800);
    return { dom: d, doc: d.window.document, win: d.window, errors };
  }
  ({ dom, doc, win, errors } = await loadAdmin());
  check('admin ui: no JS errors', errors.length === 0, errors.join(' | '));
  doc.querySelector('[data-panel="site"]').click();
  await sleep(900);
  const rateEur = doc.querySelector('#site-form [name="rateEUR"]');
  check('admin ui: EUR rate input', !!rateEur && Number(rateEur.value) === 0.92,
    rateEur ? rateEur.value : 'missing');
  doc.querySelector('[data-panel="categories"]').click();
  await sleep(900);
  const editBtn = doc.querySelector('#categories-table [data-act="edit-category"]');
  check('admin ui: category edit button', !!editBtn);
  if (editBtn) {
    editBtn.click();
    await sleep(200);
    check('admin ui: category image field', !!doc.querySelector('.adm-modal [name="image"]'));
    check('admin ui: category image prefilled',
      (doc.querySelector('.adm-modal [name="image"]') || {}).value === 'img/product1.png',
      (doc.querySelector('.adm-modal [name="image"]') || {}).value);
  }
  dom.window.close();
} finally {
  for (const p of [tempProductA, tempProductB]) {
    if (p) await call('/api/admin/products/' + p.id, { method: 'DELETE', token: admin.token });
  }
  if (tempCategory) await call('/api/admin/categories/' + tempCategory.id, { method: 'DELETE', token: admin.token });
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
