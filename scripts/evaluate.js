// Evaluation runner.
//   npm run evaluate            -> offline: agents run with the rule-based planner (no API key needed)
//   npm run evaluate -- --live  -> live: agents run with the LLM, plus the single-prompt baseline
// Strict live measurements must never silently include offline fallback.
if (process.argv.includes('--live')) process.env.LLM_FALLBACK = 'off';

import { mkdirSync, writeFileSync } from 'node:fs';
import { Store, assessRisk } from '../src/store.js';
import { completion } from '../src/extraction.js';
import { makeIntake, intakeMessage, makeFulfillment, runMonitor, askFulfillment } from '../src/agents.js';
import { normalizeDeadline } from '../src/tools.js';
import { intakeCases, messyCases, fulfillmentCases, statusOrders, statusCases, referenceTime, writeDatasets } from './datasets.js';

const live = process.argv.includes('--live');
const mode = live ? 'llm' : 'demo';
const now = new Date(referenceTime);
const FIELDS = ['productId', 'quantity', 'budget', 'deadline'];
writeDatasets();

// Deadlines are compared by calendar day in Pakistan time, so "Friday 23:59" and "Friday 18:00" both count.
const day = v => { if (v == null) return null; const iso = normalizeDeadline(v); return iso === 'invalid' ? 'invalid' : new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Karachi' }); };
const same = (k, a, b) => (k === 'deadline' ? day(a) === day(b) : (a ?? null) === (b ?? null));
const mean = xs => (xs.length ? xs.reduce((a, b) => a + Number(b), 0) / xs.length : null);
const pct = v => (v == null ? 'not run' : `${(v * 100).toFixed(1)}%`);

/* ---------------- Intake: agent ---------------- */
const store = new Store();
const intake = makeIntake(store, mode);
const allIntake = [...intakeCases, ...messyCases];
const intakeResults = [];
for (const c of allIntake) {
  let fields = {}, error = null, trace = [], timingApprovalRequired = false;
  try {
    const r = await intakeMessage(store, intake, `eval-${c.id}`, c.text, { now });
    fields = store.session(`eval-${c.id}`).fields; trace = r.trace.map(s => s.tool); timingApprovalRequired = !!r.deliveryOffer;
  } catch (e) { error = e.message; }
  const fieldResults = Object.fromEntries(FIELDS.map(k => [k, same(k, fields[k], c.expected[k])]));
  const ambiguous = FIELDS.some(k => fields[k] == null);
  const valid = !error && !store.validate(fields, now).errors.length;

  /* ---------------- Intake: single-prompt baseline (live only) ---------------- */
  let baseline = { status: 'not run', reason: 'Requires --live and model credentials.' };
  if (live) {
    try {
      const p = await completion([
        { role: 'system', content: `You are a single-prompt order assistant with no tools and no database. Today is ${referenceTime} (Pakistan is UTC+5). Static catalog: ${JSON.stringify(store.catalog().map(({ aliases, ...p }) => p))}. Return only JSON with productId, quantity, budget (total PKR), deadline (YYYY-MM-DD), ambiguous (true if any field is missing or unclear), valid (true if the order can be placed now: product exists, enough stock, total within budget, future deadline). Use null for missing fields.` },
        { role: 'user', content: c.text },
      ]);
      const fr = FIELDS.map(k => same(k, p[k], c.expected[k]));
      baseline = { status: 'measured', predicted: p, fieldAccuracy: mean(fr), ambiguityCorrect: p.ambiguous === c.expected.ambiguous, orderCorrect: p.valid === c.expected.valid };
    } catch (e) { baseline = { status: 'failed', error: e.message }; }
  }
  intakeResults.push({ id: c.id, split: c.split, text: c.text, expected: c.expected, fields, trace, fieldResults, ambiguityCorrect: ambiguous === c.expected.ambiguous, orderCorrect: valid === c.expected.valid, usedSearch: trace.includes('search_catalog'), timingApprovalRequired, error, baseline });
}

/* ---------------- Fulfillment: risk detection (time rules) ---------------- */
const riskResults = fulfillmentCases.map(c => {
  const risks = assessRisk(c.order, now);
  return { id: c.id, split: c.split, stuckCorrect: risks.some(r => r.kind === 'stuck') === c.expected.stuck, deadlineCorrect: risks.some(r => r.kind === 'deadline') === c.expected.deadline };
});

/* ---------------- Fulfillment: agent alert decisions ---------------- */
const fStore = new Store();
for (const c of fulfillmentCases) fStore.seedOrder({ id: c.order.id, status: c.order.status, stage_at: c.order.stage_at, deadline: c.order.deadline });
let monitorRun = { error: null, trace: [] };
try { monitorRun = await runMonitor(fStore, makeFulfillment(fStore, mode), { now }); } catch (e) { monitorRun.error = e.message; }
const alertResults = fulfillmentCases.map(c => {
  const alerts = fStore.alerts().filter(a => a.order_id === c.order.id);
  const kinds = new Set(alerts.map(a => a.kind));
  const correct = kinds.has('stuck') === c.expected.stuck && kinds.has('deadline') === c.expected.deadline;
  const deadlineAlert = alerts.find(a => a.kind === 'deadline');
  return { id: c.id, split: c.split, correct, actions: alerts.map(a => a.action), customerMessageWhenNeeded: !c.expected.deadline || Boolean(deadlineAlert?.customer_message) };
});

/* ---------------- Fulfillment: status questions ---------------- */
const sStore = new Store();
for (const o of statusOrders) sStore.seedOrder({ ...o, stage_at: new Date(now - 3600000).toISOString(), deadline: new Date(+now + 100 * 3600000).toISOString() });
const statusAgents = makeFulfillment(sStore, mode);
const STATUS_WORDS = ['Confirmed', 'Production', 'Packed', 'Shipped', 'Delivered'];
const statusResults = [];
for (const c of statusCases) {
  let reply = '', trace = [], error = null;
  try { const r = await askFulfillment(sStore, statusAgents, c.text, { now }); reply = r.reply; trace = r.trace.map(s => s.tool); } catch (e) { error = e.message; }
  const mentioned = STATUS_WORDS.filter(w => new RegExp(`\\b${w}\\b`, 'i').test(reply));
  let correct;
  // Correct = the agent read the order from the database and its reply names the stored status.
  if (c.expected.status) correct = trace.includes('get_order') && mentioned.includes(c.expected.status);
  else if (c.expected.asksForId) correct = /\bID\b/i.test(reply) && !trace.includes('get_order');
  else if (c.expected.notFound) correct = /not found|could not find|no order|doesn.t exist|does not exist/i.test(reply);
  else correct = new RegExp(`\\b${c.expected.count}\\b`).test(reply) && trace.includes('list_orders');
  statusResults.push({ id: c.id, text: c.text, expected: c.expected, reply, trace, correct, error });
}

/* ---------------- Summary ---------------- */
const summary = {};
for (const split of ['development', 'heldout', 'messy']) {
  const rs = intakeResults.filter(r => r.split === split), bs = rs.filter(r => r.baseline.status === 'measured');
  summary[split] = {
    cases: rs.length,
    agent: { fieldAccuracy: mean(rs.flatMap(r => Object.values(r.fieldResults))), ambiguityAccuracy: mean(rs.map(r => r.ambiguityCorrect)), orderAccuracy: mean(rs.map(r => r.orderCorrect)) },
    baseline: bs.length ? { cases: bs.length, fieldAccuracy: mean(bs.map(r => r.baseline.fieldAccuracy)), ambiguityAccuracy: mean(bs.map(r => r.baseline.ambiguityCorrect)), orderAccuracy: mean(bs.map(r => r.baseline.orderCorrect)) } : null,
  };
}
const fulfillment = {
  stuckDetection: mean(riskResults.map(r => r.stuckCorrect)),
  deadlineDetection: mean(riskResults.map(r => r.deadlineCorrect)),
  agentAlertCorrectness: monitorRun.error ? null : mean(alertResults.map(r => r.correct)),
  customerMessageWhenNeeded: monitorRun.error ? null : mean(alertResults.map(r => r.customerMessageWhenNeeded)),
  statusQueryAccuracy: mean(statusResults.map(r => r.correct)),
  monitorError: monitorRun.error,
};
const limitations = [
  'Small synthetic datasets; results show behaviour on these cases only, not production accuracy.',
  'Order correctness here measures extracted/catalog-valid future requests, not delivery-time consent. Case-level timingApprovalRequired records proposals; test/delivery.test.js covers timing approval, final confirmation, expiry and protection from unsupported model promises.',
  'Template cases (development/heldout) come from the same templates the offline rules were written for, so offline scores on them are optimistic. The messy set was written separately and is the fairer test.',
  'Offline mode uses rule-based planners in the same LangGraph tool loop; it is NOT an LLM. Live results need --live and credentials.',
  'Messy cases 1, 2 and 4 were also used as examples while improving the offline rules, so the offline messy score is slightly optimistic.',
  'Deadlines are compared by calendar day in Pakistan time.',
  'Status answers count as correct when the agent read the order and its reply names the stored status.',
  'Baseline receives the same static catalog facts but no tools, no database and no conversation memory.',
];
const report = { at: new Date().toISOString(), mode: live ? `live LLM agents (${process.env.LLM_MODEL}) + single-prompt baseline` : 'offline: rule-based planners inside the agent loop (no LLM)', referenceTime, limitations, summary, fulfillment, intake: intakeResults, alerts: alertResults, monitorTrace: monitorRun.trace, status: statusResults };

mkdirSync('reports', { recursive: true });
writeFileSync('reports/evaluation.json', JSON.stringify(report, null, 2) + '\n');
const row = (name, m) => `| ${name} | ${m ? pct(m.fieldAccuracy) : 'not run'} | ${m ? pct(m.ambiguityAccuracy) : 'not run'} | ${m ? pct(m.orderAccuracy) : 'not run'} |`;
const md = `# Evaluation results

Mode: ${report.mode}

Run: ${report.at} · Reference time: ${referenceTime}

## Intake Agent

${['development', 'heldout', 'messy'].map(split => `### ${split} (${summary[split].cases} cases)

| System | Field accuracy | Ambiguity detection | Order correctness |
| --- | --- | --- | --- |
${row(live ? 'Agent (LLM + tools + state)' : 'Agent (offline planner + tools + state)', summary[split].agent)}
${row('Single-prompt baseline (no tools/state)', summary[split].baseline)}
`).join('\n')}
## Fulfillment Agent

| Metric | Result |
| --- | --- |
| Stuck-order detection (time rules) | ${pct(fulfillment.stuckDetection)} |
| Deadline-risk detection (time rules) | ${pct(fulfillment.deadlineDetection)} |
| Agent alert correctness (right orders, right kinds) | ${pct(fulfillment.agentAlertCorrectness)} |
| Customer message written when a deadline is at risk | ${pct(fulfillment.customerMessageWhenNeeded)} |
| Status query accuracy (${statusResults.length} questions) | ${pct(fulfillment.statusQueryAccuracy)} |
${fulfillment.monitorError ? `\nMonitor error: ${fulfillment.monitorError}\n` : ''}
## Limitations

${limitations.map(l => `- ${l}`).join('\n')}
`;
writeFileSync('reports/evaluation.md', md);
console.log(md);
store.close(); fStore.close(); sStore.close();
