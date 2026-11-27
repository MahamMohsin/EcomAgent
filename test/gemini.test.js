import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from '../src/store.js';
import {makeIntake,intakeMessage} from '../src/agents.js';
import {completion} from '../src/extraction.js';

test('Gemini compatible endpoint completes tool loop and preserves continuation metadata',async()=>{
  const saved={...process.env}, originalFetch=globalThis.fetch, store=new Store();
  const requests=[];
  Object.assign(process.env,{LLM_API_KEY:'test-gemini-key',LLM_MODEL:'gemini-3.5-flash-lite',LLM_BASE_URL:'https://generativelanguage.googleapis.com/v1beta/openai'});
  try{
    globalThis.fetch=async(url,options)=>{
      assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
      assert.equal(options.headers.Authorization,'Bearer test-gemini-key');
      const body=JSON.parse(options.body);requests.push(body);
      const message=requests.length===1 ? {
        role:'assistant',content:null,extra_content:{google:{thought_signature:'test-signature'}},
        tool_calls:[{id:'gemini-call',type:'function',extra_content:{google:{thought_signature:'tool-signature'}},function:{name:'update_order_draft',arguments:JSON.stringify({productId:'custom-mug',quantity:2,budget:2000,paymentMethod:'cod',deadline:new Date(Date.now()+10*86400000).toISOString().slice(0,10)})}}],
      } : {role:'assistant',content:'Please review your order and confirm.'};
      return Response.json({choices:[{message}]});
    };
    const result=await intakeMessage(store,makeIntake(store,'llm'),'gemini-test','2 custom mugs budget 2000 in 10 days');
    assert.equal(result.preview.total,1300);assert.equal(result.fallback,null);assert.equal(requests.length,2);
    assert.equal(requests[0].model,'gemini-3.5-flash-lite');
    const turn=requests[1].messages.find(m=>m.tool_calls?.length);
    assert.equal(turn.extra_content.google.thought_signature,'test-signature');
    assert.equal(turn.tool_calls[0].extra_content.google.thought_signature,'tool-signature');
    assert.equal(store.orders().length,0);
  }finally{globalThis.fetch=originalFetch;process.env=saved;store.close();}
});

test('Gemini baseline uses same configured endpoint and JSON response contract',async()=>{
  const saved={...process.env},originalFetch=globalThis.fetch;
  Object.assign(process.env,{LLM_API_KEY:'test-gemini-key',LLM_MODEL:'gemini-3.5-flash-lite',LLM_BASE_URL:'https://generativelanguage.googleapis.com/v1beta/openai/'});
  try{
    globalThis.fetch=async(url,options)=>{
      assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
      const body=JSON.parse(options.body);assert.equal(body.response_format.type,'json_object');
      return Response.json({choices:[{message:{content:'{"quantity":2}'}}]});
    };
    assert.deepEqual(await completion([{role:'user',content:'2 mugs'}]),{quantity:2});
  }finally{globalThis.fetch=originalFetch;process.env=saved;}
});
