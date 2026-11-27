import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store,assessRisk} from '../src/store.js';
import {makeIntake,intakeMessage,approveDelivery,confirmOrder} from '../src/agents.js';
import {deliveryPolicy,quoteDelivery} from '../src/delivery.js';
import {createApp} from '../src/server.js';

test('same-day request offers server timing and requires approval before order confirmation',async()=>{
  const now=new Date('2026-11-27T10:00:00Z'),store=new Store();
  try{
    const draft=await intakeMessage(store,makeIntake(store),'timing','I need 1 custom birthday cake budget 5000 today, cod',{now});
    assert.equal(draft.preview,null);assert.equal(draft.deliveryOffer.totalHours,26);assert.match(draft.reply,/earliest estimated delivery/);
    assert.equal(draft.deliveryOffer.proposedAt,'2026-11-28T12:00:00.000Z');
    const rev=store.session('timing').revision;
    assert.throws(()=>confirmOrder(store,'timing',rev,{now}),/preview changed/);
    const approved=approveDelivery(store,'timing',rev,draft.deliveryOffer.id,{now});
    assert.equal(approved.preview.timingApproved,true);assert.equal(store.orders().length,0);assert.equal(store.catalog().find(p=>p.id==='custom-birthday-cake').stock,5);
    const order=confirmOrder(store,'timing',approved.revision,{now});
    assert.equal(order.deadline,draft.deliveryOffer.proposedAt);assert.equal(order.requested_deadline,draft.deliveryOffer.requestedAt);
    assert.ok(order.timing_approved_at);assert.equal(order.estimated_delivery,order.deadline);assert.equal(order.fulfillmentHours.Production,5);
    assert.equal(store.orders().length,1);assert.equal(store.catalog().find(p=>p.id==='custom-birthday-cake').stock,4);
    assert.equal(confirmOrder(store,'timing',approved.revision,{now}).id,order.id);
    assert.equal(assessRisk(order,now).filter(r=>r.kind==='deadline').length,0);
  }finally{store.close();}
});
test('changed/expired offers and stale revisions cannot approve; facts remain validated',async()=>{
  const now=new Date('2026-11-27T10:00:00Z'),store=new Store(),graph=makeIntake(store);
  try{
    const draft=await intakeMessage(store,graph,'stale-timing','Mujhe 1 custom birthday cake chahiye budget 5000 aaj, cod',{now});
    assert.match(draft.reply,/estimated delivery time/);assert.match(draft.reply,/Pehle/);
    const revision=store.session('stale-timing').revision;
    assert.throws(()=>approveDelivery(store,'stale-timing',revision,'forged-offer',{now}),/proposal changed/);
    assert.throws(()=>approveDelivery(store,'stale-timing',revision,draft.deliveryOffer.id,{now:new Date(+now+16*60000)}),/expired/);
    const changed=await intakeMessage(store,graph,'stale-timing','quantity 2 budget 9000',{now});
    assert.notEqual(changed.deliveryOffer.id,draft.deliveryOffer.id);
    assert.throws(()=>approveDelivery(store,'stale-timing',revision,draft.deliveryOffer.id,{now}),/proposal changed/);
    const good=approveDelivery(store,'stale-timing',store.session('stale-timing').revision,changed.deliveryOffer.id,{now});
    // Expired agreement must not remain confirmable just because a preview was saved.
    assert.throws(()=>confirmOrder(store,'stale-timing',good.revision,{now:new Date(+now+16*60000)}),/Approve the suggested delivery time/);
    assert.equal(store.orders().length,0);
  }finally{store.close();}
});
test('feasible future requests need no revised timing approval; direct unrealistic orders are blocked',async()=>{
  const store=new Store(),now=new Date('2026-11-27T10:00:00Z');try{
    const d=await intakeMessage(store,makeIntake(store),'future-time','1 birthday hamper budget 2000 by 2026-12-05 bank transfer',{now});
    assert.ok(d.preview);assert.equal(d.deliveryOffer,null);assert.equal(d.preview.timingApproved,false);
    assert.equal(deliveryPolicy('custom-mug',11).Production,6);
    const p=store.catalog().find(p=>p.id==='custom-birthday-cake');
    assert.ok(quoteDelivery(p,{productId:p.id,quantity:1,budget:5000,deadline:'2026-11-27T18:59:00Z'},now).needsApproval);
    assert.throws(()=>store.createOrder('bypass',{productId:p.id,quantity:1,budget:5000,deadline:'2026-11-27T18:59:00Z',paymentMethod:'cod'},{now}),/Approve a feasible/);
    assert.equal(store.orders().length,0);
  }finally{store.close();}
});
test('HTTP delivery approval checks customer ownership and does not create the order',async()=>{
  const {server,store}=createApp(new Store(),'demo');await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${server.address().port}`;let cookie='';
  const post=async(path,body,useCookie=true)=>{
    const r=await fetch(base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',...(useCookie?{Cookie:cookie}:{})},body:JSON.stringify(body)});
    if(useCookie&&r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return r;
  };
  try{
    const session=await(await post('customer/conversation',{})).json();
    const d=await(await post('chat',{sessionId:session.id,text:'1 custom birthday cake budget 5000 today cod'})).json();assert.ok(d.deliveryOffer);
    const revision=store.session(session.id).revision;
    assert.equal((await post('approve-delivery',{sessionId:session.id,revision,offerId:d.deliveryOffer.id},false)).status,403);
    const approved=await(await post('approve-delivery',{sessionId:session.id,revision,offerId:d.deliveryOffer.id})).json();assert.ok(approved.preview);
    assert.equal(store.orders().length,0);
    const confirmed=await(await post('confirm',{sessionId:session.id,revision:approved.revision})).json();assert.ok(confirmed.id);
  }finally{await new Promise(r=>server.close(r));store.close();}
});
test('server overrides an LLM same-day promise with factual timing approval',async()=>{
  const store=new Store(),saved={...process.env},oldFetch=globalThis.fetch;let calls=0;
  Object.assign(process.env,{LLM_API_KEY:'fake',LLM_MODEL:'fake',LLM_BASE_URL:'https://delivery-test.invalid'});
  try{
    globalThis.fetch=async()=>Response.json({choices:[{message:++calls===1?{role:'assistant',tool_calls:[{id:'timing-call',type:'function',function:{name:'update_order_draft',arguments:JSON.stringify({productId:'custom-birthday-cake',quantity:1,budget:5000,deadline:'2026-11-27'})}}]}:{role:'assistant',content:'Ready! Guaranteed delivery today. Confirm now.'}}]});
    const r=await intakeMessage(store,makeIntake(store,'llm'),'live-timing','1 custom birthday cake budget 5000 today',{now:new Date('2026-11-27T10:00:00Z')});
    assert.equal(r.preview,null);assert.ok(r.deliveryOffer);assert.doesNotMatch(r.reply,/Guaranteed delivery today/);assert.match(r.reply,/Approve delivery time/);assert.equal(store.orders().length,0);
  }finally{store.close();process.env=saved;globalThis.fetch=oldFetch;}
});
