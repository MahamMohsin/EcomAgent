import http from 'node:http';
import { Access, AccessError } from './access.js';
import { providerStatus } from './rate-limit.js';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { Store, DomainError, stages } from './store.js';
import { bankDetails } from './payment.js';
import { makeIntake, makeFulfillment, makeSellerAssistant, intakeMessage, confirmOrder, approveDelivery, runMonitor, askFulfillment, askSellerAssistant, orderView } from './agents.js';

export function createApp(store = new Store(process.env.DB_PATH || 'data/ecomagent.sqlite'), mode = process.env.AGENT_MODE || 'demo') {
  if (!['demo', 'llm'].includes(mode)) throw new Error('AGENT_MODE must be demo or llm.');
  const access = new Access(store);
  const intake = makeIntake(store, mode);
  const fulfillment = makeFulfillment(store, mode);
  const assistant = makeSellerAssistant(store, mode);
  // Only one monitoring run at a time (timer, manual scan and demo loading can overlap).
  const scan = () => serialized('__monitor__', () => runMonitor(store, fulfillment));
  const locks = new Map();
  async function serialized(id, fn) {
    const prior = locks.get(id) || Promise.resolve();
    const work = prior.catch(() => {}).then(fn);
    locks.set(id, work);
    try { return await work; } finally { if (locks.get(id) === work) locks.delete(id); }
  }
  const server = http.createServer(async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      res.end(JSON.stringify(data));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      if (!url.pathname.startsWith('/api/')) {
        const assets = { '/': ['welcome.html', 'text/html; charset=utf-8'], '/shop': ['shop.html', 'text/html; charset=utf-8'], '/seller': ['index.html', 'text/html; charset=utf-8'], '/shop.js': ['shop.js', 'text/javascript'], '/seller.js': ['seller.js', 'text/javascript'], '/portal.css': ['portal.css', 'text/css'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'], '/theme.css': ['theme.css', 'text/css'] };
        for(const p of store.catalog())if(p.image && /^\/assets\/products\/[a-z0-9-]+\.png$/.test(p.image))assets[p.image]=[p.image.slice(1),'image/png'];
        const asset = assets[url.pathname];
        if (!asset || req.method !== 'GET') return send(404, { error: 'Page not found.' });
        const content = await readFile(new URL(`../public/${asset[0]}`, import.meta.url));
        res.writeHead(200, { 'Content-Type': asset[1], 'Cache-Control': asset[1]==='image/png'?'public, max-age=86400':'no-cache', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'" });
        return res.end(content);
      }
      if (req.method === 'GET') {
        if (url.pathname === '/api/auth/me') return send(200, {configured:access.configured(), seller:!!access.identity(req,'seller')});
        if (url.pathname === '/api/customer/state') { access.customer(req,res); return send(200,{mode,fallback:providerStatus(),catalog:store.catalog(),orders:access.customerOrders(req),bank:bankDetails}); }
        if (url.pathname === '/api/state') access.seller(req);
        if (url.pathname === '/api/state') return send(200, { mode, fallback: providerStatus(), catalog: store.catalog(), orders: store.orders(), alerts: store.alerts(), activity: store.activity(), stages, pendingActions: store.pendingActions() });
        const sessionMatch = url.pathname.match(/^\/api\/sessions\/([a-zA-Z0-9-]{1,80})$/);
        if (sessionMatch) { access.requireOwner(req,sessionMatch[1]); return send(200,store.session(sessionMatch[1])); }
        return send(404, { error: 'Endpoint not found.' });
      }
      if (req.method !== 'POST') return send(405, { error: 'Method not supported.' });
      // Reject cross-site form requests and cross-origin browser mutations.
      if (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) return send(403, { error: 'Cross-origin requests are not permitted.' });
      if (!req.headers['content-type']?.startsWith('application/json')) return send(415, { error: 'Use application/json.' });
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (Buffer.byteLength(raw) > 16000) return send(413, { error: 'Request is too large.' }); }
      let body;
      try { body = JSON.parse(raw || '{}'); } catch { return send(400, { error: 'Invalid JSON.' }); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new DomainError('Expected an object.');
      if (['/api/status','/api/payment-received','/api/fulfillment','/api/scan','/api/acknowledge','/api/demo','/api/assistant','/api/assistant/apply','/api/assistant/dismiss'].includes(url.pathname)) access.seller(req);
      if (url.pathname === '/api/auth/setup') { access.setup(req,body.password); access.issue(req,res,'seller'); return send(200,{ok:true}); }
      if (url.pathname === '/api/auth/login') { access.login(req,body.password); access.issue(req,res,'seller'); return send(200,{ok:true}); }
      if (url.pathname === '/api/auth/logout') { access.logout(req,res); return send(200,{ok:true}); }
      if (url.pathname === '/api/customer/conversation') {
        const hash=access.customer(req,res);
        const id=typeof body.sessionId==='string' && access.owns(hash,body.sessionId) ? body.sessionId : randomUUID();
        if (!access.owns(hash,id)) access.registerConversation(hash,id);
        return send(200,store.session(id));
      }
      if (url.pathname === '/api/customer/status') {
        const order=store.order(String(body.orderId)); access.requireOwner(req,order.session_id);
        return send(200,orderView(store,order.id));
      }
      if (url.pathname === '/api/chat') {
        if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 2000) throw new DomainError('Enter a message of 1–2000 characters.');
        const id = body.sessionId || randomUUID();
        if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(id)) throw new DomainError('Invalid session ID.');
        access.requireOwner(req,id);
        return send(200, await serialized(id, () => intakeMessage(store, intake, id, body.text.trim())));
      }
      if (url.pathname === '/api/approve-delivery') {
        if(typeof body.sessionId!=='string')throw new DomainError('Session is required.');
        access.requireOwner(req,body.sessionId);
        return send(200,await serialized(body.sessionId,()=>approveDelivery(store,body.sessionId,body.revision,body.offerId)));
      }
      if (url.pathname === '/api/confirm') {
        if (typeof body.sessionId !== 'string') throw new DomainError('Session is required.');
        access.requireOwner(req,body.sessionId);
        return send(200, await serialized(body.sessionId, () => confirmOrder(store, body.sessionId, body.revision)));
      }
      if (url.pathname === '/api/status') return send(200, store.transition(String(body.orderId), body.status));
      if (url.pathname === '/api/payment-received') return send(200, store.markPaid(String(body.orderId)));
      if (url.pathname === '/api/fulfillment') {
        // Seller clicked "View order": plain database read.
        if (body.orderId) return send(200, orderView(store, String(body.orderId)));
        // Natural-language question: the Fulfillment Agent decides which read tools to use.
        if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 2000) throw new DomainError('Ask a question of 1–2000 characters.');
        return send(200, await askFulfillment(store, fulfillment, body.text.trim()));
      }
      if (url.pathname === '/api/assistant') {
        if (typeof body.text !== 'string' || !body.text.trim() || body.text.length > 2000) throw new DomainError('Write a message of 1–2000 characters.');
        const history = Array.isArray(body.history) ? body.history.filter(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string' && m.content.length <= 2000).slice(-6) : [];
        return send(200, await serialized('__assistant__', () => askSellerAssistant(store, assistant, body.text.trim(), { history })));
      }
      if (url.pathname === '/api/assistant/apply' || url.pathname === '/api/assistant/dismiss') {
        if (typeof body.actionId !== 'string') throw new DomainError('Action is required.');
        return send(200, await serialized('__assistant__', () => store.decideAction(body.actionId, url.pathname.endsWith('/apply'))));
      }
      if (url.pathname === '/api/scan') return send(200, await scan());
      if (url.pathname === '/api/acknowledge') { store.acknowledge(String(body.alertId)); return send(200, { ok: true }); }
      if (url.pathname === '/api/demo') {
        const existing = store.db.prepare("SELECT id FROM orders WHERE session_id LIKE 'demo-%'").all();
        if (existing.length) throw new DomainError('Demo orders are already loaded.');
        const now = Date.now();
        for (const [index, productId] of ['birthday-hamper', 'custom-mug', 'chocolate-box'].entries()) {
          const order = store.createOrder(`demo-${index}`, { productId, quantity: index + 1, budget: 10000, deadline: new Date(now + (index === 1 ? 8 : 96) * 3600000).toISOString() },{scenarioOnly:true});
          if (index === 1) {
            store.transition(order.id, 'Production');
            const old = new Date(now - 30 * 3600000).toISOString();
            store.db.prepare('UPDATE orders SET stage_at=?,created_at=? WHERE id=?').run(old, old, order.id);
            store.db.prepare('UPDATE history SET at=? WHERE order_id=?').run(old, order.id);
          }
          if (index === 2) { store.transition(order.id, 'Production'); store.transition(order.id, 'Packed'); }
        }
        const result = await scan(); return send(200, { ok: true, scan: result });
      }
      return send(404, { error: 'Endpoint not found.' });
    } catch (e) {
      if (e instanceof AccessError) return send(e.status,{error:e.message});
      if (e instanceof DomainError) return send(400, { error: e.message });
      console.error(`${new Date().toISOString()} ${req.method} ${req.url}: ${e.name}`);
      return send(502, { error: 'The operation could not complete. Check server/model configuration and try again. No order is confirmed until you receive an order ID.' });
    }
  });
  return { server, store, scan };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { server, store, scan } = createApp();
  const runScan = () => scan().catch(e => console.error('Monitoring failed:', e.message));
  const timer = setInterval(runScan, 60000);
  timer.unref();
  runScan();
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  server.listen(port, host, () => console.log(`EcomAgent running at http://${host}:${port} (${process.env.AGENT_MODE || 'demo'} mode)`));
  const shutdown = () => { clearInterval(timer); server.close(() => { store.close(); process.exit(0); }); };
  process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown);
}
