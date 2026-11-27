import{test}from'node:test';
import assert from'node:assert/strict';
import{readFileSync}from'node:fs';
import{Store,assessRisk}from'../src/store.js';
import{extractDemo}from'../src/extraction.js';
import{makeIntake,intakeMessage}from'../src/agents.js';
import{quoteDelivery,policyFor,remainingDeliveryAt}from'../src/delivery.js';
import{createApp}from'../src/server.js';

const request=id=>({productId:id,quantity:1,budget:10000,deadline:'2026-11-27T18:59:00Z'});
test('ready-made and custom cakes are delivered the same day when ordered early',async()=>{
  const store=new Store(),now=new Date('2026-11-27T05:00:00Z');try{
    const graph=makeIntake(store);
    const ready=await intakeMessage(store,graph,'ready','1 ready-made cake budget 3000 today, cod',{now});
    assert.ok(ready.preview);assert.equal(ready.preview.productId,'birthday-cake');assert.equal(ready.preview.estimatedDeliveryAt,'2026-11-27T08:00:00.000Z');
    const custom=await intakeMessage(store,graph,'custom','1 custom birthday cake budget 6000 today, cod',{now});
    assert.ok(custom.preview);assert.equal(custom.deliveryOffer,null);assert.equal(custom.preview.estimatedDeliveryAt,'2026-11-27T13:00:00.000Z');
    assert.equal(custom.preview.fulfillmentHours.Production,5);
    const ambiguous=await intakeMessage(store,graph,'unspecified','1 birthday cake budget 6000 today, cod',{now});
    assert.equal(ambiguous.preview,null);assert.equal(store.session('unspecified').fields.productId,null);
    assert.match(ambiguous.reply,/Ready-made Birthday Cake/);assert.match(ambiguous.reply,/Custom Birthday Cake/);
    assert.doesNotMatch(ambiguous.reply,/Birthday Hamper/);
    const choice=await intakeMessage(store,graph,'unspecified','custom',{now});
    assert.equal(store.session('unspecified').fields.productId,'custom-birthday-cake');assert.ok(choice.preview);
  }finally{store.close();}
});
test('late cake requests move to next service day; estimates never deliver in the middle of the night',()=>{
  const store=new Store();try{
    const p=store.catalog().find(p=>p.id==='birthday-cake');
    const afternoon=quoteDelivery(p,request(p.id),new Date('2026-11-27T10:00:00Z'));
    assert.equal(afternoon.proposedAt,'2026-11-27T13:00:00.000Z');assert.equal(afternoon.needsApproval,false);
    const night=quoteDelivery(p,request(p.id),new Date('2026-11-27T16:00:00Z'));
    assert.equal(night.proposedAt,'2026-11-28T07:00:00.000Z');assert.equal(night.needsApproval,true);
    for(const p of store.catalog()){
      const q=quoteDelivery(p,request(p.id),new Date('2026-11-27T20:00:00Z'));
      const h=new Date(Date.parse(q.earliestAt)+5*3600000).getUTCHours();assert.ok(h>=9&&h<=21,p.id);
    }
  }finally{store.close();}
});
test('courier dispatch cutoff and Sunday calendar are distinct from shop preparation hours',()=>{
  const store=new Store();try{
    // No catalog product uses courier now, but products added later can, so the courier calendar is still tested.
    const courier={method:'courier',courierDays:1,cutoff:null,hours:{Confirmed:0.25,Production:1,Packed:0.25,Shipped:24,Delivered:0}};
    assert.equal(remainingDeliveryAt(courier,'Confirmed',new Date('2026-11-27T05:00:00Z')).toISOString(),'2026-11-28T11:00:00.000Z');
    assert.equal(remainingDeliveryAt(courier,'Confirmed',new Date('2026-11-27T16:00:00Z')).toISOString(),'2026-11-30T11:00:00.000Z');
    const policy=policyFor('birthday-cake');
    const order={id:'TEST',status:'Production',stage_at:'2026-11-27T15:55:00Z',deadline:'2026-12-05T18:59:00Z',fulfillmentPolicy:policy,fulfillmentHours:policy.hours};
    assert.equal(assessRisk(order,new Date('2026-11-28T03:00:00Z')).some(r=>r.kind==='stuck'),false);
    assert.equal(remainingDeliveryAt(policy,'Production',new Date('2026-11-28T04:00:00Z')).toISOString(),'2026-11-28T06:00:00.000Z');
  }finally{store.close();}
});
test('specific aliases resolve cake variants but multiple products and generic cakes stay ambiguous',()=>{
  const store=new Store();try{
    const products=store.catalog();
    assert.equal(extractDemo('2 ready-made birthday cakes',products).productId,'birthday-cake');
    assert.equal(extractDemo('1 custom cake',products).productId,'custom-birthday-cake');
    assert.equal(extractDemo('birthday cake',products).productId,null);
    assert.equal(extractDemo('custom mug or gift basket',products).productId,null);
  }finally{store.close();}
});
test('all 13 products have local photos and visible delivery metadata; stock/price survive metadata refresh',()=>{
  const store=new Store();try{
    assert.equal(store.catalog().length,13);
    for(const p of store.catalog()){
      assert.ok(p.deliveryInfo.label);assert.match(p.image,/^\/assets\/products\/[a-z-]+\.png$/);
      const bytes=readFileSync(new URL('../public'+p.image,import.meta.url));assert.equal(bytes.subarray(1,4).toString(),'PNG');
    }
    const legacy=store.catalog().find(p=>p.id==='birthday-cake');legacy.name='Birthday Cake';legacy.price=2700;
    store.db.prepare('UPDATE products SET data=?,stock=7 WHERE id=?').run(JSON.stringify(legacy),legacy.id);
    const p=store.catalog().find(p=>p.id===legacy.id);assert.equal(p.name,'Ready-made Birthday Cake');assert.equal(p.stock,7);assert.equal(p.price,2700);
  }finally{store.close();}
});
test('product photos are served through the fixed asset allowlist',async()=>{
  const{server,store}=createApp(new Store(),'demo');await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base=`http://127.0.0.1:${server.address().port}`;try{
    const response=await fetch(base+'/assets/products/birthday-cake.png');assert.equal(response.status,200);assert.equal(response.headers.get('content-type'),'image/png');
    assert.match(response.headers.get('cache-control'),/max-age/);
    assert.equal((await fetch(base+'/assets/products/not-a-product.png')).status,404);
  }finally{await new Promise(r=>server.close(r));store.close();}
});
