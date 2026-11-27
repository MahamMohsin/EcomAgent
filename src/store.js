import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { catalog } from './catalog.js';
import {deliveryPolicy,productDeliveryInfo,quoteDelivery,approvedTiming,remainingDeliveryAt,expectedStageEnd,setCustomPolicy,makeCustomPolicy} from './delivery.js';
import {paymentProblem,initialPaymentStatus,paymentLabel,paymentStatusLabels} from './payment.js';

export const stages = ['Confirmed', 'Production', 'Packed', 'Shipped', 'Delivered'];
export const stageHours = { Confirmed: 4, Production: 24, Packed: 4, Shipped: 24, Delivered: 0 };
export class DomainError extends Error {}
export class Store {
  constructor(path = ':memory:') {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;
      CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY, data TEXT NOT NULL, stock INTEGER NOT NULL CHECK(stock>=0));
      CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, session_id TEXT UNIQUE NOT NULL, product_id TEXT REFERENCES products(id), quantity INTEGER NOT NULL, total INTEGER NOT NULL, deadline TEXT NOT NULL, status TEXT NOT NULL, stage_at TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY, order_id TEXT REFERENCES orders(id), status TEXT NOT NULL, at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS alerts(id TEXT PRIMARY KEY, order_id TEXT REFERENCES orders(id), kind TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL, acknowledged INTEGER DEFAULT 0, UNIQUE(order_id,kind));
      CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, agent TEXT NOT NULL, tool TEXT NOT NULL, detail TEXT NOT NULL, at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS pending_actions(id TEXT PRIMARY KEY, type TEXT NOT NULL, payload TEXT NOT NULL, summary TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL, decided_at TEXT);`);
    // Columns added for agent-written alerts. Older databases are upgraded in place.
    const alertColumns = this.db.prepare('PRAGMA table_info(alerts)').all().map(c => c.name);
    for (const [name, type] of [['action', 'TEXT'], ['customer_message', 'TEXT'], ['source', "TEXT DEFAULT 'agent'"]]) {
      if (!alertColumns.includes(name)) this.db.exec(`ALTER TABLE alerts ADD COLUMN ${name} ${type}`);
    }
    const orderColumns=this.db.prepare('PRAGMA table_info(orders)').all().map(c=>c.name);
    for(const column of ['requested_deadline','estimated_delivery','timing_approved_at','fulfillment_plan','payment_method','payment_status']) {
      if(!orderColumns.includes(column))this.db.exec('ALTER TABLE orders ADD COLUMN '+column+' TEXT');
    }
    const insert = this.db.prepare('INSERT OR IGNORE INTO products VALUES(?,?,?)');
    for (const p of catalog) insert.run(p.id, JSON.stringify(p), p.stock);
    // Products added by the seller keep their own preparation/delivery hours.
    for (const r of this.db.prepare('SELECT id,data FROM products').all()) {
      const data = JSON.parse(r.data);
      if (data.custom) setCustomPolicy(r.id, makeCustomPolicy(data.custom));
    }
  }
  close() { this.db.close(); }
  audit(agent, tool, detail) { this.db.prepare('INSERT INTO audit(agent,tool,detail,at) VALUES(?,?,?,?)').run(agent, tool, JSON.stringify(detail), new Date().toISOString()); }
  catalog() { return this.db.prepare('SELECT * FROM products').all().map(r => {
    const saved=JSON.parse(r.data), definition=catalog.find(p=>p.id===r.id);
    return {...saved, name:definition?.name || saved.name, aliases:definition?.aliases || saved.aliases,
      image:definition?.image || null, stock:r.stock,fulfillmentHours:deliveryPolicy(r.id),deliveryInfo:productDeliveryInfo(r.id)};
  }); }
  search(query = '') { return this.catalog().filter(p => [p.name, p.category, ...p.aliases].some(s => s.toLowerCase().includes(query.toLowerCase()))); }
  session(id) { const r = this.db.prepare('SELECT data FROM sessions WHERE id=?').get(id); return r ? JSON.parse(r.data) : { id, fields: {}, messages: [], revision: 0 }; }
  saveSession(s) { this.db.prepare('INSERT INTO sessions VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(s.id, JSON.stringify(s)); }
  order(id) {
    const o = this.db.prepare('SELECT * FROM orders WHERE id=?').get(id);
    if (!o) throw new DomainError('Order not found.');
    const plan=o.fulfillment_plan?JSON.parse(o.fulfillment_plan):null;
    return { ...o, payment_method:o.payment_method||'cod', payment_status:o.payment_status||'collect_on_delivery',
      paymentLabel:paymentLabel(o.payment_method||'cod'), paymentStatusLabel:paymentStatusLabels[o.payment_status||'collect_on_delivery'],
      ...(plan?{fulfillmentHours:plan.hours||plan,...(plan.policy?{fulfillmentPolicy:plan.policy}:{})}:{}), product: this.catalog().find(p => p.id === o.product_id)?.name, history: this.db.prepare('SELECT status,at FROM history WHERE order_id=? ORDER BY id').all(id) };
  }
  orders() { return this.db.prepare('SELECT id FROM orders ORDER BY created_at DESC').all().map(r => this.order(r.id)); }
  validate(fields, now = new Date()) {
    const p = this.catalog().find(p => p.id === fields.productId);
    const errors = [];
    if (!p) errors.push('Choose one specific catalog product.');
    if (!Number.isInteger(fields.quantity) || fields.quantity < 1 || fields.quantity > 1000) errors.push('How many items do you need? Enter a whole number from 1 to 1000.');
    if (!Number.isFinite(fields.budget) || fields.budget <= 0) errors.push('What is your total budget in PKR?');
    if (!fields.deadline || !Number.isFinite(Date.parse(fields.deadline))) errors.push('When do you need delivery? Use YYYY-MM-DD or a weekday.');
    else if (Date.parse(fields.deadline) <= now.getTime()) errors.push('Please choose a future delivery deadline.');
    if (p && Number.isInteger(fields.quantity)) {
      if (p.stock < fields.quantity) errors.push(`${p.name}: only ${p.stock} available. Choose another product or lower the quantity.`);
      if (Number.isFinite(fields.budget) && p.price * fields.quantity > fields.budget) errors.push(`Total is Rs. ${p.price * fields.quantity}, above your Rs. ${fields.budget} budget. Increase the budget or revise the order.`);
    }
    return { errors, product: p, total: p ? p.price * fields.quantity : null };
  }
  createOrder(sessionId, fields, {scenarioOnly=false,now=new Date()}={}) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const prior = this.db.prepare('SELECT id FROM orders WHERE session_id=?').get(sessionId);
      if (prior) { this.db.exec('COMMIT'); return this.order(prior.id); }
      const v = this.validate(fields,now);
      if (v.errors.length) throw new DomainError(v.errors.join(' '));
      const approval=this.session(sessionId).deliveryApproval;
      const accepted=approvedTiming(v.product,fields,approval,now);
      const schedule=accepted?approval:quoteDelivery(v.product,fields,now);
      if(!scenarioOnly && !accepted && (schedule.needsApproval || approval)) throw new DomainError('Approve a feasible delivery time before confirming this order.');
      if(!scenarioOnly && paymentProblem(fields)) throw new DomainError('Choose a payment method (cash on delivery or bank transfer) before confirming.');
      const paymentMethod=paymentProblem(fields)?'cod':fields.paymentMethod;
      const id = `EC-${randomUUID().slice(0, 8).toUpperCase()}`;
      const at = now.toISOString();
      this.db.prepare('UPDATE products SET stock=stock-? WHERE id=?').run(fields.quantity, fields.productId);
      this.db.prepare('INSERT INTO orders(id,session_id,product_id,quantity,total,deadline,status,stage_at,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(id, sessionId, fields.productId, fields.quantity, v.total, fields.deadline, 'Confirmed', at, at);
      this.db.prepare('UPDATE orders SET requested_deadline=?,estimated_delivery=?,timing_approved_at=?,fulfillment_plan=?,payment_method=?,payment_status=? WHERE id=?').run(accepted?approval.requestedAt:fields.deadline,schedule.earliestAt,accepted?approval.acceptedAt:null,JSON.stringify(schedule.policy?{hours:schedule.hours,policy:schedule.policy}:schedule.hours),paymentMethod,initialPaymentStatus(paymentMethod),id);
      this.db.prepare('INSERT INTO history(order_id,status,at) VALUES(?,?,?)').run(id, 'Confirmed', at);
      this.audit('Intake', 'create_order', { orderId: id });
      this.db.exec('COMMIT'); return this.order(id);
    } catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  transition(id, next) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const o = this.order(id);
      if (stages[stages.indexOf(o.status) + 1] !== next) throw new DomainError('Only the next fulfillment stage is permitted.');
      const at = new Date().toISOString();
      this.db.prepare('UPDATE orders SET status=?,stage_at=? WHERE id=?').run(next, at, id);
      this.db.prepare('INSERT INTO history(order_id,status,at) VALUES(?,?,?)').run(id, next, at);
      this.db.prepare('DELETE FROM alerts WHERE order_id=?').run(id);
      // Cash is collected by the rider, so a delivered COD order counts as paid.
      if(next==='Delivered' && o.payment_status==='collect_on_delivery')this.db.prepare("UPDATE orders SET payment_status='paid' WHERE id=?").run(id);
      this.audit('Fulfillment', 'update_order_status', { id, next });
      this.db.exec('COMMIT'); return this.order(id);
    } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }
  // Seller adds a new product (always through the Seller Assistant's Apply step).
  addProduct({ name, price, stock, category, prepHours = 1, deliveryHours = 2 }) {
    const clean = String(name || '').trim().replace(/\s+/g, ' ');
    const id = clean.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (clean.length < 3 || clean.length > 60 || !id) throw new DomainError('Product name must be 3–60 characters.');
    if (!Number.isInteger(price) || price < 50 || price > 1000000) throw new DomainError('Price must be a whole number of rupees from 50 to 1,000,000.');
    if (!Number.isInteger(stock) || stock < 0 || stock > 10000) throw new DomainError('Stock must be a whole number from 0 to 10,000.');
    if (!(prepHours >= 0.25 && prepHours <= 48) || !(deliveryHours >= 0.5 && deliveryHours <= 24)) throw new DomainError('Preparation must be 0.25–48 hours and delivery 0.5–24 hours.');
    if (this.catalog().some(p => p.id === id || p.name.toLowerCase() === clean.toLowerCase())) throw new DomainError(`A product called ${clean} already exists.`);
    const words = clean.toLowerCase();
    const product = { id, name: clean, price, stock, category: String(category || 'Gifts').trim().slice(0, 30) || 'Gifts', aliases: [...new Set([words, words.replace(/s$/, '')])], image: null, custom: { prepHours, deliveryHours } };
    setCustomPolicy(id, makeCustomPolicy(product.custom));
    this.db.prepare('INSERT INTO products VALUES(?,?,?)').run(id, JSON.stringify(product), stock);
    return this.catalog().find(p => p.id === id);
  }
  setStock(productId, stock) {
    if (!Number.isInteger(stock) || stock < 0 || stock > 10000) throw new DomainError('Stock must be a whole number from 0 to 10,000.');
    const result = this.db.prepare('UPDATE products SET stock=? WHERE id=?').run(stock, productId);
    if (!result.changes) throw new DomainError('Product not found.');
    return this.catalog().find(p => p.id === productId);
  }
  // Changes the Seller Assistant prepares. Nothing changes until the seller presses Apply.
  savePendingAction(type, payload, summary, now = new Date()) {
    const id = randomUUID();
    this.db.prepare('INSERT INTO pending_actions(id,type,payload,summary,created_at) VALUES(?,?,?,?,?)').run(id, type, JSON.stringify(payload), summary, now.toISOString());
    return { id, type, payload, summary, status: 'pending' };
  }
  pendingActions() {
    return this.db.prepare("SELECT * FROM pending_actions WHERE status='pending' ORDER BY created_at").all().map(a => ({ ...a, payload: JSON.parse(a.payload) }));
  }
  decideAction(id, apply, now = new Date()) {
    const row = this.db.prepare('SELECT * FROM pending_actions WHERE id=?').get(id);
    if (!row) throw new DomainError('Action not found.');
    if (row.status !== 'pending') throw new DomainError(`This action was already ${row.status}.`);
    let result = null;
    if (apply) {
      const p = JSON.parse(row.payload);
      if (row.type === 'status_update') result = this.transition(p.orderId, p.status);
      else if (row.type === 'payment_received') result = this.markPaid(p.orderId);
      else if (row.type === 'new_product') result = this.addProduct(p);
      else if (row.type === 'stock_update') result = this.setStock(p.productId, p.stock);
      else throw new DomainError('Unknown action type.');
      this.audit('Seller', `apply_${row.type}`, { actionId: id, ...p });
    }
    this.db.prepare('UPDATE pending_actions SET status=?,decided_at=? WHERE id=?').run(apply ? 'applied' : 'dismissed', now.toISOString(), id);
    return { id, type: row.type, status: apply ? 'applied' : 'dismissed', summary: row.summary, result };
  }
  // Seller confirms that a bank transfer arrived.
  markPaid(id) {
    const o = this.order(id);
    if (o.payment_status === 'paid') throw new DomainError(`${id} is already marked as paid.`);
    if (o.payment_method !== 'bank_transfer') throw new DomainError(`${id} is cash on delivery; it becomes paid when it is delivered.`);
    this.db.prepare("UPDATE orders SET payment_status='paid' WHERE id=?").run(id);
    this.audit('Seller', 'mark_payment_received', { id });
    return this.order(id);
  }
  // Insert an order directly at a given stage and time. Used only for demo data and evaluation scenarios.
  seedOrder({ id, sessionId, productId = 'custom-mug', quantity = 1, status, stage_at, deadline }) {
    const p = this.catalog().find(x => x.id === productId);
    if (!p || !stages.includes(status)) throw new DomainError('Invalid seed order.');
    this.db.prepare("INSERT INTO orders(id,session_id,product_id,quantity,total,deadline,status,stage_at,created_at,payment_method,payment_status) VALUES(?,?,?,?,?,?,?,?,?,'cod','collect_on_delivery')").run(id, sessionId || `seed-${id}`, productId, quantity, p.price * quantity, deadline, status, stage_at, stage_at);
    this.db.prepare('INSERT INTO history(order_id,status,at) VALUES(?,?,?)').run(id, status, stage_at);
    return this.order(id);
  }
  // Risks that are real (computed from stored times) but do not have an alert yet.
  newRisks(now = new Date()) {
    const existing = new Set(this.alerts().map(a => `${a.order_id}|${a.kind}`));
    return this.orders().flatMap(order => assessRisk(order, now).filter(r => !existing.has(`${order.id}|${r.kind}`)).map(r => ({ orderId: order.id, product: order.product, status: order.status, deadline: order.deadline, ...r })));
  }
  // Guarded alert creation: the agent writes the wording and picks the action,
  // but an alert is only accepted if the stored data really shows that risk.
  createAlert({ orderId, kind, sellerMessage, action, customerMessage }, now = new Date()) {
    const order = this.order(orderId);
    const risk = assessRisk(order, now).find(r => r.kind === kind);
    if (!risk) throw new DomainError(`No ${kind} risk exists for ${orderId} in stored data, so no alert was created.`);
    const message = String(sellerMessage || risk.message).slice(0, 600);
    const result = this.db.prepare('INSERT OR IGNORE INTO alerts(id,order_id,kind,message,created_at,action,customer_message,source) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(), orderId, kind, message, now.toISOString(), action || null, customerMessage ? String(customerMessage).slice(0, 600) : null, 'agent');
    return { created: Boolean(result.changes), duplicate: !result.changes, orderId, kind, facts: risk.message };
  }
  alerts() { return this.db.prepare('SELECT * FROM alerts ORDER BY created_at DESC').all(); }
  acknowledge(id) { const result = this.db.prepare('UPDATE alerts SET acknowledged=1 WHERE id=?').run(id); if (!result.changes) throw new DomainError('Alert not found.'); }
  activity() { return this.db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 30').all(); }
}

export function assessRisk(order, now = new Date()) {
  if (order.status === 'Delivered') return [];
  if(order.fulfillmentPolicy){
    const risks=[],policy=order.fulfillmentPolicy;
    const stageEnd=expectedStageEnd(policy,order.status,new Date(order.stage_at));
    if(+now>+stageEnd)risks.push({kind:'stuck',message:policy.method==='courier'&&order.status==='Shipped'
      ? 'Courier transit is overdue under the saved delivery policy.'
      : order.status+' has exceeded its expected working-hour duration (shop hours 9am–9pm PKT).'});
    if(Date.parse(order.deadline)<+remainingDeliveryAt(policy,order.status,now))risks.push({kind:'deadline',message:Date.parse(order.deadline)<+now?'Delivery deadline has passed.':'Remaining preparation and delivery may exceed the agreed deadline under the saved service calendar.'});
    return risks;
  }
  const duration=order.fulfillmentHours || stageHours;
  const age = (now - new Date(order.stage_at)) / 3600000;
  const remaining = stages.slice(stages.indexOf(order.status)).reduce((sum, s) => sum + duration[s], 0);
  const hoursLeft = (new Date(order.deadline) - now) / 3600000;
  const risks = [];
  if (age > duration[order.status]) risks.push({ kind: 'stuck', message: `${order.status} for ${Math.floor(age)} hours; expected at most ${duration[order.status]} hours.` });
  if (hoursLeft < remaining) risks.push({ kind: 'deadline', message: hoursLeft < 0 ? 'Delivery deadline has passed.' : `${Math.floor(hoursLeft)} hours until delivery; allow approximately ${remaining} hours for remaining stages.` });
  return risks;
}
