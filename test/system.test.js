import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Store, assessRisk } from '../src/store.js';
import { makeIntake, intakeMessage, confirmOrder, makeFulfillment, runMonitor, askFulfillment } from '../src/agents.js';
import { extractDemo, deadlineFromText } from '../src/extraction.js';
import { runTool, monitorTools } from '../src/tools.js';
import { createApp } from '../src/server.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const future = () => new Date(Date.now() + 10 * 86400000).toISOString();
const valid = () => ({ productId: 'birthday-hamper', quantity: 3, budget: 5000, deadline: future(), paymentMethod: 'cod' });
const tools = trace => trace.map(s => s.tool);

/* ---------- Intake Agent ---------- */

test('clarification retains fields, stale preview is rejected, confirmation is idempotent', async () => {
  const s = new Store(); const graph = makeIntake(s);
  try {
    const a = await intakeMessage(s, graph, 'conversation', 'Mujhe 2 custom mugs chahiye');
    assert.equal(a.preview, null); assert.match(a.reply, /budget/);
    const date = future().slice(0, 10);
    const b = await intakeMessage(s, graph, 'conversation', `budget 2000 by ${date}, cod`);
    assert.equal(b.preview.quantity, 2); assert.equal(b.preview.total, 1300);
    assert.throws(() => confirmOrder(s, 'conversation', b.preview.revision - 1), /preview changed/);
    const o = confirmOrder(s, 'conversation', b.preview.revision);
    assert.equal(confirmOrder(s, 'conversation', b.preview.revision).id, o.id);
    assert.equal(s.orders().length, 1); assert.equal(s.catalog().find(p => p.id === 'custom-mug').stock, 48);
  } finally { s.close(); }
});

test('vague request: agent saves budget and searches the catalog for options within budget', async () => {
  const s = new Store();
  try {
    const r = await intakeMessage(s, makeIntake(s), 'vague', 'mujhe ammi ke liye kuch gift chahiye, 3000 tak');
    assert.deepEqual(tools(r.trace), ['update_order_draft', 'search_catalog']);
    assert.equal(s.session('vague').fields.budget, 3000);
    assert.match(r.reply, /Aap kaunsa product lena chahein ge/);
    assert.doesNotMatch(r.reply, /Premium Hamper|Eid Hamper/); // over budget / out of stock
  } finally { s.close(); }
});

test('out-of-stock product: agent looks for alternatives in the same category', async () => {
  const s = new Store();
  try {
    const r = await intakeMessage(s, makeIntake(s), 'eid', `2 eid hampers budget 7000 by ${future().slice(0, 10)}`);
    assert.deepEqual(tools(r.trace), ['update_order_draft', 'search_catalog']);
    assert.match(r.reply, /alternatives/); assert.match(r.reply, /Birthday Hamper/);
    assert.equal(r.preview, null);
  } finally { s.close(); }
});

test('invalid and out-of-stock requests cannot mutate stock or create orders', () => {
  const s = new Store();
  try {
    for (const fields of [{ ...valid(), quantity: -1 }, { ...valid(), quantity: 1.5 }, { ...valid(), budget: 100 }, { ...valid(), productId: 'eid-hamper' }, { ...valid(), deadline: '2000-01-01' }, { ...valid(), productId: "'; DROP TABLE products;--" }]) assert.throws(() => s.createOrder('bad', fields));
    assert.equal(s.orders().length, 0); assert.equal(s.catalog()[0].stock, 30);
  } finally { s.close(); }
});

test('stock is rechecked after another session consumes it', () => {
  const s = new Store();
  try { s.createOrder('first', { ...valid(), quantity: 30, budget: 50000 }); assert.throws(() => s.createOrder('second', valid()), /only 0 available/); assert.equal(s.orders().length, 1); } finally { s.close(); }
});

/* ---------- Fulfillment Agent ---------- */

test('only forward adjacent transitions and timestamp history are permitted', () => {
  const s = new Store();
  try { const o = s.createOrder('x', valid()); assert.throws(() => s.transition(o.id, 'Shipped')); s.transition(o.id, 'Production'); assert.throws(() => s.transition(o.id, 'Confirmed')); assert.equal(s.order(o.id).history.length, 2); } finally { s.close(); }
});

test('monitor agent writes alerts with an action, deduplicates, and completed orders have no risk', async () => {
  const s = new Store(); const agents = makeFulfillment(s);
  try {
    const o = s.createOrder('x', valid()); const now = new Date(Date.now() + 11 * 86400000);
    const first = await runMonitor(s, agents, { now });
    assert.equal(first.created, 2);
    assert.deepEqual(tools(first.trace), ['list_at_risk_orders', 'create_alert', 'create_alert']);
    const deadline = s.alerts().find(a => a.kind === 'deadline');
    assert.equal(deadline.action, 'contact_customer'); assert.ok(deadline.customer_message);
    assert.equal((await runMonitor(s, agents, { now })).created, 0);
    s.acknowledge(s.alerts()[0].id); assert.equal(s.alerts().filter(a => a.acknowledged).length, 1);
    for (const status of ['Production', 'Packed', 'Shipped', 'Delivered']) s.transition(o.id, status);
    assert.equal(assessRisk(s.order(o.id), now).length, 0); assert.equal(s.alerts().length, 0);
  } finally { s.close(); }
});

test('create_alert tool refuses a risk that the stored data does not show', async () => {
  const s = new Store();
  try {
    const o = s.createOrder('x', valid());
    const result = await runTool(monitorTools, 'create_alert', JSON.stringify({ orderId: o.id, kind: 'stuck', sellerMessage: 'Made-up delay', recommendedAction: 'monitor' }), { store: s, now: new Date() });
    assert.match(result.error, /No stuck risk exists/); assert.equal(s.alerts().length, 0);
    const notAllowed = await runTool(monitorTools, 'update_order_status', '{}', { store: s, now: new Date() });
    assert.match(notAllowed.error, /not allowed/);
  } finally { s.close(); }
});

test('status agent reads the order it is asked about and never guesses without an ID', async () => {
  const s = new Store(); const agents = makeFulfillment(s);
  try {
    const o = s.createOrder('x', valid());
    const answer = await askFulfillment(s, agents, `Mera order ${o.id.toLowerCase()} kahan hai?`);
    assert.deepEqual(tools(answer.trace), ['get_order']); assert.equal(answer.order.id, o.id); assert.match(answer.reply, /Confirmed/);
    const noId = await askFulfillment(s, agents, 'Where is my order?');
    assert.equal(noId.order, null); assert.match(noId.reply, /order ID/);
  } finally { s.close(); }
});

/* ---------- Live LLM path (tested with a fake OpenAI-compatible server) ---------- */

test('live mode runs the LLM tool loop: model calls a tool, gets the result, then replies', async () => {
  const requests = [];
  const fake = http.createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c;
    const body = JSON.parse(raw); requests.push(body);
    const last = body.messages.at(-1);
    const message = last.role === 'tool'
      ? { role: 'assistant', content: 'Ready: 2 custom mugs, total Rs. 1300. Please press Confirm.' }
      : { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'update_order_draft', arguments: JSON.stringify({ productId: 'custom-mug', quantity: 2, budget: 2000, paymentMethod: 'cod', deadline: future().slice(0, 10) }) } }] };
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ choices: [{ message }] }));
  });
  await new Promise(r => fake.listen(0, '127.0.0.1', r));
  const saved = { ...process.env };
  Object.assign(process.env, { LLM_API_KEY: 'test-key', LLM_MODEL: 'fake-model', LLM_BASE_URL: `http://127.0.0.1:${fake.address().port}` });
  const s = new Store();
  try {
    const r = await intakeMessage(s, makeIntake(s, 'llm'), 'live', 'do mug chahiye 2 hazar tak');
    assert.equal(requests.length, 2);
    assert.deepEqual(requests[0].tools.map(t => t.function.name), ['search_catalog', 'update_order_draft']);
    assert.equal(requests[0].messages[0].role, 'system');
    assert.deepEqual(tools(r.trace), ['update_order_draft']);
    assert.equal(r.preview.total, 1300); // preview is computed by server code, not taken from model text
    assert.match(r.reply, /Confirm/);
  } finally { process.env = saved; s.close(); await new Promise(r => fake.close(r)); }
});

/* ---------- Persistence, extraction, HTTP ---------- */

test('SQLite state survives reopening', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ecomagent-')); const path = join(dir, 'state.sqlite'); let s = new Store(path); const o = s.createOrder('persistent', valid()); s.close(); s = new Store(path);
  try { assert.equal(s.order(o.id).total, 4500); assert.equal(s.catalog()[0].stock, 27); } finally { s.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('ambiguous products and invalid dates are not silently accepted; Roman Urdu patterns work', () => {
  const s = new Store();
  try {
    assert.equal(extractDemo('2 hampers budget 5000 by Friday', s.catalog()).productId, null);
    assert.equal(extractDemo('2 mugs or 2 birthday hampers budget 5000 by Friday', s.catalog()).productId, null);
    assert.equal(deadlineFromText('2026-02-30'), null);
    assert.equal(deadlineFromText('tomorrow', new Date('2026-11-08T22:00:00Z')), '2026-11-10T18:59:00.000Z');
    const now = new Date('2026-11-08T07:00:00Z');
    const f = extractDemo('bhai teen mugs bhej do 2 hazar tak, jumma tak', s.catalog(), {}, now);
    assert.deepEqual(f, { productId: 'custom-mug', quantity: 3, budget: 2000, deadline: '2026-11-13T18:59:00.000Z' });
    assert.equal(extractDemo('3 teddies', s.catalog()).productId, 'teddy-bear');
  } finally { s.close(); }
});

test('typos, a leading quantity and "in 3 days" are understood; unclear text gets an honest reply', async () => {
  const s = new Store();
  try {
    const now = new Date('2026-11-27T11:52:00Z');
    assert.deepEqual(extractDemo('2 ,total busgt is 2000 and i need delivery in 3 days', s.catalog(), {}, now), { quantity: 2, budget: 2000, deadline: '2026-11-30T18:59:00.000Z' });
    assert.equal(extractDemo('i need 3, up to 3000, next week', s.catalog(), {}, now).quantity, 3);
    assert.equal(extractDemo('gift basket x2', s.catalog()).quantity, 2);
    assert.equal(extractDemo('gift basket', s.catalog()).budget, undefined); // "basket" is not a typo of "budget"
    const g = makeIntake(s);
    await intakeMessage(s, g, 'mugs', 'I want custom mugs');
    const r = await intakeMessage(s, g, 'mugs', `2 ,total busgt is 2000 and i need delivery in 10 days, cash`);
    assert.ok(r.preview); assert.equal(r.preview.total, 1300);
    const unclear = await intakeMessage(s, g, 'hello', 'hello there');
    assert.match(unclear.reply, /couldn't understand/); assert.deepEqual(unclear.trace.map(t => t.tool), ['update_order_draft']);
  } finally { s.close(); }
});

test('demo extraction preserves invalid quantities for validation and accepts numeric clarification', () => {
  const s = new Store();
  try {
    for (const quantity of [-2, 1.5]) { const fields = extractDemo(`${quantity} custom mugs budget 2000 by Friday`, s.catalog()); assert.equal(fields.quantity, quantity); assert.ok(s.validate(fields).errors.length); }
    assert.equal(extractDemo('3', s.catalog(), { productId: 'custom-mug' }).quantity, 3);
    assert.equal(extractDemo('by 2026-02-30', s.catalog(), { deadline: future() }).deadline, null);
  } finally { s.close(); }
});

test('HTTP workflow serves UI and validates mutations', async () => {
  const { server, store } = createApp(new Store(), 'demo'); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const cookies = new Map();
  const post = async (path,body,headers={}) => { const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Cookie:[...cookies.values()].join('; '),...headers},body:JSON.stringify(body)}); const c=r.headers.get('set-cookie')?.split(';')[0]; if(c)cookies.set(c.split('=')[0],c); return r; };
  try {
    assert.equal((await fetch(base + '/')).status, 200);
    assert.equal((await post('/api/chat', { text: 'hello' }, { Origin: 'https://other.example' })).status, 403);
    assert.equal((await post('/api/chat', { text: '' })).status, 400);
    await post('/api/auth/setup',{password:'integration-password-123'});
    const conversation=await(await post('/api/customer/conversation',{})).json();
    const r = await (await post('/api/chat', { sessionId:conversation.id, text: `3 birthday hampers budget 5000 by ${future().slice(0, 10)}, cod` })).json();
    assert.ok(r.preview); assert.ok(r.trace.length);
    const o = await (await post('/api/confirm', { sessionId: r.sessionId, revision: r.preview.revision })).json(); assert.equal(o.total, 4500);
    const status = await (await post('/api/fulfillment', { orderId: o.id })).json(); assert.match(status.reply, /Confirmed/);
    const query = await (await post('/api/fulfillment', { text: `Mera order ${o.id} kahan hai?` })).json(); assert.equal(query.order.id, o.id); assert.match(query.reply, /Confirmed/);
    assert.equal((await post('/api/status', { orderId: o.id, status: 'Delivered' })).status, 400);
    const demo = await (await post('/api/demo', {})).json(); assert.equal(demo.ok, true);
    const state = await (await fetch(base + '/api/state',{headers:{Cookie:[...cookies.values()].join('; ')}})).json(); assert.equal(state.orders.length, 4); assert.equal(state.alerts.length, 2);
    assert.ok(state.alerts.every(a => a.action));
  } finally { await new Promise(resolve => server.close(resolve)); store.close(); }
});
