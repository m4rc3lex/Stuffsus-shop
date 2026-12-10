import { JSDOM, VirtualConsole } from 'jsdom';

const base = process.env.TEST_BASE || 'http://localhost:5080';
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('OK  ' + name); }
  else { fail++; console.log('FAIL ' + name + ' ' + extra); }
};

const res = await fetch(base + '/api/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: 'admin@example.com', password: 'Admin123!' })
});
const admin = await res.json();

const errors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', e => errors.push(e.message));
virtualConsole.on('error', e => errors.push(String(e)));
const dom = await JSDOM.fromURL(base + '/admin.html', {
  runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true,
  virtualConsole,
  beforeParse(window) {
    window.fetch = (url, opts) => fetch(new URL(url, base), opts);
    window.localStorage.setItem('stuffsus_token', admin.token);
    window.localStorage.setItem('stuffsus_user', JSON.stringify(admin.user));
    window.HTMLElement.prototype.scrollIntoView = function () {};
    window.scrollTo = function () {};
    window.URL.createObjectURL = () => 'blob:mock';
    window.URL.revokeObjectURL = () => {};
  }
});
const doc = dom.window.document;
const win = dom.window;
await sleep(2800);

check('admin: no JS errors', errors.length === 0, errors.join(' | '));
check('admin: dashboard visible', doc.getElementById('panel-dashboard').classList.contains('adm-panel--active'));
check('admin: stat cards', doc.querySelectorAll('#dash-cards .adm-card').length >= 8,
  String(doc.querySelectorAll('#dash-cards .adm-card').length));
check('admin: sales chart bars', doc.querySelectorAll('#dash-sales-chart .adm-chart__col').length === 14,
  String(doc.querySelectorAll('#dash-sales-chart .adm-chart__col').length));
check('admin: status chart rows', doc.querySelectorAll('#dash-status-chart .adm-status-row').length === 5,
  String(doc.querySelectorAll('#dash-status-chart .adm-status-row').length));
check('admin: support card hints', /Unread messages|Stock alerts|Pending reviews/.test(doc.getElementById('dash-cards').textContent));

// Date range reloads the series.
doc.getElementById('dash-days').value = '7';
doc.getElementById('dash-days').dispatchEvent(new win.Event('change', { bubbles: true }));
await sleep(900);
check('admin: range selector reloads chart', doc.querySelectorAll('#dash-sales-chart .adm-chart__col').length === 7,
  String(doc.querySelectorAll('#dash-sales-chart .adm-chart__col').length));

// Orders bulk selection bar.
doc.querySelector('[data-panel="orders"]').click();
await sleep(900);
check('admin: orders checkboxes', doc.querySelectorAll('#orders-table [data-select-order]').length >= 1,
  String(doc.querySelectorAll('#orders-table [data-select-order]').length));
const firstOrder = doc.querySelector('#orders-table [data-select-order]');
check('admin: bulk bar hidden initially', doc.getElementById('orders-bulk').hidden === true);
firstOrder.checked = true;
firstOrder.dispatchEvent(new win.Event('change', { bubbles: true }));
check('admin: bulk bar appears', doc.getElementById('orders-bulk').hidden === false);
check('admin: bulk count updates', /\d+ pedido/.test(doc.getElementById('orders-bulk-count').textContent),
  doc.getElementById('orders-bulk-count').textContent);
firstOrder.checked = false;
firstOrder.dispatchEvent(new win.Event('change', { bubbles: true }));
check('admin: bulk bar hides again', doc.getElementById('orders-bulk').hidden === true);

// Export controls exist.
check('admin: product export button', !!doc.querySelector('[data-export="products"]'));
check('admin: orders export button', !!doc.querySelector('[data-export="orders"]'));
check('admin: users export button', !!doc.querySelector('[data-export="users"]'));
check('admin: newsletter export button', !!doc.querySelector('[data-export="subscribers"]'));

// Audit panel.
doc.querySelector('[data-panel="audit"]').click();
await sleep(1100);
check('admin: audit panel active', doc.getElementById('panel-audit').classList.contains('adm-panel--active'));
check('admin: audit rows', doc.querySelectorAll('#audit-table tbody tr').length >= 1,
  String(doc.querySelectorAll('#audit-table tbody tr').length));
const auditText = doc.getElementById('audit-table').textContent;
check('admin: audit shows admin actor', auditText.includes('admin@example.com'), auditText.slice(0, 120));
check('admin: audit filter select', doc.querySelectorAll('#audit-entity option').length >= 8);
doc.getElementById('audit-entity').value = 'product';
doc.getElementById('audit-entity').dispatchEvent(new win.Event('change', { bubbles: true }));
await sleep(900);
check('admin: audit filtered to products',
  Array.from(doc.querySelectorAll('#audit-table tbody tr')).every(tr => tr.textContent.toLowerCase().includes('product')),
  doc.getElementById('audit-table').textContent.slice(0, 160));

// Backup & health panel.
doc.querySelector('[data-panel="backup"]').click();
await sleep(1100);
check('admin: health shows online', doc.getElementById('health-status').textContent.includes('API online'),
  doc.getElementById('health-status').textContent.slice(0, 120));
check('admin: health shows database', doc.getElementById('health-status').textContent.includes('Database connected'));
check('admin: restore confirmation field', !!doc.getElementById('restore-confirm'));
check('admin: backup download button', !!doc.getElementById('backup-download'));

check('admin: still no JS errors', errors.length === 0, errors.join(' | '));

dom.window.close();
console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
