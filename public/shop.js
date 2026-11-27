const $=s=>document.querySelector(s);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=value=>`Rs. ${Number(value).toLocaleString('en-PK')}`;
const date=value=>new Date(value).toLocaleString('en-GB',{timeZone:'Asia/Karachi',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
let state,session,preview,busy=false;
async function api(path,body){
  const response=await fetch('/api/'+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const result=await response.json();if(!response.ok)throw Error(result.error||'Unable to complete this request.');return result;
}
function notice(text){$('#customer-notice').textContent=text;$('#customer-notice').hidden=!text;}
function bubble(role,text){const node=document.createElement('div');node.className=`message ${role}`;node.textContent=text;$('#shop-messages').append(node);$('#shop-messages').scrollTop=$('#shop-messages').scrollHeight;return node;}
function catalog(){
  const query=$('#shop-search').value.toLowerCase();
  const products=state.catalog.filter(p=>`${p.name} ${p.category}`.toLowerCase().includes(query));
  $('#shop-products').innerHTML=products.length?products.map(p=>`<article class="product-card"><img class="product-photo" src="${esc(p.image)}" alt="${esc(p.name)}" width="600" height="600" loading="lazy" decoding="async"><p class="eyebrow">${esc(p.category)}</p><h3>${esc(p.name)}</h3><p class="delivery-summary">${esc(p.deliveryInfo?.label || '')}</p><div class="product-bottom"><strong>${money(p.price)}</strong><small>${p.stock?`${p.stock} available`:'Out of stock'}</small></div><div class="shop-product-actions"><button class="text-button" data-product="${esc(p.id)}" ${p.stock?'':'disabled'}>Ask about this gift ↗</button></div></article>`).join(''):'<p class="empty">No matching products.</p>';
  document.querySelectorAll('[data-product]').forEach(button=>button.onclick=()=>{
    const product=state.catalog.find(p=>p.id===button.dataset.product);
    $('#shop-message').value=`I would like to order ${product.name}`;
    $('#customer-chat').scrollIntoView();$('#shop-message').focus();
  });
}
async function refresh(){
  state=await api('customer/state');catalog();
  $('#shop-mode').textContent=state.mode==='demo'?'Offline demo':state.fallback?.active?'Offline fallback · rate limited':'AI assistant';
  $('#shop-orders').innerHTML=state.orders.length?state.orders.map(o=>`<article class="shop-order"><span class="status ${esc(o.status)}">${esc(o.status)}</span><h3>${esc(o.id)}</h3><p>${o.quantity} × ${esc(o.product)} · ${money(o.total)}</p><p class="muted">Agreed delivery deadline: ${date(o.deadline)} PKT${o.estimated_delivery ? `<br>Estimated delivery: ${date(o.estimated_delivery)} PKT` : ''}${o.requested_deadline && o.requested_deadline!==o.deadline ? `<br>Originally requested: ${date(o.requested_deadline)} PKT` : ''}</p><div class="timeline">${o.history.map(h=>`<div><strong>${esc(h.status)}</strong><small>${date(h.at)} PKT</small></div>`).join('')}</div></article>`).join(''):'<div class="empty"><strong>Your first gift starts here.</strong>Confirmed orders from this browser will appear here.</div>';
}
function brief(value,offer=null){
  preview=value;
  if(offer){
    const roman=session.language==='ur-Latn';
    $('#shop-preview').innerHTML='<p class="timing-warning">'+(roman?'Requested time bohat jaldi hai. Naya estimate pehle approve karein.':'The requested deadline is too soon. Please approve the revised estimate first.')+'</p>'+[['Product',offer.product],['Originally requested',date(offer.requestedAt)+' PKT'],['Earliest estimated delivery',date(offer.proposedAt)+' PKT'],['Preparation',(offer.workingPreparationHours ?? (offer.hours.Confirmed+offer.hours.Production+offer.hours.Packed))+' working hours'],['Transit',offer.transitText || offer.hours.Shipped+' hours'],['Shop hours','9am–6pm PKT'],['Elapsed estimate',offer.totalHours+' hours incl. closed hours']].map(([k,v])=>'<div class="review-row"><span>'+k+'</span><strong>'+esc(v)+'</strong></div>').join('')+'<p class="fineprint">Estimate valid until '+esc(date(offer.expiresAt))+' PKT. No order or stock reservation until final confirmation.</p><button class="primary" id="approve-delivery">Approve delivery time →</button>';
    $('#approve-delivery').onclick=async()=>{
      if(busy)return;busy=true;const button=$('#approve-delivery');button.disabled=true;$('#shop-send').disabled=true;
      try{
        const result=await api('approve-delivery',{sessionId:session.id,revision:session.revision,offerId:offer.id});
        session.revision=result.revision;session.language=result.language;session.deliveryOffer=null;
        bubble('assistant',result.reply);brief(result.preview);notice('');
      }catch(error){notice(error.message);button.disabled=false;}
      finally{busy=false;$('#shop-send').disabled=false;}
    };
    return;
  }
  if(!value){$('#shop-preview').innerHTML='<p class="muted">Share a product, quantity, total budget, and delivery deadline. Your order details will appear here when ready.</p>';return;}
  $('#shop-preview').innerHTML=[['Product',value.product],['Quantity',value.quantity],['Budget',money(value.budget)],['Delivery deadline',date(value.deadline)+' PKT'],['Estimated delivery',date(value.estimatedDeliveryAt || value.deadline)+' PKT'],...(value.requestedDeadline && value.requestedDeadline!==value.deadline ? [['Originally requested',date(value.requestedDeadline)+' PKT']] : [])].map(([label,v])=>`<div class="review-row"><span>${label}</span><strong>${esc(v)}</strong></div>`).join('')+`<div class="review-total">${money(value.total)}</div><button class="primary" id="shop-confirm">Confirm & place order →</button>`;
  $('#shop-confirm').onclick=async()=>{
    if(busy)return;busy=true;const button=$('#shop-confirm');button.disabled=true;$('#shop-send').disabled=true;
    try{
      const order=await api('confirm',{sessionId:session.id,revision:preview.revision});
      session.orderId=order.id;
      bubble('assistant',session.language==='ur-Latn'?`Order ${order.id} confirm ho gaya! Total ${money(order.total)}. Neeche My orders mein progress dekh sakte hain.`:`Order ${order.id} is confirmed! Total ${money(order.total)}. Follow its progress in My orders below.`);
      $('#shop-preview').textContent=`${order.id} · Confirmed`;$('#shop-message').disabled=true;
      await refresh();notice('');
    }catch(error){notice(error.message);button.disabled=false;try{await conversation();}catch{}}
    finally{busy=false;$('#shop-send').disabled=!!session.orderId;}
  };
}
async function conversation(reset=false){
  session=await api('customer/conversation',reset?{}:{sessionId:localStorage.getItem('ecomagent-customer-conversation')});
  localStorage.setItem('ecomagent-customer-conversation',session.id);
  $('#shop-messages').replaceChildren();
  if(session.messages.length)session.messages.forEach(m=>bubble(m.role,m.content));
  else bubble('assistant','Hello! What would you like to order? Share the product, quantity, total budget, and delivery date.');
  brief(session.preview,session.deliveryOffer);$('#shop-message').disabled=!!session.orderId;$('#shop-send').disabled=!!session.orderId;
  if(session.orderId)$('#shop-preview').textContent=`${session.orderId} · Confirmed. Start a new conversation for another order.`;
}
$('#shop-chat-form').onsubmit=async event=>{
  event.preventDefault();if(busy||session.orderId)return;
  const text=$('#shop-message').value.trim();if(!text)return;
  busy=true;$('#shop-send').disabled=true;$('#shop-send').textContent='Thinking…';
  const confirm=$('#shop-confirm') || $('#approve-delivery');if(confirm)confirm.disabled=true;
  const user=bubble('user',text);
  try{
    const result=await api('chat',{sessionId:session.id,text});session.language=result.language;session.revision=result.preview?.revision ?? (session.revision+1);
    bubble('assistant',(result.fallback?'[Offline fallback: provider rate limit reached]\n':'')+result.reply);
    brief(result.preview,result.deliveryOffer);$('#shop-message').value='';await refresh();notice('');
  }catch(error){user.remove();notice(error.message);if(confirm)confirm.disabled=false;}
  finally{busy=false;$('#shop-send').disabled=false;$('#shop-send').textContent='Send ↗';}
};
$('#shop-message').onkeydown=event=>{if(event.key==='Enter'&&!event.shiftKey){event.preventDefault();$('#shop-chat-form').requestSubmit();}};
$('#shop-new').onclick=async()=>{if(busy)return;try{await conversation(true);$('#shop-message').value='';notice('');}catch(e){notice(e.message);}};
$('#shop-search').oninput=()=>catalog();
$('#shop-refresh').onclick=()=>refresh().catch(e=>notice(e.message));
try{await refresh();await conversation();}catch(error){notice(error.message);$('#shop-send').disabled=true;}
