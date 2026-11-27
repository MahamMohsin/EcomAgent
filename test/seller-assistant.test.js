import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/store.js';
import {makeSellerAssistant,askSellerAssistant,makeIntake,intakeMessage} from '../src/agents.js';
import {parseNewProduct} from '../src/planners.js';
import {createApp} from '../src/server.js';

const future=()=>new Date(Date.now()+10*86400000).toISOString();
const newOrder=(store,id,paymentMethod='cod')=>store.createOrder(id,{productId:'teddy-bear',quantity:1,budget:5000,deadline:future(),paymentMethod});

test('status instruction is only prepared; the order changes when the seller applies it',async()=>{
  const store=new Store();try{
    const agent=makeSellerAssistant(store),order=newOrder(store,'s1');
    const r=await askSellerAssistant(store,agent,`${order.id} ko Production mein move kar do`);
    assert.equal(r.actions.length,1);assert.match(r.reply,/Apply/);assert.equal(r.language,'ur-Latn');
    assert.equal(store.order(order.id).status,'Confirmed');
    assert.equal(store.decideAction(r.actions[0].id,true).result.status,'Production');
    assert.throws(()=>store.decideAction(r.actions[0].id,true),/already applied/);
    const wrong=await askSellerAssistant(store,agent,`Mark ${order.id} as Delivered`);
    assert.equal(wrong.actions.length,0);assert.match(wrong.reply,/can only move to Packed/);
  }finally{store.close();}
});
test('seller adds a product with its own delivery time; customers can order it',async()=>{
  const store=new Store();try{
    const agent=makeSellerAssistant(store);
    assert.deepEqual(parseNewProduct('add product Brownie Box price 1200 stock 20 category Bakery prep 2 hours'),{name:'Brownie Box',price:1200,stock:20,category:'Bakery',prepHours:2});
    const missing=await askSellerAssistant(store,agent,'add a new product please');
    assert.equal(missing.actions.length,0);assert.match(missing.reply,/name and price/);
    const r=await askSellerAssistant(store,agent,'add product Brownie Box price 1200 stock 20 category Bakery prep 2 hours');
    assert.equal(r.actions.length,1);assert.equal(store.catalog().some(p=>p.name==='Brownie Box'),false);
    store.decideAction(r.actions[0].id,true);
    const p=store.catalog().find(p=>p.name==='Brownie Box');
    assert.equal(p.price,1200);assert.equal(p.stock,20);assert.equal(p.image,null);assert.match(p.deliveryInfo.label,/about 5 hours/);
    const again=await askSellerAssistant(store,agent,'add product Brownie Box price 900');
    assert.match(again.reply,/already exists/);
    const draft=await intakeMessage(store,makeIntake(store),'brownie','2 brownie boxes budget 3000 in 3 days, cod');
    assert.ok(draft.preview);assert.equal(draft.preview.total,2400);
    // Reopening the database keeps the custom product and its delivery policy.
    assert.match(store.catalog().find(x=>x.id==='brownie-box').deliveryInfo.label,/about 5 hours/);
  }finally{store.close();}
});
test('stock and bank-transfer payment instructions; dismissed actions do nothing',async()=>{
  const store=new Store();try{
    const agent=makeSellerAssistant(store);
    const stock=await askSellerAssistant(store,agent,'set teddy bear stock to 40');
    assert.equal(stock.actions.length,1);store.decideAction(stock.actions[0].id,false);
    assert.equal(store.catalog().find(p=>p.id==='teddy-bear').stock,25);
    const order=newOrder(store,'bank','bank_transfer');
    const pay=await askSellerAssistant(store,agent,`${order.id} payment received`);
    assert.equal(pay.actions.length,1);store.decideAction(pay.actions[0].id,true);
    assert.equal(store.order(order.id).payment_status,'paid');
    const question=await askSellerAssistant(store,agent,`Where is ${order.id}?`);
    assert.equal(question.actions.length,0);assert.equal(question.order.id,order.id);assert.match(question.reply,/Confirmed/);
  }finally{store.close();}
});
test('live LLM seller assistant can only prepare; HTTP apply needs the seller login',async()=>{
  const store=new Store(),saved={...process.env},oldFetch=globalThis.fetch;let calls=0;
  Object.assign(process.env,{LLM_API_KEY:'fake',LLM_MODEL:'fake',LLM_BASE_URL:'https://seller-test.invalid'});
  try{
    const order=newOrder(store,'live');
    globalThis.fetch=async()=>Response.json({choices:[{message:++calls===1
      ?{role:'assistant',tool_calls:[{id:'t1',type:'function',function:{name:'prepare_status_update',arguments:JSON.stringify({orderId:order.id,status:'Production'})}}]}
      :{role:'assistant',content:'Done! I moved it.'}}]});
    const r=await askSellerAssistant(store,makeSellerAssistant(store,'llm'),`move ${order.id} to production`);
    assert.equal(r.actions.length,1);assert.equal(store.order(order.id).status,'Confirmed');
  }finally{process.env=saved;globalThis.fetch=oldFetch;}
  const {server}=createApp(store,'demo');await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${server.address().port}`;
  try{
    const post=(path,body,cookie='')=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
    assert.equal((await post('/api/assistant',{text:'hello'})).status,401);
    assert.equal((await post('/api/assistant/apply',{actionId:store.pendingActions()[0].id})).status,401);
    const setup=await post('/api/auth/setup',{password:'correct horse battery'});const cookie=setup.headers.get('set-cookie').split(';')[0];
    const pending=store.pendingActions()[0];
    const applied=await(await post('/api/assistant/apply',{actionId:pending.id},cookie)).json();
    assert.equal(applied.status,'applied');assert.equal(store.order(applied.result.id).status,'Production');
    const asked=await(await post('/api/assistant',{text:`${applied.result.id} ko packed kar do`,history:[{role:'user',content:'hi'}]},cookie)).json();
    assert.equal(asked.actions.length,1);
  }finally{await new Promise(r=>server.close(r));store.close();}
});
