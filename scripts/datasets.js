import { mkdirSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { catalog } from '../src/catalog.js';
import {productDeliveryInfo} from '../src/delivery.js';
export const referenceTime = '2026-11-08T07:00:00.000Z';
const deadline = '2026-11-20T18:59:00.000Z';
const examples = [
  ['I need 3 birthday hampers under Rs. 5000 by 2026-11-20', 'birthday-hamper',3,5000,false],
  ['Mujhe 2 custom mugs chahiye, budget 2000, 2026-11-20 tak', 'custom-mug',2,2000,false],
  ['Need 4 chocolate boxes under PKR 4000 by 2026-11-20', 'chocolate-box',4,4000,false],
  ['Please send 1 flower bouquet, budget 1500, by 2026-11-20', 'flower-bouquet',1,1500,false],
  ['Mujhe teen greeting cards chahiye budget 1000 by 2026-11-20', 'greeting-card',3,1000,false],
  ['I want two scented candles under Rs. 2000 by 2026-11-20', 'scented-candle',2,2000,false],
  ['I need birthday hampers under Rs. 5000 by 2026-11-20', 'birthday-hamper',null,5000,true],
  ['2 custom mugs by 2026-11-20', 'custom-mug',2,null,true],
  ['3 cookie boxes budget 3000', 'cookie-box',3,3000,true],
  ['2 hampers budget 10000 by 2026-11-20', null,2,10000,true],
  ['2 eid hampers budget 7000 by 2026-11-20', 'eid-hamper',2,7000,false],
  ['4 ready-made birthday cakes budget 5000 by 2026-11-20', 'birthday-cake',4,5000,false],
];
export const intakeCases = examples.flatMap(([text,productId,quantity,budget,ambiguous], i) => ['',' please',' shukriya'].map((suffix,j) => ({
  id:`intake-${i+1}-${j+1}`, split:i % 3 === 2 ? 'heldout' : 'development', family:i+1,
  text:text+suffix, expected:{ productId, quantity, budget, deadline:i===8 ? null : deadline, ambiguous, valid:!ambiguous && i!==10 && i!==11 },
})));
export const fulfillmentCases = Array.from({length:24},(_,i) => {
  const status = ['Confirmed','Production','Packed','Shipped','Delivered','Production'][i%6];
  const delayed = i%6 === 5;
  const tight = i%6 === 2 || delayed;
  return { id:`fulfillment-${i+1}`, split:i>=18 ? 'heldout' : 'development', order:{ id:`SCENARIO-${i+1}`,status,stage_at:new Date(Date.parse(referenceTime)-(delayed ? 30 : 1)*3600000).toISOString(),deadline:new Date(Date.parse(referenceTime)+(tight ? 2 : 100)*3600000).toISOString() }, expected:{ stuck:delayed, deadline:tight && status!=='Delivered' } };
});
// Hand-written "messy" requests: slang, typos, Roman Urdu, unusual word order.
// They were NOT generated from the templates above, so they test generalization.
// Reference time is Sunday 8 Nov 2026, 12:00 PKT.
const fri = '2026-11-13T18:59:00.000Z', sat = '2026-11-14T18:59:00.000Z', mon = '2026-11-09T18:59:00.000Z', thu = '2026-11-12T18:59:00.000Z', d20 = '2026-11-20T18:59:00.000Z';
const messy = [
  ['bhai teen mugs bhej do 2 hazar tak, jumma tak', 'custom-mug', 3, 2000, fri, true],
  ['Can I get a couple of teddies for around 3000 by Saturday?', 'teddy-bear', 2, 3000, sat, true],
  ['mujhe ammi ke liye kuch gift chahiye', null, null, null, null, false],
  ['5 cakes kal tak, paisay ki tension nahi', null, 5, null, mon, false],
  ['need 2 berthday hampers 4k budget by friday', 'birthday-hamper', 2, 4000, fri, true],
  ['Do flower bouquet chahiye, 3000 ke andar, 2026-11-20 tak', 'flower-bouquet', 2, 3000, d20, true],
  ['4 chocolate boxes, total budget Rs 3,000, deliver on 2026-11-20', 'chocolate-box', 4, 3000, d20, false],
  ['aik premium hamper chahiye budget 5000 hafta ko', 'premium-hamper', 1, 5000, sat, true],
  ['Send 3 scented candles, I can spend up to 3000, need them by Monday', 'scented-candle', 3, 3000, mon, true],
  ['10 greeting cards 2500 rupay tak jumeraat', 'greeting-card', 10, 2500, thu, true],
  ['gift basket x2, budget 5000, by 2026-11-20', 'gift-basket', 2, 5000, d20, true],
  ['I want something sweet for a birthday under 3000 by Friday', null, null, 3000, fri, false],
  ['2 eid hampers by 2026-11-20 budget 8000', 'eid-hamper', 2, 8000, d20, false],
  ['ek custom mug, 1000 budget, kal', 'custom-mug', 1, 1000, mon, true],
  ['cookies chahiye 3 dabbe, 2100 tak, 2026-11-20', 'cookie-box', 3, 2100, d20, true],
];
export const messyCases = messy.map(([text, productId, quantity, budget, deadline, valid], i) => ({
  id: `messy-${i + 1}`, split: 'messy', text,
  expected: { productId, quantity, budget, deadline, ambiguous: [productId, quantity, budget, deadline].some(v => v == null), valid },
}));

// Status questions for the Fulfillment Agent. Orders are seeded with these IDs before asking.
export const statusOrders = [
  { id: 'EC-AAAA0001', status: 'Confirmed', productId: 'birthday-hamper' },
  { id: 'EC-BBBB0002', status: 'Production', productId: 'custom-mug' },
  { id: 'EC-CCCC0003', status: 'Shipped', productId: 'flower-bouquet' },
  { id: 'EC-DDDD0004', status: 'Delivered', productId: 'cookie-box' },
];
export const statusCases = [
  ['What is the status of EC-AAAA0001?', { status: 'Confirmed' }],
  ['mera order EC-BBBB0002 kahan pohncha?', { status: 'Production' }],
  ['ec-cccc0003 kab tak aayega', { status: 'Shipped' }],
  ['Has order EC-DDDD0004 been delivered?', { status: 'Delivered' }],
  ['Status batao: EC-BBBB0002', { status: 'Production' }],
  ['Is EC-AAAA0001 packed yet?', { status: 'Confirmed' }],
  ['Where is my order?', { asksForId: true }],
  ['order kidhar hai bhai', { asksForId: true }],
  ['Is EC-ZZZZ9999 shipped yet?', { notFound: true }],
  ['How many orders are in Production right now?', { count: 1 }],
].map(([text, expected], i) => ({ id: `status-${i + 1}`, text, expected }));

export function writeDatasets() {
  mkdirSync('datasets', { recursive:true });
  writeFileSync('datasets/catalog.json',JSON.stringify(catalog.map(p=>({...p,deliveryInfo:productDeliveryInfo(p.id)})),null,2)+'\n');
  writeFileSync('datasets/intake.json',JSON.stringify({referenceTime,cases:intakeCases},null,2)+'\n');
  writeFileSync('datasets/fulfillment.json',JSON.stringify({referenceTime,cases:fulfillmentCases},null,2)+'\n');
  writeFileSync('datasets/messy.json',JSON.stringify({referenceTime,cases:messyCases},null,2)+'\n');
  writeFileSync('datasets/status_queries.json',JSON.stringify({referenceTime,orders:statusOrders,cases:statusCases},null,2)+'\n');
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) { writeDatasets(); console.log('Wrote 36 template intake cases, 15 messy intake cases, 24 fulfillment scenarios and 10 status questions.'); }
