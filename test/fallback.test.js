import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.js';
import { makeIntake, intakeMessage, makeFulfillment, askFulfillment } from '../src/agents.js';
import { chatWithTools } from '../src/llm.js';
import { checkCooldown, recordLimit, retryTime, RateLimitError } from '../src/rate-limit.js';

test('Retry-After supports seconds and HTTP dates, defaults to sixty seconds, and expires', () => {
  const now = Date.now();
  assert.equal(retryTime(new Headers({'retry-after':'120'}), now), now + 120000);
  const later = new Date(now + 180000).toUTCString();
  assert.equal(retryTime(new Headers({'retry-after':later}), now), Date.parse(later));
  assert.equal(retryTime(new Headers(), now), now + 60000);
  const realNow = Date.now;
  try {
    Date.now = () => now;
    recordLimit('expiry-test', new Headers({'retry-after':'2'}));
    assert.throws(() => checkCooldown('expiry-test'), RateLimitError);
    Date.now = () => now + 2001;
    assert.doesNotThrow(() => checkCooldown('expiry-test'));
  } finally { Date.now = realNow; }
});

test('429 falls back, shares cooldown across agents, labels results, and retries live after expiry', async () => {
  const saved = {...process.env}, originalFetch = globalThis.fetch, realNow = Date.now;
  const store = new Store(); let calls = 0, clock = realNow();
  Object.assign(process.env, {LLM_API_KEY:'fake', LLM_MODEL:'fake', LLM_BASE_URL:'https://fallback-test.invalid/v1'});
  delete process.env.LLM_FALLBACK;
  try {
    Date.now = () => clock;
    globalThis.fetch = async () => { calls++; return new Response('{}', {status:429, headers:{'retry-after':'60'}}); };
    const graph = makeIntake(store,'llm');
    const r = await intakeMessage(store,graph,'fallback','2 custom mugs budget 2000 in 10 days, cod');
    assert.equal(r.preview.total,1300); assert.equal(r.fallback.reason,'rate_limit');
    assert.ok(r.trace.some(s => s.tool === 'offline_fallback'));
    assert.match(store.session('fallback').messages.at(-1).content,/Offline fallback/);
    const status = await askFulfillment(store,makeFulfillment(store,'llm'),'where is my order?');
    assert.equal(status.fallback.reason,'rate_limit'); assert.equal(calls,1);
    assert.equal(store.orders().length,0);
    clock += 61000;
    globalThis.fetch = async () => { calls++; return Response.json({choices:[{message:{role:'assistant',content:'Live service recovered.'}}]}); };
    const recovered = await askFulfillment(store,makeFulfillment(store,'llm'),'hello');
    assert.equal(recovered.fallback,null); assert.match(recovered.reply,/recovered/); assert.equal(calls,2);
  } finally { globalThis.fetch=originalFetch; Date.now=realNow; process.env=saved; store.close(); }
});

test('authentication failures and strict live rate limits are not converted to offline success', async () => {
  const saved={...process.env}, originalFetch=globalThis.fetch;
  const store=new Store();
  Object.assign(process.env,{LLM_API_KEY:'fake',LLM_MODEL:'fake',LLM_BASE_URL:'https://auth-test.invalid/v1'});
  try {
    globalThis.fetch=async()=>new Response('{}',{status:401});
    await assert.rejects(()=>chatWithTools([],[]),/HTTP 401/);
    process.env.LLM_BASE_URL='https://strict-test.invalid/v1'; process.env.LLM_FALLBACK='off';
    globalThis.fetch=async()=>new Response('{}',{status:429});
    await assert.rejects(()=>intakeMessage(store,makeIntake(store,'llm'),'strict','2 mugs'),RateLimitError);
    assert.equal(store.session('strict').messages.length,0);
  } finally {globalThis.fetch=originalFetch;process.env=saved;store.close();}
});
