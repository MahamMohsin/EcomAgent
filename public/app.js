const $ = s => document.querySelector(s);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]);
const money = n => `Rs. ${Number(n).toLocaleString('en-PK')}`;
const date = value => new Date(value).toLocaleString('en-GB', { timeZone: 'Asia/Karachi', day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit', year:'numeric' });
let state;
async function api(path, body) {
  const response = await fetch(`/api/${path}`, body === undefined ? {} : { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(body) });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  if (data.fallback?.reason === 'rate_limit') notice('LLM provider limit reached — this response uses offline rules. Live requests will be retried after the cooldown.');
  return data;
}
const actionLabels = { expedite_production:'Expedite production', prioritize_shipping:'Prioritize shipping', contact_customer:'Contact the customer', check_with_team:'Check with the team', monitor:'Keep monitoring' };
// Show which tools the agent decided to use, in order.
function stepsHtml(trace = [], title = 'How the agent worked') {
  if (!trace.length) return '';
  return `<div class="agent-steps"><p class="steps-title">${title}</p><ol>${trace.map(s => `<li class="${s.ok ? '' : 'failed'}"><code>${escape(s.tool)}</code><span>${escape(s.note)}</span></li>`).join('')}</ol></div>`;
}
let noticeTimer;
function notice(text, error = false) {
  $('#notice').textContent = text; $('#notice').className = error ? 'error' : ''; $('#notice').hidden = false;
  clearTimeout(noticeTimer); noticeTimer = setTimeout(() => { $('#notice').hidden = true; }, error ? 12000 : 6000);
}
function view(id) {
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== id; });
  document.querySelectorAll('.nav-item').forEach(b => b.classList.toggle('active', b.dataset.view === id));
  $('#breadcrumb').textContent = ({ overview:'Overview', intake:'Customer intake', orders:'Orders & fulfillment', catalog:'Product catalog', activity:'Agent activity' })[id];
}
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => view(b.dataset.view));
document.querySelectorAll('[data-go]').forEach(b => b.onclick = () => view(b.dataset.go));
$('#new-order').onclick = () => { location.href='/shop'; };
document.querySelectorAll('[data-shop]').forEach(button=>button.onclick=()=>{location.href='/shop';});
$('#seller-logout').onclick=async()=>{try{await api('auth/logout',{});location.reload();}catch(e){notice(e.message,true);}};
async function refresh() {
  state = await api('state');
  $('#mode').textContent = state.mode === 'demo' ? 'Offline demo · rule-based planner' : 'Live LLM agents · tool calling';

  if (state.mode === 'llm' && state.fallback?.active) {
    $('#mode').textContent = 'Rate limited · offline rules temporarily';

  }
  renderOverview(); renderOrders(); renderCatalog(); renderActivity();
}
function renderOverview() {
  const active = state.orders.filter(o => o.status !== 'Delivered');
  const open = state.alerts.filter(a => !a.acknowledged);
  const metrics = [['Total orders', state.orders.length, 'All customer orders'], ['In progress', active.length, 'Across fulfillment stages'], ['Needs attention', open.length, 'Open fulfillment alerts'], ['Order value', money(state.orders.reduce((sum,o) => sum + o.total,0)), 'Confirmed order totals']];
  $('#metrics').innerHTML = metrics.map(([label, value, subtitle]) => `<div class="metric"><p>${label}</p><strong>${escape(value)}</strong><small>${subtitle}</small></div>`).join('');
  $('#pipeline').innerHTML = state.stages.map(s => { const count = state.orders.filter(o => o.status === s).length; return `<div class="journey-row"><span>${s}</span><progress class="track" max="${state.orders.length || 1}" value="${count}" aria-label="${s} orders">${count}</progress><strong>${count}</strong></div>`; }).join('');
  $('#alert-count').textContent = open.length;
  $('#alerts').innerHTML = state.alerts.length ? state.alerts.map(a => `<div class="alert-card ${a.acknowledged ? 'ack' : ''}"><span class="alert-icon">△</span><div class="alert-content"><strong>${escape(a.order_id)} · ${a.kind === 'stuck' ? 'Stage taking longer than expected' : 'Delivery deadline at risk'}</strong><p>${escape(a.message)}</p>${a.action ? `<p class="alert-action">Agent recommends: <strong>${escape(actionLabels[a.action] || a.action)}</strong></p>` : ''}${a.customer_message ? `<details class="customer-draft"><summary>Draft message for the customer</summary><p>${escape(a.customer_message)}</p></details>` : ''}</div>${a.acknowledged ? '<span class="pill">Acknowledged</span>' : `<button class="text-button acknowledge" data-id="${escape(a.id)}">Acknowledge ↗</button>`}</div>`).join('') : '<div class="empty"><strong>All clear for now.</strong>Fulfillment alerts will appear here when an order needs attention.</div>';
  document.querySelectorAll('.acknowledge').forEach(b => b.onclick = () => action(b, () => api('acknowledge', { alertId:b.dataset.id }), 'Alert acknowledged.'));
}
function renderOrders() {
  const orders = state.orders.filter(o => !$('#order-filter').value || o.status === $('#order-filter').value);
  $('#order-list').innerHTML = orders.length ? `<div class="table-wrap"><table><thead><tr><th>ORDER / PRODUCT</th><th>QUANTITY</th><th>TOTAL</th><th>DEADLINE · PKT</th><th>STATUS</th><th>ACTION</th></tr></thead><tbody>${orders.map(o => `<tr><td><strong>${escape(o.id)}</strong><small>${escape(o.product)}</small></td><td>${o.quantity}</td><td>${money(o.total)}</td><td>${date(o.deadline)}</td><td><span class="status ${o.status}">${o.status}</span></td><td><button class="text-button detail" data-id="${escape(o.id)}">View order ↗</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty"><strong>No orders here yet.</strong>Create a customer order or load the demo from Overview.</div>';
  document.querySelectorAll('.detail').forEach(b => b.onclick = () => showOrder(b.dataset.id));
  const queryForm = document.createElement('form');
  queryForm.id = 'status-query';
  queryForm.innerHTML = '<label for="status-message">Ask the Fulfillment Agent</label><div><input id="status-message" maxlength="2000" placeholder="Mera order EC-… kahan hai? / How many orders are in Production?" required><button class="secondary" type="submit">Ask ↗</button></div><div id="status-answer" aria-live="polite"></div>';
  $('#order-list').prepend(queryForm);
  queryForm.onsubmit = async event => {
    event.preventDefault();
    const button = queryForm.querySelector('button'); button.disabled = true;
    try {
      const result = await api('fulfillment', {text:$('#status-message').value});
      $('#status-answer').innerHTML = `<p class="agent-answer">${escape(result.reply)}</p>${stepsHtml(result.trace, 'Fulfillment Agent steps')}`;
      if (result.order) await showOrder(result.order.id);
    }
    catch(e) { notice(e.message,true); }
    finally { button.disabled = false; }
  };
}
async function showOrder(orderId) {
  try {
    const data = await api('fulfillment', { orderId });
    const o = data.order, next = state.stages[state.stages.indexOf(o.status) + 1];
    $('#order-detail').hidden = false;
    $('#order-detail').innerHTML = `<p class="eyebrow">FULFILLMENT AGENT · STORED ORDER STATE</p><h2>${escape(o.id)}</h2><p>${escape(data.reply)}</p><div class="timeline">${o.history.map(h => `<div><strong>${escape(h.status)}</strong><small>${date(h.at)} PKT</small></div>`).join('')}</div>${data.risks.map(r => `<p class="out">△ ${escape(r.message)}</p>`).join('')}${next ? `<button class="primary" id="advance">Move to ${next} →</button>` : '<span class="status">Delivered · journey complete</span>'}`;
    if (next) $('#advance').onclick = () => action($('#advance'), async () => { await api('status', { orderId, status:next }); await showOrder(orderId); }, `Order moved to ${next}.`);
    $('#order-detail').scrollIntoView({ block:'nearest' });
  } catch(e) { notice(e.message, true); }
}
$('#order-filter').onchange = renderOrders;
function renderCatalog() {
  const query = $('#catalog-search').value.toLowerCase();
  const products = state.catalog.filter(p => `${p.name} ${p.category}`.toLowerCase().includes(query));
  $('#catalog-grid').innerHTML = products.length ? products.map(p => `<article class="product-card"><img class="product-photo" src="${escape(p.image)}" alt="${escape(p.name)}" width="600" height="600" loading="lazy" decoding="async"><p class="eyebrow">${escape(p.category)}</p><h3>${escape(p.name)}</h3><p class="delivery-summary">${escape(p.deliveryInfo?.label || '')}</p><div class="product-bottom"><strong>${money(p.price)}</strong><small class="${p.stock ? '' : 'out'}">${p.stock ? `${p.stock} available` : 'Out of stock'}</small></div></article>`).join('') : '<p class="empty">No matching products.</p>';
}
$('#catalog-search').oninput = renderCatalog;
function renderActivity() {
  $('#activity-list').innerHTML = state.activity.length ? state.activity.map(a => `<div class="activity-item"><span class="pill">${escape(a.agent)}</span><strong>${escape(a.tool)}</strong><small>${date(a.at)} PKT</small></div>`).join('') : '<p class="muted">Agent tool activity will appear after your first interaction.</p>';
}
async function action(button, fn, success) {
  const original = button.textContent; button.disabled = true; button.textContent = 'Working…';
  try { await fn(); await refresh(); notice(success); } catch(e) { notice(e.message,true); }
  finally { button.disabled = false; button.textContent = original; }
}
$('#scan').onclick = async () => {
  const button = $('#scan'), original = button.textContent; button.disabled = true; button.textContent = 'Agent working…';
  try {
    const result = await api('scan', {}); await refresh();
    showScan(result);
    notice(result.created ? `${result.created} new alert(s) created by the Fulfillment Agent.` : 'Scan complete. No new risks.');
  } catch(e) { notice(e.message, true); }
  finally { button.disabled = false; button.textContent = original; }
};
const showScan = result => { $('#scan-result').innerHTML = `<p class="agent-answer">${escape(result.reply)}</p>${stepsHtml(result.trace, 'Fulfillment Agent steps')}`; };
$('#load-demo').onclick = () => action($('#load-demo'), async () => { const data = await api('demo', {}); showScan(data.scan); }, 'Three sample orders loaded. The Fulfillment Agent reviewed them and wrote alerts.');
async function init() { try { await refresh(); } catch(error) { notice(error.message,true); } }
init();
