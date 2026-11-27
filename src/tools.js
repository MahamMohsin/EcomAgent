// Controlled tools. Agents can only act through these functions.
// Each tool checks its input and uses the database as the source of truth.
import { z } from 'zod';
import { assessRisk, stages, DomainError } from './store.js';
import {approvedTiming,quoteDelivery} from './delivery.js';
import {paymentProblem,paymentLabel,bankDetails} from './payment.js';

function defineTool(name, description, schema, run) {
  const { $schema, ...parameters } = z.toJSONSchema(schema);
  return { name, description, schema, parameters, run };
}

// Turn "teddies" / "mugs" / "boxes" into a simple root so plurals still match.
const stem = word => word.replace(/ies$/, 'y').replace(/(?<=x)es$/, '').replace(/s$/, '');
const GENERIC_WORDS = new Set(['gift', 'gifts', 'tohfa', 'tohfe', 'present', 'something', 'anything', 'kuch', 'item', 'items', 'product', 'products', 'for', 'my', 'a', 'an', 'the', 'ke', 'liye']);

export function searchProducts(catalog, { query = '', maxUnitPrice, inStockOnly = true } = {}) {
  const tokens = query.toLowerCase().split(/[^a-z]+/).filter(w => w && !GENERIC_WORDS.has(w)).map(stem);
  return catalog
    .map(p => {
      const words = [p.name, p.category, ...p.aliases].join(' ').toLowerCase().split(/[^a-z]+/).filter(Boolean).map(stem);
      const score = tokens.length ? tokens.filter(t => words.some(w => w === t || w.startsWith(t))).length : 1;
      return { p, score };
    })
    .filter(({ p, score }) => score > 0 && (!inStockOnly || p.stock > 0) && (maxUnitPrice == null || p.price <= maxUnitPrice))
    .filter(({score},_index,rows) => !tokens.length || score === Math.max(...rows.map(row=>row.score)))
    // Specific search: best match first, then cheaper. General "any gift" search: best items that fit the budget first.
    .sort((a, b) => b.score - a.score || (tokens.length ? a.p.price - b.p.price : b.p.price - a.p.price))
    .map(({ p }) => ({ id: p.id, name: p.name, price: p.price, stock: p.stock, category: p.category, deliveryInfo:p.deliveryInfo, image:p.image }));
}

// "2026-11-20" means 23:59 Pakistan time on that day.
export function normalizeDeadline(value) {
  if (value == null) return value;
  const text = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const d = new Date(`${text}T23:59:00+05:00`);
    return Number.isFinite(+d) && d.toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' }) === text ? d.toISOString() : 'invalid';
  }
  const d = new Date(text);
  return Number.isFinite(+d) ? d.toISOString() : 'invalid';
}

// Build the order brief shown to the customer. Returns null if anything is missing or invalid.
export function buildPreview(store, session, now) {
  const v = store.validate(session.fields, now);
  if (v.errors.length) { session.deliveryOffer=null; return null; }
  const accepted=approvedTiming(v.product,session.fields,session.deliveryApproval,now);
  const schedule=accepted?session.deliveryApproval:quoteDelivery(v.product,session.fields,now);
  if(!accepted && session.deliveryApproval && Date.parse(session.deliveryApproval.expiresAt)<=+now){
    schedule.needsApproval=true;
    schedule.requestedAt=session.deliveryApproval.requestedAt;
  }
  if (!accepted && schedule.needsApproval) {
    const old=session.deliveryOffer;
    session.deliveryOffer=old && old.fieldsKey===schedule.fieldsKey && Date.parse(old.expiresAt)>+now ? old : schedule;
    return null;
  }
  session.deliveryOffer=null;
  // Payment is asked last: the brief is ready only after the customer chooses COD or bank transfer.
  if (paymentProblem(session.fields)) return null;
  return { ...session.fields, product: v.product.name, paymentLabel:paymentLabel(session.fields.paymentMethod),
    ...(session.fields.paymentMethod==='bank_transfer'?{bankDetails}:{}), total: v.total, revision: session.revision,
    estimatedDeliveryAt:schedule.earliestAt,requestedDeadline:accepted?schedule.requestedAt:session.fields.deadline,
    fulfillmentHours:schedule.hours,timingApproved:accepted };
}

/* ---------------- Intake Agent tools ---------------- */

export const intakeTools = [
  defineTool(
    'search_catalog',
    'Search the shop catalog. Use it when the customer has not chosen one exact product, asks for suggestions, or when the chosen product is out of stock or over budget. Returns real products with price (PKR per item) and stock.',
    z.object({
      query: z.string().max(100).optional().describe('Words such as "hamper", "flowers", "bakery". Empty means all products.'),
      maxUnitPrice: z.number().positive().optional().describe('Highest price per item in PKR, e.g. budget divided by quantity.'),
    }),
    ({ query, maxUnitPrice }, ctx) => {
      const results = searchProducts(ctx.store.catalog(), { query, maxUnitPrice });
      return { count: results.length, products: results.slice(0, 6) };
    },
  ),
  defineTool(
    'update_order_draft',
    'Save the order details the customer has given so far and check them against the catalog, stock, budget and deadline. Call it every time the customer gives or changes product, quantity, budget, deadline or payment method. Leave out a field to keep its saved value; send null to clear it. It does NOT place the order; the customer must press Confirm.',
    z.object({
      productId: z.string().max(60).nullable().optional().describe('Exact catalog id, e.g. "custom-mug".'),
      quantity: z.number().nullable().optional(),
      budget: z.number().nullable().optional().describe('TOTAL budget for the whole order in PKR.'),
      deadline: z.string().max(40).nullable().optional().describe('Delivery date as YYYY-MM-DD (Pakistan time).'),
      paymentMethod: z.enum(['cod', 'bank_transfer']).nullable().optional().describe('"cod" = cash on delivery, "bank_transfer" = customer sends money to the shop bank account.'),
    }),
    (args, ctx) => {
      const fields = { ...ctx.session.fields };
      for (const key of ['productId', 'quantity', 'budget', 'deadline', 'paymentMethod']) {
        if (args[key] === undefined) continue;
        fields[key] = key === 'deadline' ? normalizeDeadline(args[key]) : args[key];
      }
      if (JSON.stringify(fields)!==JSON.stringify(ctx.session.fields)) {
        ctx.session.deliveryOffer=null; ctx.session.deliveryApproval=null;
      }
      ctx.session.fields = fields;
      const v = ctx.store.validate(fields, ctx.now);
      const preview=buildPreview(ctx.store,ctx.session,ctx.now);
      return {
        saved: { product: v.product?.name || null, productId: fields.productId ?? null, quantity: fields.quantity ?? null, budget: fields.budget ?? null, deadline: fields.deadline ?? null, paymentMethod: fields.paymentMethod ?? null },
        unitPrice: v.product?.price ?? null,
        total: v.product && Number.isInteger(fields.quantity) ? v.total : null,
        ready: !!preview,
        deliveryOffer:ctx.session.deliveryOffer || null,
        estimatedDeliveryAt:preview?.estimatedDeliveryAt || null,
        problems: [...v.errors, ...(paymentProblem(fields) ? [paymentProblem(fields)] : [])],
        ...(fields.paymentMethod === 'bank_transfer' ? { bankDetails } : {}),
      };
    },
  ),
];

/* ---------------- Fulfillment Agent tools ---------------- */

const orderSummary = (order, now) => ({
  id: order.id, product: order.product, quantity: order.quantity, total: order.total,
  status: order.status, inStatusSince: order.stage_at, deadline: order.deadline,
  payment: order.paymentLabel, paymentStatus: order.paymentStatusLabel,
  nextStage: stages[stages.indexOf(order.status) + 1] || null,
  history: order.history, risks: assessRisk(order, now),
});

export const recommendedActions = ['expedite_production', 'prioritize_shipping', 'contact_customer', 'check_with_team', 'monitor'];

// Read-only tools: used when someone asks about an order.
export const statusTools = [
  defineTool(
    'get_order',
    'Read one order from the database: status, time in the current stage, deadline, history and computed risks.',
    z.object({ orderId: z.string().max(40).describe('Order ID such as EC-1A2B3C4D.') }),
    ({ orderId }, ctx) => {
      const order = ctx.store.order(orderId.toUpperCase());
      return {...orderSummary(order, ctx.now), customerLanguage: ctx.store.session(order.session_id).language || 'en'};
    },
  ),
  defineTool(
    'list_orders',
    'List orders, optionally only one status. Use for questions like "how many orders are in Production?".',
    z.object({ status: z.enum(stages).optional() }),
    ({ status }, ctx) => {
      const orders = ctx.store.orders().filter(o => !status || o.status === status);
      return { count: orders.length, orders: orders.slice(0, 20).map(o => ({ id: o.id, product: o.product, status: o.status, deadline: o.deadline })) };
    },
  ),
];

// Monitoring tools: find real risks and write alerts.
export const monitorTools = [
  defineTool(
    'list_at_risk_orders',
    'List orders whose stored times show a delay (stuck in a stage too long) or a deadline risk, and that do not have an alert yet.',
    z.object({}),
    (_args, ctx) => {
      const risks = ctx.store.newRisks(ctx.now).map(risk => ({...risk, customerLanguage: ctx.store.session(ctx.store.order(risk.orderId).session_id).language || 'en'}));
      return { count: risks.length, risks };
    },
  ),
  statusTools[0],
  defineTool(
    'create_alert',
    'Create one seller alert for a real risk. You choose the wording, the recommended action and an optional short message the seller can send to the customer. The tool refuses if the stored data does not show that risk.',
    z.object({
      orderId: z.string().max(40),
      kind: z.enum(['stuck', 'deadline']),
      sellerMessage: z.string().min(5).max(600).describe('Clear note for the seller: what is wrong and why it matters.'),
      recommendedAction: z.enum(recommendedActions),
      customerMessage: z.string().max(600).optional().describe('Optional polite message for the customer, only when they should be told about a delay.'),
    }),
    (args, ctx) => ctx.store.createAlert({ orderId: args.orderId.toUpperCase(), kind: args.kind, sellerMessage: args.sellerMessage, action: args.recommendedAction, customerMessage: args.customerMessage }, ctx.now),
  ),
];

// Run one tool call safely. Bad input or rule violations come back as an error the agent can read.
export async function runTool(tools, name, rawArgs, ctx) {
  const tool = tools.find(t => t.name === name);
  if (!tool) return { error: `Tool ${name} is not allowed for this agent.` };
  let args;
  try { args = typeof rawArgs === 'string' ? JSON.parse(rawArgs || '{}') : (rawArgs || {}); }
  catch { return { error: 'Tool arguments were not valid JSON.' }; }
  const parsed = tool.schema.safeParse(args);
  if (!parsed.success) return { error: `Invalid arguments: ${parsed.error.issues.map(i => `${i.path.join('.') || 'input'} ${i.message}`).join('; ')}` };
  try { return await tool.run(parsed.data, ctx); }
  catch (e) {
    if (e instanceof DomainError) return { error: e.message };
    throw e;
  }
}

/* ---------------- Seller Assistant tools ---------------- */
// The Seller Assistant can read everything and PREPARE changes.
// A prepared change is saved as a pending action; it only happens when the seller presses Apply.

const findProduct = (catalog, text) => {
  const t = String(text || '').toLowerCase().trim();
  return catalog.find(p => p.id === t) || catalog.find(p => p.name.toLowerCase() === t)
    || catalog.find(p => p.aliases.some(a => a === t)) || null;
};

export const sellerTools = [
  statusTools[0],
  statusTools[1],
  defineTool(
    'list_products',
    'List catalog products with price, stock and delivery time. Includes out-of-stock products.',
    z.object({ query: z.string().max(100).optional() }),
    ({ query = '' }, ctx) => {
      const products = searchProducts(ctx.store.catalog(), { query, inStockOnly: false });
      return { count: products.length, products: products.slice(0, 20).map(p => ({ id: p.id, name: p.name, price: p.price, stock: p.stock, category: p.category, delivery: p.deliveryInfo?.label })) };
    },
  ),
  defineTool(
    'prepare_status_update',
    'Prepare moving an order to its NEXT fulfillment stage (Confirmed → Production → Packed → Shipped → Delivered). It does not change anything yet: the seller must press Apply.',
    z.object({ orderId: z.string().max(40), status: z.enum(stages) }),
    ({ orderId, status }, ctx) => {
      const order = ctx.store.order(orderId.toUpperCase());
      const next = stages[stages.indexOf(order.status) + 1];
      if (!next) throw new DomainError(`${order.id} is already Delivered.`);
      if (status !== next) throw new DomainError(`${order.id} is ${order.status}; it can only move to ${next} next (not ${status}).`);
      const action = ctx.store.savePendingAction('status_update', { orderId: order.id, status }, `Move ${order.id} (${order.quantity} × ${order.product}) from ${order.status} to ${status}`, ctx.now);
      ctx.prepared?.push(action);
      return { prepared: true, actionId: action.id, summary: action.summary, needsSellerApply: true };
    },
  ),
  defineTool(
    'prepare_payment_received',
    'Prepare marking a bank-transfer order as paid after the seller says the money arrived. The seller must press Apply.',
    z.object({ orderId: z.string().max(40) }),
    ({ orderId }, ctx) => {
      const order = ctx.store.order(orderId.toUpperCase());
      if (order.payment_status === 'paid') throw new DomainError(`${order.id} is already paid.`);
      if (order.payment_method !== 'bank_transfer') throw new DomainError(`${order.id} is cash on delivery; it becomes paid automatically when delivered.`);
      const action = ctx.store.savePendingAction('payment_received', { orderId: order.id }, `Mark bank transfer for ${order.id} (Rs. ${order.total}) as received`, ctx.now);
      ctx.prepared?.push(action);
      return { prepared: true, actionId: action.id, summary: action.summary, needsSellerApply: true };
    },
  ),
  defineTool(
    'prepare_new_product',
    'Prepare adding a new product to the catalog. Ask the seller for any missing name or price instead of guessing. The seller must press Apply.',
    z.object({
      name: z.string().min(3).max(60),
      price: z.number().int().min(50).max(1000000).describe('Price per item in PKR.'),
      stock: z.number().int().min(0).max(10000).default(10),
      category: z.string().max(30).default('Gifts').describe('e.g. Bakery, Hampers, Gifts, Flowers, Personalized, Home'),
      prepHours: z.number().min(0.25).max(48).default(1).describe('Working hours to prepare one batch.'),
      deliveryHours: z.number().min(0.5).max(24).default(2).describe('Rider delivery hours inside the city.'),
    }),
    (args, ctx) => {
      if (findProduct(ctx.store.catalog(), args.name)) throw new DomainError(`A product called ${args.name} already exists.`);
      const action = ctx.store.savePendingAction('new_product', args, `Add product "${args.name}" · Rs. ${args.price} · stock ${args.stock} · ${args.category} · prep ${args.prepHours}h + delivery ${args.deliveryHours}h`, ctx.now);
      ctx.prepared?.push(action);
      return { prepared: true, actionId: action.id, summary: action.summary, needsSellerApply: true };
    },
  ),
  defineTool(
    'prepare_stock_update',
    'Prepare setting the available stock of an existing product to a new number. The seller must press Apply.',
    z.object({ product: z.string().max(60).describe('Product id or name.'), stock: z.number().int().min(0).max(10000) }),
    ({ product, stock }, ctx) => {
      const p = findProduct(ctx.store.catalog(), product);
      if (!p) throw new DomainError(`Product "${product}" not found. Use list_products to see exact names.`);
      const action = ctx.store.savePendingAction('stock_update', { productId: p.id, stock }, `Set stock of ${p.name} from ${p.stock} to ${stock}`, ctx.now);
      ctx.prepared?.push(action);
      return { prepared: true, actionId: action.id, summary: action.summary, needsSellerApply: true };
    },
  ),
];
