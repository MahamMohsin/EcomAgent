const days = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
// Roman Urdu weekday names mapped to the same index as `days`.
const urduDays = [['itwar', 'itwaar'], ['somwar', 'somwaar', 'peer ko'], ['mangal'], ['budh'], ['jumeraat', 'jumerat'], ['jumma', 'jummah', 'juma'], ['hafta ko', 'saturday']];
export function deadlineFromText(text, now = new Date()) {
  const iso = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (iso) { const d = new Date(`${iso[1]}T23:59:00+05:00`); return Number.isFinite(+d) && d.toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' }) === iso[1] ? d.toISOString() : null; }
  const local = new Date(now.getTime() + 5 * 3600000);
  let offset;
  // "in 3 days", "3 din mein", "after 5 days"
  const inDays = text.match(/\b(?:in|within|after|next)?\s*(\d{1,2})\s*(?:days?|din)\b/);
  if (inDays) offset = Number(inDays[1]);
  else if (/\b(next week|agle hafte|agle hafta)\b/.test(text)) offset = 7;
  else if (/\b(day after tomorrow|parson|parso)\b/.test(text)) offset = 2;
  else if (/\b(tomorrow|kal)\b/.test(text)) offset = 1;
  else if (/\b(today|aaj)\b/.test(text)) offset = 0;
  else {
    let weekday = days.findIndex(day => text.includes(day));
    if (weekday < 0) weekday = urduDays.findIndex(names => names.some(name => new RegExp(`\\b${name}\\b`).test(text)));
    if (weekday < 0) return null;
    offset = (weekday - local.getUTCDay() + 7) % 7 || 7;
  }
  local.setUTCDate(local.getUTCDate() + offset);
  return new Date(`${local.toISOString().slice(0, 10)}T23:59:00+05:00`).toISOString();
}

// Number of single-letter edits between two words (used to accept typos like "busgt" for "budget").
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
const fixBudgetTypos = text => text.replace(/\b[a-z]{4,7}\b/g, w => (w !== 'budget' && w[0] === 'b' && !['basket', 'baskets', 'bouquet', 'bucket'].includes(w) && editDistance(w, 'budget') <= 2) || ['bajat', 'bajet'].includes(w) ? 'budget' : w);

export function extractDemo(text, products, prior = {}, now = new Date()) {
  const t = fixBudgetTypos(text.toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1'));
  const fields = { ...prior };
  const aliasPattern = alias => {
    const safe = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Accept simple plurals: mug/mugs, box/boxes, teddy/teddies.
    return new RegExp(`\\b${safe.endsWith('y') ? `${safe.slice(0, -1)}(?:y|ies)` : `${safe}(?:s|es)?`}\\b`);
  };
  // Prefer a specific alias only over generic matches contained in the same phrase.
  // Separate products joined by "or" stay ambiguous; bare cake matches both variants.
  const hits=products.flatMap(p=>p.aliases.flatMap(a=>{const m=aliasPattern(a).exec(t);return m?[{id:p.id,start:m.index,end:m.index+m[0].length}]:[];}));
  const surviving=hits.filter(h=>!hits.some(other=>other.id!==h.id && other.start<=h.start && other.end>=h.end && other.end-other.start>h.end-h.start));
  const ids=new Set(surviving.map(h=>h.id));
  const matches=products.filter(p=>ids.has(p.id));
  if (matches.length === 1) fields.productId = matches[0].id;
  else if (matches.length > 1 || /\bhamper(s)?\b/.test(t) && !matches.length) fields.productId = null;
  const quantity = t.match(/\b(?:quantity|qty)(?: is)?\s*[:=]?\s*(-?\d+(?:\.\d+)?)\b/) || t.match(/(?<![\w.])(-?\d+(?:\.\d+)?)\s+(?!(?:rs|pkr|rupees|rupay|tak|ka|ki|budget)\b)(?:ready(?:-made)?|readymade|birthday|chocolate|flower|custom|gift|tedd|cake|cookie|scented|premium|eid|greeting|hamper|mug|bouquet|candle|card|box|pieces|items)/) || (/^\s*-?\d+(?:\.\d+)?\s*$/.test(t) ? t.match(/(-?\d+(?:\.\d+)?)/) : null)
    // "2, budget 2000 ..." or "x2" or "need 2" (a small number at the start, not money or days)
    || t.match(/^\s*(-?\d+(?:\.\d+)?)\s*(?:,|x\b|pcs\b|pieces\b|items\b|$)/)
    || t.match(/\bx\s*(\d+)\b|\b(\d+)\s*x\b/)?.filter(Boolean).slice(0, 2)
    || t.match(/\b(?:need|want|chahiye|chahye|order)\s+(\d{1,2})\b(?!\s*(?:rs|pkr|k\b|hazar|days?|din))/);
  // Products added later by the seller: also accept "2 brownie boxes" using the catalog's own words.
  const firstWords = [...new Set(products.flatMap(p => p.aliases.map(x => x.split(' ')[0])).filter(w => /^[a-z]{3,}$/.test(w)))];
  const catalogQuantity = !quantity && firstWords.length ? t.match(new RegExp(`(?<![\\w.])(\\d+)\\s+(?:${firstWords.join('|')})`)) : null;
  if (quantity) fields.quantity = Number(quantity[1]);
  else if (catalogQuantity) fields.quantity = Number(catalogQuantity[1]);
  const wordQuantity = t.match(/\b(one|two|three|four|five|six|ten|ek|aik|do|teen|char|chaar|paanch|panch|chay|das)\s+(?:birthday|chocolate|flower|custom|gift|tedd|cake|cookie|scented|premium|eid|greeting|hamper|mug|bouquet|candle|card)/);
  if (!quantity && !wordQuantity && /\b(?:a )?couple of\b/.test(t)) fields.quantity = 2;
  if (wordQuantity) fields.quantity = ({ one:1,two:2,three:3,four:4,five:5,six:6,ten:10,ek:1,aik:1,do:2,teen:3,char:4,chaar:4,paanch:5,panch:5,chay:6,das:10 })[wordQuantity[1]];
  const budget = t.match(/\b(?:rs\.?|pkr|budget|total|under|below|spend(?: up to)?|up ?to|max(?:imum)?|around|about)\b[^\d]{0,15}?(\d+(?:\.\d+)?)\s*(k\b)?(?!\s*(?:days?|din|items|pieces|pcs|x\b))/) || t.match(/\b(\d+(?:\.\d+)?)\s*(k\b)?\s*(?:rupees|rupay)/);
  // "2 hazar", "2 hazaar", "2k tak" all mean thousands of rupees.
  const thousands = t.match(/\b(\d+(?:\.\d+)?)\s*(?:hazar|hazaar|hazār|thousand)\b/);
  if (budget) fields.budget = Number(budget[1]) * (budget[2] ? 1000 : 1);
  else if (thousands) fields.budget = Number(thousands[1]) * 1000;
  else {
    // "3000 tak" / "3000 ke andar" = up to Rs. 3000. Small numbers are treated as quantities, not budgets.
    const upTo = t.match(/\b(\d+(?:\.\d+)?)\s*(k\b)?\s*(?:tak|ke andar|tk)\b/);
    if (upTo && Number(upTo[1]) * (upTo[2] ? 1000 : 1) >= 100) fields.budget = Number(upTo[1]) * (upTo[2] ? 1000 : 1);
  }
  // Payment choice: cash on delivery or bank transfer.
  const cod = /\b(?:cod|cash on delivery|cash|naqd|naqad)\b/.test(t);
  const bank = /\b(?:bank transfer|bank|transfer|ibft|online payment|jazz ?cash|easy ?paisa|raast)\b/.test(t);
  if (cod !== bank) fields.paymentMethod = cod ? 'cod' : 'bank_transfer';
  const deadline = deadlineFromText(t, now);
  if (deadline || /\b\d{4}-\d{2}-\d{2}\b/.test(t)) fields.deadline = deadline;
  return fields;
}

export async function completion(messages, { json = true } = {}) {
  const key = process.env.LLM_API_KEY;
  const model = process.env.LLM_MODEL;
  if (!key || !model) throw new Error('Live mode needs LLM_API_KEY and LLM_MODEL in .env.');
  const response = await fetch(`${(process.env.LLM_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '')}/chat/completions`, {
    method: 'POST', signal: AbortSignal.timeout(30000),
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, messages, temperature: 0, ...(json ? { response_format: { type: 'json_object' } } : {}) }),
  });
  if (!response.ok) throw new Error(`Model service returned HTTP ${response.status}. Check provider configuration.`);
  const body = await response.json();
  const result = body.choices?.[0]?.message?.content;
  if (!result) throw new Error('Model service returned an empty response.');
  return json ? JSON.parse(result) : result;
}
