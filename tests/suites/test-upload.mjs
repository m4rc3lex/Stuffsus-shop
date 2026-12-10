const base = process.env.TEST_BASE || 'http://localhost:5080';
let pass=0,fail=0;
const check=(n,c,x='')=>{if(c){pass++;console.log('OK  '+n);}else{fail++;console.log('FAIL '+n+' '+x);}};
const login=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'admin@example.com',password:'Admin123!'})});
const {token}=await login.json();
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==','base64');

async function upload(file, name, auth){
  const fd=new FormData(); fd.append('file',new Blob([file],{type:'image/png'}),name);
  const headers=auth?{Authorization:'Bearer '+auth}:{};
  const res=await fetch(base+'/api/admin/upload',{method:'POST',headers,body:fd});
  let data;try{data=await res.json();}catch{}
  return {status:res.status,data};
}
let r=await upload(png,'test.png',null);
check('upload requires admin',r.status===403);
r=await upload(Buffer.from('this is not an image'),'fake.png',token);
check('rejects non-image content',r.status===400,JSON.stringify(r.data));
r=await upload(png,'test.png',token);
check('upload valid image',r.status===200&&r.data.url?.startsWith('/uploads/'),JSON.stringify(r.data));
const url=r.data.url;
const fileRes=await fetch(base+url);
check('uploaded image is served',fileRes.status===200&&fileRes.headers.get('content-type')?.startsWith('image/'));
const cats=await (await fetch(base+'/api/categories')).json();
const body={name:'Upload Test Product',description:'img test',price:5,categoryId:cats[0].id,rating:4,reviewCount:0,stock:3,image:url,isActive:true,featured:false};
r=await fetch(base+'/api/admin/products',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)});
const product=await r.json();
check('product created with uploaded image',r.status===200&&product.image===url,JSON.stringify(product).slice(0,150));
await fetch(base+'/api/admin/products/'+product.id,{method:'DELETE',headers:{Authorization:'Bearer '+token}});
r=await fetch(base+'/api/admin/upload/'+url.split('/').pop(),{method:'DELETE',headers:{Authorization:'Bearer '+token}});
check('delete uploaded image',r.status===200);
const gone=await fetch(base+url);
check('image no longer served',gone.status===404);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
