import {createHash,randomUUID} from 'node:crypto';

// Gift Studio's configurable policies, not universal delivery claims.
// Preparation/local delivery: daily 09:00–18:00 PKT. Courier: Mon–Sat, 15:00 dispatch cutoff.
const policies = {
  'birthday-hamper':{prep:[0.5,3,0.5],courierDays:1,label:'Assembled to order · 1–2 courier business days'},
  'chocolate-box':{prep:[0.25,0.5,0.25],courierDays:1,label:'Ready stock · 1–2 courier business days'},
  'flower-bouquet':{prep:[0.25,1,0.25],localHours:2,cutoff:14,label:'Fresh bouquet · same-day local before 2pm'},
  'custom-mug':{prep:[0.5,8,0.5],courierDays:2,label:'Personalized · 2–4 working days'},
  'gift-basket':{prep:[0.5,4,0.5],courierDays:1,label:'Assembled to order · 1–2 courier business days'},
  'teddy-bear':{prep:[0.25,0.25,0.5],courierDays:1,label:'Ready stock · 1–2 courier business days'},
  'birthday-cake':{prep:[0.25,0.5,0.25],localHours:2,cutoff:15,label:'Ready-made · same-day local before 3pm'},
  'custom-birthday-cake':{prep:[0.5,16,1],localHours:2,label:'Made to order · allow 2–3 preparation days'},
  'cookie-box':{prep:[0.5,4,0.5],localHours:2,cutoff:11,label:'Freshly baked · same-day local before 11am'},
  'scented-candle':{prep:[0.25,0.5,0.25],courierDays:1,label:'Ready stock · 1–2 courier business days'},
  'premium-hamper':{prep:[1,8,1],courierDays:2,label:'Premium assembly · 2–4 working days'},
  'eid-hamper':{prep:[1,8,1],courierDays:2,label:'Seasonal assembly · 2–4 working days'},
  'greeting-card':{prep:[0.25,0.25,0.25],courierDays:1,label:'Ready stock · 1–2 courier business days'},
};
const offset=5*3600000;
const local=date=>new Date(+new Date(date)+offset);
const hour=date=>{const d=local(date);return d.getUTCHours()+d.getUTCMinutes()/60+d.getUTCSeconds()/3600;};
const at=(date,h)=>{const d=local(date);return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),h-5));};
const nextDay=date=>new Date(+new Date(date)+86400000);
export function serviceStart(value){
  const d=new Date(value),h=hour(d);
  return h<9?at(d,9):h>=18?at(nextDay(d),9):d;
}
export function addServiceHours(value,hours){
  let cursor=serviceStart(value),remaining=hours;
  while(remaining>0.000001){
    const available=(+at(cursor,18)-cursor)/3600000;
    const step=Math.min(remaining,available);
    cursor=new Date(+cursor+step*3600000);remaining-=step;
    if(remaining>0.000001)cursor=at(nextDay(cursor),9);
  }
  return cursor;
}
function courierArrival(value,days,dispatch=true){
  let cursor=new Date(value);
  if(dispatch){
    if(hour(cursor)>15)cursor=at(nextDay(cursor),9);
    if(hour(cursor)<9)cursor=at(cursor,9);
  }
  while(local(cursor).getUTCDay()===0)cursor=at(nextDay(cursor),9);
  for(let count=0;count<days;){cursor=nextDay(cursor);if(local(cursor).getUTCDay()!==0)count++;}
  return at(cursor,16);
}
export function policyFor(productId,quantity=1){
  const p=policies[productId]||{prep:[1,8,1],courierDays:2,label:'Standard preparation and courier delivery'};
  const batches=Math.max(1,Math.ceil((Number.isInteger(quantity)?quantity:1)/10));
  return {version:2,label:p.label,method:p.localHours?'local':'courier',cutoff:p.cutoff??null,courierDays:p.courierDays??null,
    hours:{Confirmed:p.prep[0],Production:p.prep[1]*batches,Packed:p.prep[2]*batches,Shipped:p.localHours||p.courierDays*24,Delivered:0}};
}
export const deliveryPolicy=(productId,quantity=1)=>policyFor(productId,quantity).hours;
export function productDeliveryInfo(productId){
  const p=policyFor(productId);
  return {label:p.label,method:p.method,serviceHours:'09:00–18:00 PKT',cutoff:p.cutoff,
    preparationHours:p.hours.Confirmed+p.hours.Production+p.hours.Packed,
    transitText:p.method==='local'?`${p.hours.Shipped} local delivery hours`:`${p.courierDays} courier business day${p.courierDays===1?'':'s'}`};
}
export function remainingDeliveryAt(policy,status,value){
  const stages=['Confirmed','Production','Packed','Shipped'];
  if(status==='Delivered')return new Date(value);
  let cursor=serviceStart(value);
  if(status==='Confirmed' && policy.cutoff!==null && hour(cursor)>=policy.cutoff)cursor=at(nextDay(cursor),9);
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
  const calendarEn=localDelivery?'Local preparation and delivery run daily, 9am–6pm PKT.':'Preparation runs daily, 9am–6pm PKT; courier dispatch closes at 3pm and excludes Sundays.';
  const calendarUr=localDelivery?'Local preparation aur delivery roz 9am–6pm PKT hoti hain.':'Preparation roz 9am–6pm PKT hoti hai; courier dispatch 3pm band hota hai aur Sunday ko courier nahi chalta.';
  return language==='ur-Latn'
    ? `${offer.product} ki requested delivery ${fmt(offer.requestedAt)} PKT tak mumkin nazar nahi aa rahi. Preparation ke liye ${offer.workingPreparationHours} working hours aur transit ke liye ${offer.transitText} hain. ${calendarUr} Sab se pehla estimated delivery time ${fmt(offer.proposedAt)} PKT hai. Pehle "Approve delivery time" dabayein; uske baad order review karke confirm karein. Ye estimate hai, courier guarantee nahi.`
    : `${offer.product} cannot reasonably be delivered by your requested time of ${fmt(offer.requestedAt)} PKT. Allow ${offer.workingPreparationHours} working hours for preparation plus ${offer.transitText}. ${calendarEn} The earliest estimated delivery is ${fmt(offer.proposedAt)} PKT. Select "Approve delivery time", then review and confirm the order. This is an estimate, not a courier guarantee.`;
}
