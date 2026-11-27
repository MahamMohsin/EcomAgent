import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/store.js';
import {makeIntake,intakeMessage,confirmOrder} from '../src/agents.js';
import {extractDemo} from '../src/extraction.js';

test('intake asks how to pay; bank transfer shows account details and waits for the seller',async()=>{
  const store=new Store();try{
    const graph=makeIntake(store);
    const first=await intakeMessage(store,graph,'pay','2 custom mugs budget 2000 in 10 days');
    assert.equal(first.preview,null);assert.match(first.reply,/cash on delivery \(COD\) or bank transfer/);
    assert.throws(()=>store.createOrder('pay',store.session('pay').fields),/payment method/);
    const second=await intakeMessage(store,graph,'pay','bank transfer');
    assert.ok(second.preview);assert.equal(second.preview.paymentMethod,'bank_transfer');assert.ok(second.preview.bankDetails.accountNumber);
    assert.match(second.reply,/bank transfer/);
    const order=confirmOrder(store,'pay',second.preview.revision);
    assert.equal(order.payment_method,'bank_transfer');assert.equal(order.payment_status,'awaiting_transfer');
    assert.equal(store.markPaid(order.id).payment_status,'paid');
    assert.throws(()=>store.markPaid(order.id),/already marked as paid/);
  }finally{store.close();}
});
test('cash on delivery becomes paid only when the order is delivered',()=>{
  const store=new Store();try{
    const order=store.createOrder('cod',{productId:'teddy-bear',quantity:1,budget:2000,deadline:new Date(Date.now()+10*86400000).toISOString(),paymentMethod:'cod'});
    assert.equal(order.payment_status,'collect_on_delivery');
    assert.throws(()=>store.markPaid(order.id),/cash on delivery/);
    for(const next of ['Production','Packed','Shipped'])store.transition(order.id,next);
    assert.equal(store.order(order.id).payment_status,'collect_on_delivery');
    assert.equal(store.transition(order.id,'Delivered').payment_status,'paid');
  }finally{store.close();}
});
test('payment words are understood in English and Roman Urdu',async()=>{
  const store=new Store();try{
    const p=store.catalog();
    assert.equal(extractDemo('cash on delivery please',p).paymentMethod,'cod');
    assert.equal(extractDemo('COD',p).paymentMethod,'cod');
    assert.equal(extractDemo('naqd dunga',p).paymentMethod,'cod');
    assert.equal(extractDemo('main bank transfer karunga',p).paymentMethod,'bank_transfer');
    assert.equal(extractDemo('easypaisa se',p).paymentMethod,'bank_transfer');
    assert.equal(extractDemo('cash ya bank?',p).paymentMethod,undefined);
    const roman=await intakeMessage(store,makeIntake(store),'ur','Mujhe 2 custom mugs chahiye budget 2000 in 10 days');
    assert.match(roman.reply,/Payment kaise karein ge/);
  }finally{store.close();}
});
