// Offline "brains" used in demo mode (no API key).
// They follow the SAME loop as the live LLM: look at the conversation and tool results,
// then either ask for tools or write the final reply. They are simple rules, not an LLM,
// and the app labels them as "offline demo".
import { extractDemo } from './extraction.js';
import { localizeOffline } from './language.js';
import {deliveryMessage} from './delivery.js';

let callCounter = 0;
const call = (name, args) => ({ id: `call_${++callCounter}`, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const ask = calls => ({ role: 'assistant', content: '', tool_calls: calls });
const say = content => ({ role: 'assistant', content });
const money = n => `Rs. ${Number(n).toLocaleString('en-PK')}`;
export const pkt = value => new Date(value).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const pktDate = value => new Date(value).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });

// Split the message list into: the latest user text, and the tool calls/results made since then.
export function currentTurn(messages) {
  let start = messages.length - 1;
  while (start >= 0 && messages[start].role !== 'user') start--;
  const userText = start >= 0 ? messages[start].content : '';
  const results = new Map(messages.slice(start + 1).filter(m => m.role === 'tool').map(m => [m.tool_call_id, JSON.parse(m.content)]));
  const calls = messages.slice(start + 1).filter(m => m.tool_calls).flatMap(m => m.tool_calls)
    .map(c => ({ name: c.function.name, args: JSON.parse(c.function.arguments || '{}'), result: results.get(c.id) }));
  return { userText, calls };
}

// Keep only the words that mean something in the catalog, e.g. "mujhe hampers chahiye" -> "hampers".
function catalogWords(text, catalog) {
  const stem = w => w.replace(/ies$/, 'y').replace(/(?<=x)es$/, '').replace(/s$/, '');
  const known = new Set(catalog.flatMap(p => [p.name, p.category, ...p.aliases].join(' ').toLowerCase().split(/[^a-z]+/)).filter(w => w.length > 2).map(stem));
  return text.toLowerCase().split(/[^a-z]+/).filter(w => known.has(stem(w))).join(' ');
}

/* ---------------- Intake planner ---------------- */

export function intakePlanner({ messages, ctx }) {
  const reply = content => say(localizeOffline(content, ctx.language));
  const { userText, calls } = currentTurn(messages);
  const catalog = ctx.store.catalog();
  const draftCall = calls.filter(c => c.name === 'update_order_draft').at(-1);
  const searchCall = calls.filter(c => c.name === 'search_catalog').at(-1);

  // Step 1: save what the customer said; if no product is known, also look for options.
  if (!calls.length) {
    const found = extractDemo(userText, catalog, {}, ctx.now);
    const cakeContext=(ctx.session.messages||[]).filter(m=>m.role==='user').slice(-3).some(m=>/\bcakes?\b/i.test(m.content));
    if(cakeContext && /^(?:custom|customized|customised|ready(?:[- ]made)?|readymade)(?:\s+(?:one|wala|please))?[.!?]*$/i.test(userText.trim())){
      found.productId=/^custom/i.test(userText.trim())?'custom-birthday-cake':'birthday-cake';
    }
    const args = Object.fromEntries(['productId', 'quantity', 'budget', 'deadline'].filter(k => k in found).map(k => [k, found[k]]));
    const merged = { ...ctx.session.fields, ...args };
    const next = [call('update_order_draft', args)];
    // Only search when there is something to search for (catalog words or a budget), not for "hello".
    if (!merged.productId && (catalogWords(userText, catalog) || args.budget || args.quantity || args.deadline)) {
      const perItem = merged.budget && merged.quantity > 0 ? Math.floor(merged.budget / merged.quantity) : merged.budget;
      next.push(call('search_catalog', { query: catalogWords(userText, catalog), ...(perItem > 0 ? { maxUnitPrice: perItem } : {}) }));
    }
    return ask(next);
  }

  // Step 2: product chosen but out of stock or over budget -> look for alternatives.
  const draft = draftCall?.result;
  if (draft && !searchCall && draft.saved.productId && draft.problems.some(p => /only \d+ available|above your/.test(p))) {
    const product = catalog.find(p => p.id === draft.saved.productId);
    const perItem = draft.saved.budget && draft.saved.quantity > 0 ? Math.floor(draft.saved.budget / draft.saved.quantity) : undefined;
    return ask([call('search_catalog', { query: product?.category || '', ...(perItem ? { maxUnitPrice: perItem } : {}) })]);
  }

  // Step 3: write the reply from the tool results.
  if (draft?.deliveryOffer) return say(deliveryMessage(draft.deliveryOffer,ctx.language));
  if (draft?.ready) {
    const s = draft.saved;
    return reply(`Ready to review: ${s.quantity} × ${s.product}, total ${money(draft.total)}. Delivery by ${pktDate(s.deadline)}. Press "Confirm & place order" to place it.`);
  }
  const lines = [];
  // Nothing new was understood from this message: say so honestly and show an example, instead of repeating the same questions.
  const understoodNothing = draftCall && Object.keys(draftCall.args).length === 0 && !searchCall;
  if (understoodNothing) {
    const s = draft?.saved || {};
    const have = [s.product && `product: ${s.product}`, s.quantity != null && `quantity: ${s.quantity}`, s.budget != null && `budget: ${money(s.budget)}`, s.deadline && `delivery: ${pktDate(s.deadline)}`].filter(Boolean);
    lines.push("Sorry, I couldn't understand that message (offline demo mode understands simple patterns only).");
    if (have.length) lines.push(`So far I have: ${have.join(', ')}.`);
    lines.push('Try writing it like: "2 custom mugs, budget 2000, by Friday" or "quantity 2, budget 2000, in 3 days".');
    return reply(lines.join('\n'));
  }
  const options = (searchCall?.result?.products || []).filter(p => p.id !== draft?.saved.productId).slice(0, 4);
  const productProblem = !draft?.saved.productId || draft.problems.some(p => /only \d+ available|above your/.test(p));
  // When the chosen product is over budget or out of stock, explain that first, then show alternatives.
  const choiceProblems = (draft?.problems || []).filter(p => /only \d+ available|above your/.test(p));
  if (draft?.saved.productId) lines.push(...choiceProblems);
  if (searchCall && productProblem) {
    if (options.length) {
      lines.push(draft?.saved.productId ? 'Here are some alternatives within your budget:' : 'Here are some options from our catalog that fit:');
      for (const p of options) lines.push(`• ${p.name} – ${money(p.price)} each (${p.stock} in stock)${p.deliveryInfo?.label?` · ${p.deliveryInfo.label}`:''}`);
      lines.push('Which one would you like?');
    } else lines.push('Sorry, I could not find a matching product in stock at that price.');
  }
  for (const problem of draft?.problems || []) {
    if (problem === 'Choose one specific catalog product.' && (searchCall || understoodNothing)) continue;
    if (draft?.saved.productId && choiceProblems.includes(problem)) continue;
    lines.push(problem);
  }
  return reply(lines.join('\n') || 'Could you tell me the product, quantity, total budget and delivery date?');
}

/* ---------------- Fulfillment: monitoring planner ---------------- */

const lateStages = ['Packed', 'Shipped'];
export function chooseAction(risk, now) {
  const hoursLeft = (new Date(risk.deadline) - now) / 3600000;
  if (risk.kind === 'deadline') {
    if (hoursLeft < 0) return 'contact_customer';
    return lateStages.includes(risk.status) ? 'prioritize_shipping' : 'expedite_production';
  }
  return { Confirmed: 'check_with_team', Production: 'expedite_production', Packed: 'prioritize_shipping', Shipped: 'check_with_team' }[risk.status] || 'monitor';
}
const actionText = {
  expedite_production: 'Move this order to the front of the production queue.',
  prioritize_shipping: 'Dispatch it with the next courier pickup.',
  contact_customer: 'Contact the customer and agree a new delivery time.',
  check_with_team: 'Check with the team why this stage has not moved.',
  monitor: 'Keep an eye on it.',
};

export function monitorPlanner({ messages, ctx }) {
  const { calls } = currentTurn(messages);
  const list = calls.find(c => c.name === 'list_at_risk_orders');
  const alerts = calls.filter(c => c.name === 'create_alert');
  if (!list) return ask([call('list_at_risk_orders', {})]);
  if (!alerts.length && list.result.count) {
    return ask(list.result.risks.map(risk => {
      const action = chooseAction(risk, ctx.now);
      const args = {
        orderId: risk.orderId, kind: risk.kind, recommendedAction: action,
        sellerMessage: `${risk.orderId} (${risk.product}, ${risk.status}): ${risk.message} ${actionText[action]}`,
      };
      if (risk.kind === 'deadline') args.customerMessage = risk.customerLanguage === 'ur-Latn'
        ? `Aapke order ${risk.orderId} (${risk.product}) mein dair ho rahi hai. Hamari team se nayi delivery timing confirm karne ke liye rabta karein. Dair ke liye maazrat.`
        : `Your order ${risk.orderId} (${risk.product}) is running behind schedule. Please contact our team to confirm an updated delivery time. We are sorry for the delay.`;
      return call('create_alert', args);
    }));
  }
  if (!list.result.count) return say('No new risks found. All active orders are on track.');
  const made = alerts.filter(a => a.result?.created).length;
  const refused = alerts.filter(a => a.result?.error).map(a => a.result.error);
  return say(`Reviewed ${list.result.count} risk(s) and created ${made} alert(s).${refused.length ? ` Not created: ${refused.join(' ')}` : ''}`);
}

/* ---------------- Fulfillment: status question planner ---------------- */

export function statusPlanner({ messages, ctx = {} }) {
  const reply = content => say(localizeOffline(content, ctx.language));
  const { userText, calls } = currentTurn(messages);
  const lookup = calls.find(c => c.name === 'get_order');
  const listing = calls.find(c => c.name === 'list_orders');
  if (!calls.length) {
    const id = userText.match(/\bEC-[a-z0-9]{8}\b/i)?.[0];
    if (id) return ask([call('get_order', { orderId: id.toUpperCase() })]);
    const status = ['Confirmed', 'Production', 'Packed', 'Shipped', 'Delivered'].find(s => userText.toLowerCase().includes(s.toLowerCase()));
    if (status && /how many|kitne|which|kaun|list/i.test(userText)) return ask([call('list_orders', { status })]);
    return reply('Please share the order ID (for example EC-1A2B3C4D) so I can check the exact order. I do not guess which order you mean.');
  }
  if (lookup) {
    const o = lookup.result;
    if (o.error) return reply(o.error);
    const risk = o.risks.length ? ` Attention: ${o.risks.map(r => r.message).join(' ')}` : '';
    return reply(`Order ${o.id} (${o.quantity} × ${o.product}) is currently ${o.status}, since ${pkt(o.inStatusSince)} PKT. Delivery deadline: ${pkt(o.deadline)} PKT.${o.nextStage ? ` Next stage: ${o.nextStage}.` : ''}${risk}`);
  }
  const l = listing.result;
  return reply(`There ${l.count === 1 ? 'is 1 order' : `are ${l.count} orders`} in ${listing.args.status}${l.count ? `: ${l.orders.map(o => o.id).join(', ')}` : ''}.`);
}
