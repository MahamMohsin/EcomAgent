import {test} from 'node:test';
import assert from 'node:assert/strict';
import {replyLanguage} from '../src/language.js';
import {Store} from '../src/store.js';
import {makeIntake,intakeMessage,makeFulfillment,askFulfillment,confirmOrder,runMonitor} from '../src/agents.js';

test('language follows latest message, retains neutral replies, and supports explicit switch',()=>{
  assert.equal(replyLanguage('I need two mugs','ur-Latn'),'en');
  assert.equal(replyLanguage('Mujhe 2 mugs chahiye'),'ur-Latn');
  assert.equal(replyLanguage('2000','ur-Latn'),'ur-Latn');
  assert.equal(replyLanguage('reply in English please','ur-Latn'),'en');
  assert.equal(replyLanguage('please reply in Roman Urdu'),'ur-Latn');
  assert.equal(replyLanguage('Hello'),'en');
});
test('offline conversation changes language without changing stored order facts',async()=>{
  const store=new Store();try{
    const graph=makeIntake(store);
    const english=await intakeMessage(store,graph,'language','I need 2 custom mugs');
    assert.equal(english.language,'en');assert.match(english.reply,/What is your total budget/);
    const roman=await intakeMessage(store,graph,'language','budget 2000, jumma tak, cod');
    assert.equal(roman.language,'ur-Latn');assert.match(roman.reply,/Order review karein/);assert.equal(roman.preview.total,1300);
    const switched=await intakeMessage(store,graph,'language','Please change quantity 3');
    assert.equal(switched.language,'en');assert.match(switched.reply,/Ready to review/);assert.equal(switched.preview.total,1950);
    assert.equal(store.session('language').language,'en');
  }finally{store.close();}
});
test('offline fulfillment answers in requested language and keeps status labels',async()=>{
  const store=new Store();try{
    const agents=makeFulfillment(store);
    const roman=await askFulfillment(store,agents,'Mera order kahan hai?');
    assert.match(roman.reply,/Order ID batayein/);
    const english=await askFulfillment(store,agents,'Where is my order?');assert.match(english.reply,/Please share the order ID/);
  }finally{store.close();}
});
test('live prompt specifies English after Roman Urdu history and keeps tool flow intact',async()=>{
  const saved={...process.env},oldFetch=globalThis.fetch,store=new Store();
  Object.assign(process.env,{LLM_API_KEY:'fake',LLM_MODEL:'fake',LLM_BASE_URL:'https://language-test.invalid'});
  try{
    await intakeMessage(store,makeIntake(store),'switch','Mujhe mugs chahiye');
    globalThis.fetch=async(url,options)=>{
      const body=JSON.parse(options.body);assert.match(body.messages[0].content,/REPLY LANGUAGE FOR THIS TURN: English/);
      return Response.json({choices:[{message:{content:'What is your total budget and delivery date?'}}]});
    };
    const result=await intakeMessage(store,makeIntake(store,'llm'),'switch','I need two mugs please');
    assert.equal(result.language,'en');assert.doesNotMatch(result.reply,/mujhe|chahiye|Assalam/);
  }finally{store.close();process.env=saved;globalThis.fetch=oldFetch;}
});
test('deadline alert customer draft follows stored customer language',async()=>{
  const store=new Store();try{
    const intake=makeIntake(store);
    const draft=await intakeMessage(store,intake,'alert-language','Mujhe 2 custom mugs chahiye budget 2000 in 10 days, cod');
    const order=confirmOrder(store,'alert-language',draft.preview.revision);
    const result=await runMonitor(store,makeFulfillment(store),{now:new Date(Date.parse(order.deadline)+3600000)});
    const alert=result.alerts.find(a=>a.kind==='deadline');assert.match(alert.customer_message,/Aapke order/);
    assert.ok(alert.customer_message.includes(order.id));
  }finally{store.close();}
});
