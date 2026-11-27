import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/server.js';
import {Store} from '../src/store.js';

test('customer and seller boundaries: login, ownership, tracking, persistence, and logout',async()=>{
  const {server,store}=createApp(new Store(),'demo');
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
  function client(){
    let cookie='';return{async request(path,body){
      const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{Cookie:cookie,...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
      const c=r.headers.get('set-cookie');if(c)cookie=c.split(';')[0];return r;
    }};
  }
  const alice=client(),bob=client(),seller=client();
  try{
    for(const path of ['/','/shop','/seller'])assert.equal((await alice.request(path)).status,200);
    assert.equal((await alice.request('/api/state')).status,401);
    for(const path of ['/api/status','/api/fulfillment','/api/scan','/api/acknowledge','/api/demo'])assert.equal((await alice.request(path,{})).status,401);
    assert.equal((await seller.request('/api/auth/setup',{password:'short'})).status,400);
    const setup=await seller.request('/api/auth/setup',{password:'test-seller-password-123'});assert.equal(setup.status,200);assert.match(setup.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);
    assert.equal((await alice.request('/api/auth/setup',{password:'another-password-123'})).status,403);
    assert.equal((await alice.request('/api/auth/login',{password:'wrong'})).status,401);
    const a=await(await alice.request('/api/customer/conversation',{})).json();
    const b=await(await bob.request('/api/customer/conversation',{})).json();
    assert.notEqual(a.id,b.id);
    const draft=await(await alice.request('/api/chat',{sessionId:a.id,text:'2 custom mugs budget 2000 in 10 days, cash on delivery'})).json();assert.equal(draft.preview.total,1300);
    assert.equal((await bob.request('/api/sessions/'+a.id)).status,403);
    assert.equal((await bob.request('/api/chat',{sessionId:a.id,text:'quantity 20'})).status,403);
    assert.equal((await bob.request('/api/confirm',{sessionId:a.id,revision:draft.preview.revision})).status,403);
    const order=await(await alice.request('/api/confirm',{sessionId:a.id,revision:draft.preview.revision})).json();assert.ok(order.id);
    const aState=await(await alice.request('/api/customer/state')).json();assert.equal(aState.orders.length,1);assert.equal(aState.alerts,undefined);assert.equal(aState.activity,undefined);
    const bState=await(await bob.request('/api/customer/state')).json();assert.equal(bState.orders.length,0);
    assert.equal((await bob.request('/api/customer/status',{orderId:order.id})).status,403);
    assert.equal((await seller.request('/api/status',{orderId:order.id,status:'Production'})).status,200);
    const updated=await(await alice.request('/api/customer/state')).json();assert.equal(updated.orders[0].status,'Production');
    const sellerState=await(await seller.request('/api/state')).json();assert.equal(sellerState.orders.length,1);
    assert.equal((await seller.request('/api/auth/logout',{})).status,200);assert.equal((await seller.request('/api/state')).status,401);
    assert.equal((await seller.request('/api/auth/login',{password:'test-seller-password-123'})).status,200);
    const stored=store.db.prepare("SELECT value FROM app_settings WHERE key='seller_password'").get().value;assert.ok(!stored.includes('test-seller-password'));
    assert.equal((await seller.request('/api/state')).status,200);
  }finally{await new Promise(r=>server.close(r));store.close();}
});
