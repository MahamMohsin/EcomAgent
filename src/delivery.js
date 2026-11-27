import {createHash,randomUUID} from 'node:crypto';

// Gift Studio's configurable policies, not universal delivery claims.
// The shop works daily 09:00–21:00 PKT and delivers inside the city with its own riders.
// prep = [confirm, production, packing] working hours. localHours = rider delivery time.
// cutoff = last order hour (PKT) for same-day work; later orders start the next morning.
export const OPEN_HOUR=9, CLOSE_HOUR=21, COURIER_CUTOFF=17;
export const SHOP_HOURS_TEXT='9am–9pm PKT';
const policies = {
  'birthday-hamper':{prep:[0.25,1,0.25],localHours:2,cutoff:17,label:'Packed to order · delivered in 3–4 hours'},
  'chocolate-box':{prep:[0.25,0.25,0.25],localHours:2,cutoff:18,label:'Ready stock · delivered in 2–3 hours'},
  'flower-bouquet':{prep:[0.25,0.5,0.25],localHours:1.5,cutoff:18,label:'Fresh bouquet · delivered in 2–3 hours'},
  'custom-mug':{prep:[0.25,3,0.25],localHours:2,cutoff:15,label:'Personalized · delivered in 5–6 hours'},
  'gift-basket':{prep:[0.25,1,0.25],localHours:2,cutoff:17,label:'Packed to order · delivered in 3–4 hours'},
  'teddy-bear':{prep:[0.25,0.25,0.25],localHours:2,cutoff:18,label:'Ready stock · delivered in 2–3 hours'},
  'birthday-cake':{prep:[0.25,0.25,0.25],localHours:1.5,cutoff:18,label:'Ready-made · delivered in about 2 hours'},
  'custom-birthday-cake':{prep:[0.5,5,0.5],localHours:1.5,cutoff:13,label:'Made to order · delivered in 7–8 hours'},
  'cookie-box':{prep:[0.25,1.5,0.25],localHours:1.5,cutoff:17,label:'Freshly baked · delivered in 3–4 hours'},
  'scented-candle':{prep:[0.25,0.25,0.25],localHours:2,cutoff:18,label:'Ready stock · delivered in 2–3 hours'},
  'premium-hamper':{prep:[0.5,2,0.5],localHours:2,cutoff:16,label:'Premium packing · delivered in 5–6 hours'},
  'eid-hamper':{prep:[0.5,2,0.5],localHours:2,cutoff:16,label:'Seasonal packing · delivered in 5–6 hours'},
  'greeting-card':{prep:[0.25,0.25,0.25],localHours:2,cutoff:18,label:'Ready stock · delivered in 2–3 hours'},
};
// Policies for products the seller adds later (saved in the database, loaded by the Store).
const customPolicies=new Map();
export function setCustomPolicy(productId,policy){customPolicies.set(productId,policy);}
export function makeCustomPolicy({prepHours,deliveryHours}){
  const prep=Math.max(0.25,Number(prepHours)||1),ride=Math.max(0.5,Number(deliveryHours)||2);
  const total=Math.round(0.5+prep+ride);
  return {prep:[0.25,prep,0.25],localHours:ride,cutoff:Math.max(OPEN_HOUR+1,Math.floor(CLOSE_HOUR-total)),
    label:`Made by the shop · delivered in about ${total} hour${total===1?'':'s'}`};
}
const offset=5*3600000;
const local=date=>new Date(+new Date(date)+offset);
const hour=date=>{const d=local(date);return d.getUTCHours()+d.getUTCMinutes()/60+d.getUTCSeconds()/3600;};
const at=(date,h)=>{const d=local(date);return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),h-5));};
const nextDay=date=>new Date(+new Date(date)+86400000);
export function serviceStart(value){
  const d=new Date(value),h=hour(d);
  return h<OPEN_HOUR?at(d,OPEN_HOUR):h>=CLOSE_HOUR?at(nextDay(d),OPEN_HOUR):d;
}
export function addServiceHours(value,hours){
  let cursor=serviceStart(value),remaining=hours;
  while(remaining>0.000001){
    const available=(+at(cursor,CLOSE_HOUR)-cursor)/3600000;
    const step=Math.min(remaining,available);
    cursor=new Date(+cursor+step*3600000);remaining-=step;
    if(remaining>0.000001)cursor=at(nextDay(cursor),OPEN_HOUR);
  }
  return cursor;
}
function courierArrival(value,days,dispatch=true){
  let cursor=new Date(value);
  if(dispatch){
    if(hour(cursor)>COURIER_CUTOFF)cursor=at(nextDay(cursor),OPEN_HOUR);
    if(hour(cursor)<OPEN_HOUR)cursor=at(cursor,OPEN_HOUR);
  }
  while(local(cursor).getUTCDay()===0)cursor=at(nextDay(cursor),OPEN_HOUR);
  for(let count=0;count<days;){cursor=nextDay(cursor);if(local(cursor).getUTCDay()!==0)count++;}
  return at(cursor,16);
}
export function policyFor(productId,quantity=1){
  const p=policies[productId]||customPolicies.get(productId)||{prep:[0.5,2,0.5],localHours:2,label:'Standard preparation and local delivery'};
  const batches=Math.max(1,Math.ceil((Number.isInteger(quantity)?quantity:1)/10));
  return {version:2,label:p.label,method:p.localHours?'local':'courier',cutoff:p.cutoff??null,courierDays:p.courierDays??null,
    hours:{Confirmed:p.prep[0],Production:p.prep[1]*batches,Packed:p.prep[2]*batches,Shipped:p.localHours||p.courierDays*24,Delivered:0}};
}
export const deliveryPolicy=(productId,quantity=1)=>policyFor(productId,quantity).hours;
export function productDeliveryInfo(productId){
  const p=policyFor(productId);
  return {label:p.label,method:p.method,serviceHours:SHOP_HOURS_TEXT,cutoff:p.cutoff,
    preparationHours:p.hours.Confirmed+p.hours.Production+p.hours.Packed,
    transitText:p.method==='local'?`${p.hours.Shipped} local delivery hours`:`${p.courierDays} courier business day${p.courierDays===1?'':'s'}`};
}
export function remainingDeliveryAt(policy,status,value){
  const stages=['Confirmed','Production','Packed','Shipped'];
  if(status==='Delivered')return new Date(value);
  let cursor=serviceStart(value);
  if(status==='Confirmed' && policy.cutoff!==null && hour(cursor)>=policy.cutoff)cursor=at(nextDay(cursor),OPEN_HOUR);
  for(const stage of stages.slice(stages.indexOf(status))){
    if(stage==='Shipped')cursor=policy.method==='courier'?courierArrival(cursor,policy.courierDays,status!=='Shipped'):addServiceHours(cursor,policy.hours.Shipped);
    else cursor=addServiceHours(cursor,policy.hours[stage]);
  }
  return new Date(Math.ceil(+cursor/3600000)*3600000);
}
export function expectedStageEnd(policy,status,value){
  return status==='Shipped' && policy.method==='courier'
    ? courierArrival(value,policy.courierDays,false)
    : addServiceHours(value,policy.hours[status]||0);
}
export function deliveryFingerprint(product,fields){
  return createHash('sha256').update(JSON.stringify({productId:product.id,price:product.price,quantity:fields.quantity,budget:fields.budget,deadline:fields.deadline,policy:policyFor(product.id,fields.quantity)})).digest('hex');
}
export function approvedTiming(product,fields,approval,now=new Date()){
  return !!approval && approval.fieldsKey===deliveryFingerprint(product,fields)
    && approval.proposedAt===fields.deadline && Date.parse(approval.expiresAt)>+now;
}
export function quoteDelivery(product,fields,now=new Date()){
  const policy=policyFor(product.id,fields.quantity),hours=policy.hours;
  const earliestAt=remainingDeliveryAt(policy,'Confirmed',now).toISOString();
  const totalHours=Math.ceil((Date.parse(earliestAt)-now)/3600000);
  return {id:randomUUID(),product:product.name,quantity:fields.quantity,requestedAt:fields.deadline,
    earliestAt,proposedAt:earliestAt,totalHours,hours,policy,workingPreparationHours:hours.Confirmed+hours.Production+hours.Packed,
    transitText:policy.method==='local'?`${hours.Shipped} local delivery hours`:`${policy.courierDays} courier business day${policy.courierDays===1?'':'s'}`,
    needsApproval:Date.parse(fields.deadline)<Date.parse(earliestAt),
    fieldsKey:deliveryFingerprint(product,fields),expiresAt:new Date(+now+15*60000).toISOString()};
}
export function deliveryMessage(offer,language='en'){
  const fmt=v=>new Date(v).toLocaleString('en-GB',{timeZone:'Asia/Karachi',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
  const localDelivery=offer.policy?.method==='local';
  const calendarEn=localDelivery?`The shop prepares and delivers daily, ${SHOP_HOURS_TEXT}.`:`Preparation runs daily, ${SHOP_HOURS_TEXT}; courier dispatch closes at 5pm and excludes Sundays.`;
  const calendarUr=localDelivery?`Shop roz ${SHOP_HOURS_TEXT} tayari aur delivery karti hai.`:`Preparation roz ${SHOP_HOURS_TEXT} hoti hai; courier dispatch 5pm band hota hai aur Sunday ko courier nahi chalta.`;
  return language==='ur-Latn'
    ? `${offer.product} ki requested delivery ${fmt(offer.requestedAt)} PKT tak mumkin nazar nahi aa rahi. Preparation ke liye ${offer.workingPreparationHours} working hours aur transit ke liye ${offer.transitText} hain. ${calendarUr} Sab se pehla estimated delivery time ${fmt(offer.proposedAt)} PKT hai. Pehle "Approve delivery time" dabayein; uske baad order review karke confirm karein. Ye estimate hai, courier guarantee nahi.`
    : `${offer.product} cannot reasonably be delivered by your requested time of ${fmt(offer.requestedAt)} PKT. Allow ${offer.workingPreparationHours} working hours for preparation plus ${offer.transitText}. ${calendarEn} The earliest estimated delivery is ${fmt(offer.proposedAt)} PKT. Select "Approve delivery time", then review and confirm the order. This is an estimate, not a courier guarantee.`;
}
