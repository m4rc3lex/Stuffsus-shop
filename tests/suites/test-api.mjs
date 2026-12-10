const base = process.env.TEST_BASE || 'http://localhost:5080';
let pass = 0, fail = 0;
function check(name, cond, extra='') { if (cond) { pass++; console.log('OK  ' + name); } else { fail++; console.log('FAIL ' + name + ' ' + extra); } }
async function call(path, {method='GET', token, body, cart}={}) {
  const headers = {'X-Cart-Id': cart || 'test-cart'};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, {method, headers, body: body !== undefined ? JSON.stringify(body) : undefined});
  let data; try { data = await res.json(); } catch {}
  return {status: res.status, data};
}

// Public catalog
let r = await call('/api/products?pageSize=9');
check('products page 1', r.status===200 && r.data.items.length===9 && r.data.totalPages>=3, JSON.stringify(r.data).slice(0,100));
const sample = r.data.items[0];
const samplePrice = Number(sample.price);
r = await call('/api/products?pageSize=9&search=' + encodeURIComponent(sample.name));
check('search works', r.status===200 && r.data.items.some(p=>p.id===sample.id), JSON.stringify(r.data).slice(0,140));
r = await call('/api/products?pageSize=9&category=Security');
check('category filter', r.status===200 && r.data.total===3);
r = await call('/api/products/featured');
check('featured', r.status===200 && r.data.length===6);
r = await call('/api/categories');
check('categories', r.status===200 && r.data.length===6);
r = await call('/api/site');
check('site settings', r.status===200 && r.data.brand==='Stuffsus');

// Auth
r = await call('/api/auth/login', {method:'POST', body:{email:'wrong@test.com', password:'x'}});
check('bad login rejected', r.status===401);
r = await call('/api/auth/login', {method:'POST', body:{email:'demo@example.com', password:'Demo1234!'}});
check('demo login', r.status===200 && r.data.token && r.data.user.name==='Demo Customer');
const userToken = r.data.token;
const email = 'test' + Date.now() + '@mail.com';
r = await call('/api/auth/register', {method:'POST', body:{name:'Test User', email, password:'secret123'}});
check('register', r.status===200 && r.data.token, JSON.stringify(r.data));
const newToken = r.data.token;
r = await call('/api/auth/me', {token:newToken});
check('me', r.status===200 && r.data.email===email);
r = await call('/api/auth/me', {method:'PUT', token:newToken, body:{name:'Renamed User'}});
check('profile update', r.status===200 && r.data.name==='Renamed User');

r = await call('/api/auth/login', {method:'POST', body:{email:'admin@example.com', password:'Admin123!'}});
check('admin login', r.status===200 && r.data.user.role==='Admin');
const adminToken = r.data.token;
r = await call('/api/admin/summary');
check('admin requires token', r.status===403);
r = await call('/api/admin/summary', {token:userToken});
check('customer cannot access admin', r.status===403);
r = await call('/api/admin/summary', {token:adminToken});
check('admin summary', r.status===200 && r.data.products>=1, JSON.stringify(r.data).slice(0,120));

// Cart & checkout
r = await call('/api/cart', {cart:'flow-cart'});
check('empty cart', r.status===200 && r.data.count===0);
r = await call('/api/cart/items', {method:'POST', cart:'flow-cart', body:{productId:sample.id, quantity:2}});
check('add to cart', r.status===200 && r.data.count===2 && Math.abs(r.data.total-samplePrice*2)<0.001, JSON.stringify(r.data));
r = await call('/api/cart/items', {method:'PUT', cart:'flow-cart', body:{quantity:3}});
check('cart endpoint PUT needs id', r.status===404 || r.status===405);
r = await call('/api/cart/items/' + sample.id, {method:'PUT', cart:'flow-cart', body:{quantity:3}});
check('update cart qty', r.status===200 && r.data.count===3 && Math.abs(r.data.total-samplePrice*3)<0.001);
r = await call('/api/checkout', {method:'POST', cart:'flow-cart', body:{customerName:'Test Buyer', email:'buyer@test.com', address:'Street 1', city:'Madrid', zip:'28001', paymentMethod:'Card'}});
check('checkout', r.status===200 && r.data.number && Math.abs(r.data.total-(samplePrice*3+r.data.shipping+r.data.tax-r.data.discount))<0.05, JSON.stringify(r.data));
const orderNo = r.data.number;
r = await call('/api/cart', {cart:'flow-cart'});
check('cart cleared', r.data.count===0);
r = await call('/api/orders', {cart:'flow-cart'});
check('order listed', r.status===200 && r.data.some(o=>o.number===orderNo));
r = await call('/api/admin/orders', {token:adminToken});
check('admin sees order', r.status===200 && r.data.some(o=>o.number===orderNo));
const orderId = r.data.find(o=>o.number===orderNo).id;
r = await call('/api/admin/orders/' + orderId + '/status', {method:'PATCH', token:adminToken, body:{status:'Delivered'}});
check('order status update', r.status===200 && r.data.status==='Delivered');

// Admin CRUD
r = await call('/api/admin/products', {method:'POST', token:adminToken, body:{name:'Test Product', description:'desc', price:10.5, categoryId:1, image:'img/product1.png', rating:4, reviewCount:0, stock:5, isActive:true, featured:false}});
check('create product', r.status===200 && r.data.id, JSON.stringify(r.data));
const pid = r.data.id;
r = await call('/api/admin/products/' + pid, {method:'PUT', token:adminToken, body:{name:'Test Product 2', description:'desc2', price:12, categoryId:2, image:'img/product2.png', rating:4.2, reviewCount:3, stock:9, isActive:false, featured:true}});
check('update product', r.status===200 && r.data.name==='Test Product 2' && r.data.isActive===false);
r = await call('/api/admin/products/' + pid + '/stock', {method:'PATCH', token:adminToken, body:{stock:15}});
check('update stock', r.status===200 && r.data.stock===15);
r = await call('/api/products?pageSize=100&search=Test Product 2');
check('inactive product hidden', r.data.total===0);
r = await call('/api/admin/products/' + pid, {method:'DELETE', token:adminToken});
check('delete product', r.status===200);
r = await call('/api/admin/categories', {method:'POST', token:adminToken, body:{name:'TestCat', icon:'img/bag.svg', sortOrder:9, isActive:true}});
check('create category', r.status===200, JSON.stringify(r.data));
const cid = r.data.id;
r = await call('/api/admin/categories/' + cid, {method:'DELETE', token:adminToken});
check('delete category', r.status===200);

r = await call('/api/newsletter', {method:'POST', body:{email:'sub' + Date.now() + '@test.com'}});
check('newsletter subscribe', r.status===200);
r = await call('/api/admin/newsletter', {token:adminToken});
check('admin sees subscribers', r.status===200 && r.data.length>=1);

r = await call('/api/admin/site', {method:'PUT', token:adminToken, body:{tagline:'New Tagline'}});
check('site update', r.status===200 && r.data.tagline==='New Tagline');
r = await call('/api/site');
check('site reflects update', r.data.tagline==='New Tagline');
await call('/api/admin/site', {method:'PUT', token:adminToken, body:{tagline:'Give All You Need'}});

r = await call('/api/admin/users', {token:adminToken});
check('admin users list', r.status===200 && r.data.length>=3, JSON.stringify(r.data).slice(0,100));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
