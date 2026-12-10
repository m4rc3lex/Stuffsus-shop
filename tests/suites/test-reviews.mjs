import { JSDOM, VirtualConsole } from 'jsdom';

const base = process.env.TEST_BASE || 'http://localhost:5080';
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
  try { data = await res.json(); } catch { data = null; }
  return { status: res.status, data };
}

async function waitFor(fn, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await sleep(120);
  }
  return false;
}

const login = async (email, password) =>
  (await call('/api/auth/login', { method: 'POST', body: { email, password } })).data;

const admin = await login('admin@example.com', 'Admin123!');
const stamp = Date.now();
const users = [];
let product = null;

async function signup(label) {
  const email = `${label}-${stamp}@review.test`;
  const r = await call('/api/auth/register', {
    method: 'POST', body: { name: 'Reviewer ' + label, email, password: 'Review123!' }
  });
  const account = { ...r.data.user, token: r.data.token, email };
  users.push(account);
  return account;
}

try {
  const u1 = await signup('one');
  const u2 = await signup('two');
  check('register reviewers', !!u1.token && !!u2.token);

  const cats = (await call('/api/admin/categories', { token: admin.token })).data;
  let r = await call('/api/admin/products', {
    method: 'POST', token: admin.token,
    body: {
      name: 'Review Test ' + stamp, description: 'review test product', price: 12.5,
      categoryId: cats[0].id, image: 'img/product1.png', rating: 4, reviewCount: 2,
      stock: 10, isActive: true, featured: false
    }
  });
  check('create review test product', r.status === 200 && !!r.data.id, JSON.stringify(r.data).slice(0, 140));
  product = r.data;
  const slug = product.slug;

  // ── Public summary starts from the seeded baseline ──────────────────────
  r = await call(`/api/products/${product.id}/reviews`);
  check('initial reviews summary uses baseline', r.status === 200 &&
    r.data.summary.count === 2 && Number(r.data.summary.average) === 4, JSON.stringify(r.data.summary));
  check('initial written reviews is empty', r.data.summary.writtenCount === 0 && r.data.items.length === 0);
  check('initial distribution is empty', r.data.summary.distribution.every(n => n === 0));
  check('initial mine is null', r.data.mine === null);

  r = await call(`/api/products/${product.id}`);
  check('product keeps baseline rating/count', Number(r.data.rating) === 4 && r.data.reviewCount === 2,
    r.data.rating + '/' + r.data.reviewCount);

  // ── Validation ──────────────────────────────────────────────────────────
  r = await call(`/api/products/${product.id}/reviews`, {
    method: 'POST', body: { rating: 5, body: 'A great product, really nice.' }
  });
  check('review requires login', r.status === 401, String(r.status));

  r = await call(`/api/products/${product.id}/reviews`, {
    method: 'POST', token: u1.token, body: { rating: 0, body: 'A great product, really nice.' }
  });
  check('review rejects rating outside 1-5', r.status === 400, JSON.stringify(r.data));

  r = await call(`/api/products/${product.id}/reviews`, {
    method: 'POST', token: u1.token, body: { rating: 5, body: 'short' }
  });
  check('review rejects short body', r.status === 400, JSON.stringify(r.data));

  r = await call('/api/products/999999/reviews', {
    method: 'POST', token: u1.token, body: { rating: 5, body: 'A great product, really nice.' }
  });
  check('review rejects unknown product', r.status === 404, String(r.status));

  // ── Submit + moderate ───────────────────────────────────────────────────
  r = await call(`/api/products/${product.id}/reviews`, {
    method: 'POST', token: u1.token,
    body: { rating: 5, title: 'Excellent', body: 'Excellent build quality and fast delivery.' }
  });
  check('review submitted as pending', r.status === 200 && r.data.pending === true, JSON.stringify(r.data));

  r = await call(`/api/products/${product.id}/reviews`, { token: u1.token });
  check('owner sees own pending review', r.data.mine && r.data.mine.isApproved === false &&
    r.data.mine.isMine === true && r.data.mine.rating === 5, JSON.stringify(r.data.mine));
  check('pending review is not public yet', r.data.items.length === 0 && r.data.summary.writtenCount === 0);
  check('pending review does not change product rating',
    Number((await call(`/api/products/${product.id}`)).data.rating) === 4);

  r = await call('/api/admin/reviews?status=pending&search=' + encodeURIComponent('Review Test ' + stamp),
    { token: admin.token });
  check('admin sees pending review', r.status === 200 && r.data.length === 1 &&
    r.data[0].isApproved === false && r.data[0].authorEmail === u1.email, JSON.stringify(r.data).slice(0, 160));
  const pendingId = r.data[0].id;

  r = await call(`/api/admin/reviews/${pendingId}`, {
    method: 'PATCH', token: admin.token, body: { isApproved: true }
  });
  check('admin approves review', r.status === 200 && r.data.isApproved === true);

  r = await call(`/api/products/${product.id}`);
  check('approved review updates product rating', Number(r.data.rating) === 4.3 && r.data.reviewCount === 3,
    r.data.rating + '/' + r.data.reviewCount);

  r = await call(`/api/products/${product.id}/reviews`, { token: u2.token });
  check('approved review is public', r.data.items.length === 1 && r.data.items[0].title === 'Excellent' &&
    r.data.items[0].isApproved === true);
  check('other users see isMine false', r.data.items[0].isMine === false && r.data.mine === null);
  check('summary exposes written count and distribution', r.data.summary.writtenCount === 1 &&
    r.data.summary.distribution[4] === 1, JSON.stringify(r.data.summary));

  // ── Second review + distribution ────────────────────────────────────────
  r = await call(`/api/products/${product.id}/reviews`, {
    method: 'POST', token: u2.token,
    body: { rating: 3, title: 'Okay', body: 'Works fine but the box arrived a bit damaged.' }
  });
  const secondId = (await call('/api/admin/reviews?status=pending&search=' +
    encodeURIComponent('box arrived'), { token: admin.token })).data[0].id;
  await call(`/api/admin/reviews/${secondId}`, {
    method: 'PATCH', token: admin.token, body: { isApproved: true }
  });
  r = await call(`/api/products/${product.id}/reviews`);
  check('two approved reviews blend into the average', Number(r.data.summary.average) === 4 &&
    r.data.summary.count === 4 && r.data.summary.writtenCount === 2, JSON.stringify(r.data.summary));
  check('distribution counts each star level', r.data.summary.distribution.join(',') === '0,0,1,0,1',
    r.data.summary.distribution.join(','));

  // ── Editing an approved review sends it back to moderation ──────────────
  r = await call(`/api/products/${product.id}/reviews`, {
    method: 'POST', token: u1.token,
    body: { rating: 2, title: 'Changed my mind', body: 'The battery life is worse than expected.' }
  });
  check('editing a review returns it to moderation', r.status === 200 && r.data.pending === true);
  r = await call(`/api/products/${product.id}`);
  check('edited review leaves the average', Number(r.data.rating) === 3.7 && r.data.reviewCount === 3,
    r.data.rating + '/' + r.data.reviewCount);

  const editedId = (await call('/api/admin/reviews?status=pending&search=' +
    encodeURIComponent('battery life'), { token: admin.token })).data[0].id;
  await call(`/api/admin/reviews/${editedId}`, {
    method: 'PATCH', token: admin.token, body: { isApproved: true }
  });
  r = await call(`/api/products/${product.id}`);
  check('re-approved edited review counts again', r.data.reviewCount === 4 &&
    Math.abs(Number(r.data.rating) - 3.25) <= 0.06, r.data.rating + '/' + r.data.reviewCount);

  // ── Owner can delete their review ───────────────────────────────────────
  r = await call(`/api/products/${product.id}/reviews/mine`, { method: 'DELETE', token: u1.token });
  check('owner deletes own review', r.status === 200 && r.data.deleted === true);
  r = await call(`/api/products/${product.id}`);
  check('deleting a review restores the average', Number(r.data.rating) === 3.7 && r.data.reviewCount === 3,
    r.data.rating + '/' + r.data.reviewCount);
  r = await call(`/api/products/${product.id}/reviews`, { token: u1.token });
  check('deleted review is gone for the owner', r.data.mine === null && r.data.items.length === 1);

  // ── Rejecting removes a published review from the average ───────────────
  r = await call(`/api/admin/reviews/${secondId}`, {
    method: 'PATCH', token: admin.token, body: { isApproved: false }
  });
  check('admin rejects a published review', r.status === 200 && r.data.isApproved === false);
  r = await call(`/api/products/${product.id}`);
  check('rejected review no longer counts', Number(r.data.rating) === 4 && r.data.reviewCount === 2,
    r.data.rating + '/' + r.data.reviewCount);
  check('public list hides rejected review',
    (await call(`/api/products/${product.id}/reviews`)).data.items.length === 0);

  // ── Bulk moderation + user deletion keeps the review text ───────────────
  const u3 = await signup('three');
  const u4 = await signup('four');
  for (const [user, rating, text] of [[u3, 5, 'Fantastic value for the price.'],
                                      [u4, 1, 'Not what I expected at all.']]) {
    await call(`/api/products/${product.id}/reviews`, {
      method: 'POST', token: user.token, body: { rating, body: text }
    });
  }
  const pending = (await call('/api/admin/reviews?status=pending&search=' +
    encodeURIComponent('Review Test ' + stamp), { token: admin.token })).data;
  check('two more reviews wait for moderation', pending.length === 2, String(pending.length));
  r = await call('/api/admin/reviews/bulk-moderate', {
    method: 'POST', token: admin.token,
    body: { ids: pending.map(x => x.id), isApproved: true }
  });
  check('bulk approve updates reviews', r.status === 200 && r.data.updated === 2);
  r = await call(`/api/products/${product.id}`);
  check('bulk approved reviews change the average', r.data.reviewCount === 4 &&
    Number(r.data.rating) === 3.5, r.data.rating + '/' + r.data.reviewCount);

  r = await call('/api/admin/users/' + u4.id, { method: 'DELETE', token: admin.token });
  check('delete reviewer account', r.status === 200);
  r = await call('/api/admin/reviews?search=' + encodeURIComponent('Not what I expected'),
    { token: admin.token });
  check('review survives account deletion with null email', r.status === 200 && r.data.length === 1 &&
    r.data[0].authorName === 'Reviewer four' && r.data[0].authorEmail === null,
    JSON.stringify(r.data[0] || {}).slice(0, 160));

  const bulkIds = (await call('/api/admin/reviews?search=' +
    encodeURIComponent('Review Test ' + stamp), { token: admin.token })).data.map(x => x.id);
  r = await call('/api/admin/reviews/bulk-delete', {
    method: 'POST', token: admin.token, body: { ids: bulkIds }
  });
  check('bulk delete removes reviews', r.status === 200 && r.data.deleted === bulkIds.length);
  r = await call(`/api/products/${product.id}`);
  check('bulk delete restores the baseline', Number(r.data.rating) === 4 && r.data.reviewCount === 2,
    r.data.rating + '/' + r.data.reviewCount);

  // ── Storefront: review section and pending card ─────────────────────────
  async function load(url, token, user) {
    const errors = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => { if (!/Not implemented: navigation/.test(e.message)) errors.push(e.message); });
    vc.on('error', e => errors.push(String(e)));
    const dom = await JSDOM.fromURL(base + url, {
      runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
      beforeParse(w) {
        w.fetch = (u, opts) => fetch(new URL(u, base), opts);
        w.localStorage.setItem('stuffsus_token', token);
        w.localStorage.setItem('stuffsus_user', JSON.stringify(user));
        w.localStorage.setItem('stuffsus_cart_id', 'review-' + Math.random());
        w.HTMLElement.prototype.scrollIntoView = function () {};
        w.scrollTo = function () {};
      }
    });
    await sleep(3000);
    return { dom, doc: dom.window.document, win: dom.window, errors };
  }

  let { dom, doc, errors } = await load('/index.html?product=' + encodeURIComponent(slug), u2.token, u2);
  check('storefront: no JS errors on product page', errors.length === 0, errors.join(' | '));
  const opened = await waitFor(() => doc.getElementById('product-detail').classList.contains('product-detail--open'));
  check('storefront: deep link opens the product', opened);
  const summaryReady = await waitFor(() => doc.getElementById('pd-rev-count').textContent.length > 0);
  check('storefront: review summary loaded', summaryReady &&
    doc.getElementById('pd-rev-count').textContent.includes('2'),
    doc.getElementById('pd-rev-count').textContent);
  check('storefront: empty review message', doc.querySelector('#pd-rev-list .pd-reviews__empty') !== null);
  check('storefront: write review button', !!doc.getElementById('pd-rev-write'));

  doc.getElementById('pd-rev-write').click();
  await sleep(120);
  check('storefront: review form opens', doc.getElementById('pd-review-form').hidden === false);
  check('storefront: write button hides while editing', doc.getElementById('pd-rev-write').hidden === true);
  doc.querySelector('#pd-review-stars [data-rating="4"]').click();
  await sleep(60);
  check('storefront: star picker selects rating',
    doc.getElementById('pd-review-rating').value === '4' &&
    doc.querySelectorAll('#pd-review-stars .pd-review-star--active').length === 4);
  doc.getElementById('pd-review-title').value = 'Browser review';
  doc.getElementById('pd-review-body').value = 'Written from the product page by the browser test.';
  doc.getElementById('pd-review-submit').click();
  const submitted = await waitFor(() => doc.querySelector('#pd-rev-list .pd-review') !== null);
  check('storefront: review submitted from the browser', submitted);
  check('storefront: form closes after submit', doc.getElementById('pd-review-form').hidden === true);
  check('storefront: pending review is listed for its owner',
    (doc.querySelector('#pd-rev-list .pd-review__body') || {}).textContent ===
    'Written from the product page by the browser test.',
    (doc.querySelector('#pd-rev-list .pd-review__body') || {}).textContent);
  dom.window.close();

  // ── Admin UI: approve the pending review ────────────────────────────────
  async function loadAdmin() {
    const errors = [];
    const vc = new VirtualConsole();
    vc.on('jsdomError', e => { if (!/Not implemented: navigation/.test(e.message)) errors.push(e.message); });
    vc.on('error', e => errors.push(String(e)));
    const d = await JSDOM.fromURL(base + '/admin.html', {
      runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc,
      beforeParse(w) {
        w.fetch = (u, opts) => fetch(new URL(u, base), opts);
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

  let adm = await loadAdmin();
  check('admin ui: no JS errors', adm.errors.length === 0, adm.errors.join(' | '));
  adm.doc.querySelector('[data-panel="reviews"]').click();
  const rowsReady = await waitFor(() => adm.doc.querySelectorAll('#reviews-table tbody tr').length > 0);
  check('admin ui: reviews panel lists pending reviews', rowsReady);
  check('admin ui: review status filter defaults to pending',
    adm.doc.getElementById('review-status').value === 'pending');
  const rowCount = adm.doc.querySelectorAll('#reviews-table tbody tr').length;
  const approveBtn = adm.doc.querySelector('#reviews-table [data-approve="1"]');
  check('admin ui: approve button available', !!approveBtn);
  if (approveBtn) {
    approveBtn.click();
    const removed = await waitFor(() =>
      adm.doc.querySelectorAll('#reviews-table tbody tr').length < rowCount);
    check('admin ui: approving removes the review from pending', removed);
  }
  adm.doc.querySelector('[data-panel="products"]')?.click();
  adm.dom.window.close();

  r = await call(`/api/products/${product.id}/reviews`);
  check('admin ui approval publishes the browser review', r.data.items.length === 1 &&
    r.data.items[0].body === 'Written from the product page by the browser test.' &&
    r.data.items[0].rating === 4, JSON.stringify(r.data.items[0] || {}));
  r = await call(`/api/products/${product.id}`);
  check('admin ui approval updates the product rating', r.data.reviewCount === 3 &&
    Number(r.data.rating) === 4, r.data.rating + '/' + r.data.reviewCount);
} finally {
  if (product) await call('/api/admin/products/' + product.id, { method: 'DELETE', token: admin.token });
  for (const user of users)
    await call('/api/admin/users/' + user.id, { method: 'DELETE', token: admin.token });
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
