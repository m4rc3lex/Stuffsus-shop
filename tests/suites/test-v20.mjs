/**
 * v1.10 suite: server-rendered product pages for SEO/link previews.
 */
const base = process.env.TEST_BASE || 'http://localhost:5080';
let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('OK  ' + name); }
  else { fail++; console.log('FAIL  ' + name + ' ' + extra); }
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
  try { data = await res.json(); } catch { /* html */ }
  return { status: res.status, data };
}

const admin = (await call('/api/auth/login', {
  method: 'POST', body: { email: 'admin@example.com', password: 'Admin123!' }
})).data;
const stamp = Date.now();
let fixture = null;

try {
  const catalog = await call('/api/products?pageSize=1');
  const first = catalog.data.items[0];

  let res = await fetch(base + '/p/' + encodeURIComponent(first.slug));
  let html = await res.text();
  check('product page responds 200', res.status === 200, String(res.status));
  check('product page is html',
    (res.headers.get('content-type') || '').includes('text/html'));
  check('product page title has the product name', html.includes('<title>' + first.name + ' — '));
  check('product page canonical points at /p/slug',
    html.includes('rel="canonical" id="canonical-link" href="' + base + '/p/' + first.slug + '"'),
    (html.match(/rel="canonical"[^>]*>/) || [''])[0]);
  check('product page has Open Graph title and image',
    html.includes('property="og:title" content="' + first.name + ' — ') &&
    html.includes('property="og:image" content="' + base + '/' + first.image.replace(/^\//, '')));
  check('product page embeds Product JSON-LD', (() => {
    const match = html.match(/<script type="application\/ld\+json" id="product-jsonld">([\s\S]*?)<\/script>/);
    if (!match) return false;
    try {
      const data = JSON.parse(match[1]);
      return data['@type'] === 'Product' && data.name === first.name &&
        data.offers?.priceCurrency === 'USD';
    } catch { return false; }
  })());
  check('product page has a no-JS summary', /<noscript>[\s\S]*<h1>/.test(html));

  const sitemap = await (await fetch(base + '/sitemap.xml')).text();
  check('sitemap uses /p/ product URLs', sitemap.includes('/p/' + encodeURIComponent(first.slug)));
  check('sitemap no longer uses query product URLs', !sitemap.includes('?product='));

  const robots = await fetch(base + '/robots.txt');
  const robotsText = await robots.text();
  check('robots.txt is served as text', robots.status === 200 &&
    (robots.headers.get('content-type') || '').includes('text/plain'));
  check('robots.txt points at the absolute sitemap', robotsText.includes('Sitemap: ' + base + '/sitemap.xml'),
    robotsText);
  check('robots.txt keeps private pages out of the index',
    ['/admin.html', '/login.html', '/verify.html', '/api/']
      .every(path => robotsText.includes('Disallow: ' + path)));

  res = await fetch(base + '/p/does-not-exist-' + stamp);
  check('unknown product slug returns 404', res.status === 404, String(res.status));

  // Escaping: a hostile product name must never break out of the rendered tags.
  const product = await call('/api/admin/products', {
    method: 'POST', token: admin.token,
    body: {
      name: `V20 <script>alert(1)</script> ${stamp}`,
      description: 'Fixture "quoted" & <b>marked</b>',
      price: 9.99, categoryId: 1, stock: 2, isActive: true
    }
  });
  check('escaping fixture created', product.status === 200, product.status);
  fixture = product.data;
  html = await (await fetch(base + '/p/' + encodeURIComponent(fixture.slug))).text();
  check('product name is HTML-escaped', html.includes('V20 &lt;script&gt;alert(1)&lt;/script&gt;'));
  check('no raw script from the product name', !html.includes('<title>' + fixture.name));
  check('description is escaped in meta tags', html.includes('Fixture &quot;quoted&quot; &amp; &lt;b&gt;marked&lt;/b&gt;'));
} finally {
  if (fixture) {
    await call('/api/admin/products/' + fixture.id, { method: 'DELETE', token: admin.token });
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
