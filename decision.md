# EcomAgent decisions and update log

## Status
Design accepted by the user on 2026-11-08; implementation and verification in progress. Source: EcomAgent_Project_Proposal.docx supplied by the user.

## 2026-11-08 — Requirements and proposed design

### Confirmed requirements
- Build a web application with separate Intake and Fulfillment agents sharing persistent database state.
- Intake extracts product, quantity, budget, and deadline from English, Roman Urdu, and mixed requests; validates against catalog data; asks for clarification; creates valid orders.
- Fulfillment reads actual order state, records timestamped status transitions, detects stuck orders and deadline risk, and creates seller alerts.
- Provide controlled catalog, order, status, risk, and alert tools.
- Include 30–40 intake evaluation cases, 10–15 catalog products, and 20–25 fulfillment scenarios, with held-out evaluation and baseline comparison.
- Provide runnable application, demonstration scenarios, evaluation results, and technical documentation.
- Maintain decision.md and flow.md alongside every subsequent code update, documenting the change, reason, affected components, and verification outcome.

### Initial architecture proposal — accepted, with runtime change recorded below
- Python backend with FastAPI, SQLite persistence, and a responsive browser frontend.
- LangGraph orchestration with separate agent instructions and tool permissions; configurable model provider credentials stored in environment variables.
- An explicitly labeled offline demonstration mode so core workflows can be explored without paid credentials. Its results must be reported separately from LLM evaluation.
- Server-side validation governs prices, availability, quantities, deadlines, and lifecycle transitions. Model output cannot bypass those checks.
- Persist clarification sessions, orders, status history, tool activity, and deduplicated alerts.
- A periodic monitoring job plus a manual scan trigger evaluates fulfillment risks.
- Reproducible evaluation runner produces metrics and case-level results; actual baseline/model measurements require configured credentials. Never invent benchmark results.

### Alternatives considered
- Streamlit: quicker prototype, but less control over conversational and operational screens.
- FastAPI with browser frontend: recommended for clear agent/service boundaries and a polished demo.
- Hosted commerce integrations: unnecessary for the proposal's scenario-based scope.

### Accepted assumptions
- Academic demonstration, one local seller workspace, tens of concurrent users at most, hundreds to a few thousand sample orders.
- Currency is PKR; timezone is Asia/Karachi; budget means total order budget unless the customer specifies per-item budget.
- Local database operations should feel immediate; LLM responses may take several seconds and must show progress or actionable errors.
- No payment processing, live courier integration, or external customer messaging in the initial scope.
- Use synthetic customer data; keep secrets out of source control and logs. Public deployment requires authentication and deployment hardening.
- Local restart persistence is required; high availability and distributed scheduling are outside the initial scope.
- Keep setup, tests, dataset generation, and evaluation documented for student maintenance.

### Remaining configuration
- Architecture was accepted before implementation; the runtime adjustment is documented below.
- Model provider/key can be configured later; its absence must not be represented as a successful LLM evaluation.

### Verification
- Read the complete proposal text from its DOCX XML.
- Inspected the workspace: no existing source files or AGENTS.md found.
- No application code or tests exist yet.

## Update log format
For each code change, append date, change summary, rationale, affected files/components, verification results, and any remaining limitations. Update flow.md whenever behavior or data flow changes.

## 2026-11-08 — Implementation batch 1
- Accepted the user's “okok” following the architecture discussion as authorization to implement.
- Changed backend from Python/FastAPI to JavaScript/Node.js HTTP server because Python is unavailable here; Node 22.14 is installed. SQLite persistence and LangGraph orchestration are retained. Avoided adding a Python installation requirement.
- Added package manifest, lockfile, environment example, and ignore rules. Installed LangGraph and Zod; npm reported zero dependency vulnerabilities at install time.
- Added src/catalog.js (12 products), src/store.js (SQLite schema, validation, inventory reservation, status history, alerts, audit), src/extraction.js (offline extraction and compatible model endpoint), src/agents.js (specialized LangGraph workflows), and src/server.js (HTTP APIs, static serving, per-session serialization, monitoring).
- Added public/index.html, public/style.css, and public/app.js: navy-and-cream operations workspace with overview, conversational intake, review/confirmation, fulfillment history/actions, catalog, and tool activity.
- Design direction: restrained editorial operations dashboard; Georgia headings, system sans-serif body, navy/green/mint palette, 4–8px spacing rhythm, reduced-motion-aware entrance. Clarity of ordering and fulfillment is the primary objective.
- Added scripts/datasets.js, scripts/evaluate.js, and test/system.test.js. Dataset families are synthetic; live baseline measurements require credentials. Evaluation reports distinguish offline extraction from live measurements.
- Verification so far: JavaScript syntax checks passed for backend, agents, extraction, and browser script. Behavioral and browser checks pending.
- Live Fulfillment responses are factual templates over stored state; Intake uses the configurable LLM in live mode. Neither agent may bypass domain validation.
- Local seller demonstration has no authentication. Do not expose it publicly before adding authentication and role-based access.

## 2026-11-08 — Verification repair 1
- Initial behavioral tests exposed an SQL placeholder-count mismatch in create_order: nine schema fields and arguments, ten placeholders. Corrected the insert and explicitly named its columns in src/store.js. The existing confirmation, stock, history, and persistence tests reproduce this defect.
- Initial offline evaluation completed: development field accuracy 96.875%, held-out 93.75%; catalog/order checks and fulfillment risk checks 100% on the synthetic cases. These are demo-mode measurements, not LLM results. Baseline has not run.
- Local HTTP test requests failed inside the restricted sandbox; rerun with network permission is required to distinguish environment restrictions from application behavior.

## 2026-11-08 — Verification and usability batch 2
- All eight backend/HTTP tests passed after the SQL repair when run with localhost permission. SQLite restart persistence, invalid inputs, atomic stock checks, stale preview rejection, idempotency, status progression, alerts, and API boundaries were exercised.
- Browser preview connected successfully at localhost:3000 after starting outside the sandbox. Loaded three sample orders and observed two alerts. Submitted Roman Urdu intake, supplied missing budget/deadline, reviewed the Rs. 1,300 preview, and confirmed one real local test order.
- Screenshot inspection exposed full-width journey bars even for zero orders. Root cause: inline widths were blocked by the content security policy. Replaced inline styling with semantic progress elements in public/app.js and matching stylesheet rules; retained the restrictive policy.
- Code review exposed a quantity-regex boundary that could read the positive suffix of a negative/fractional quantity. Added regression coverage and changed extraction to preserve the full number for rejection by domain validation. Added bare-number quantity clarification and clear invalid ISO date corrections instead of retaining a previous date.
- Added README.md and docs/architecture.md with setup, demo steps, provider configuration, tool boundaries, API, risk policy, evaluation methodology, and extension points. Validation for this batch is pending.
- Added an explicit Fulfillment status question field in the orders screen. The API extracts a supplied order ID from English/Roman Urdu text and returns stored state; missing or unknown IDs are rejected. Added HTTP coverage for the query path.

## 2026-11-08 — Final local verification and handoff
- Final npm test run: 9/9 passing, including complete HTTP ordering, status questions, sample loading, and alert generation. Added quantity/date regressions passed.
- node --check passed for every JavaScript file under src, public, scripts, and test. No separate linter or static type checker is configured; these were syntax and behavioral checks.
- Offline evaluation rerun completed: development field accuracy 96.875%, ambiguity 87.5%, catalog/order correctness 100%; held-out field accuracy 93.75%, ambiguity 100%, catalog/order correctness 100%. Fulfillment stuck/deadline classifications were 100% on the 24 synthetic scenarios. Live provider/baseline remains not run because credentials were not supplied.
- Browser verification: loaded sample data and both alert types; Roman Urdu incomplete intake → clarification → Friday preview → confirmation; timestamped order history; adjacent status progression; natural-language Fulfillment question containing the order ID. After restarting the server, saved orders and conversation remained available.
- Layout verification: desktop overview and 390×844 mobile overview/fulfillment inspected. No page-wide horizontal overflow at mobile width; wide order table scrolls within its container. Keyboard Enter submission and visible focus ring verified. Loading/disabled states observed. No console errors appeared after the final reload. Live provider failure UI and full screen-reader behavior were not exercised.
- Corrected journey bars verified visually: zero-stage counts show empty bars, other stages show proportional progress.
- Saved docs/preview.png and left the local browser preview open. Local database intentionally contains three sample orders and one browser-created test order; no external orders or messages were sent.
- Dataset export now includes datasets/catalog.json alongside the 36 intake and 24 fulfillment cases, keeping reproducible initial catalog facts visible independently of code.
- Application is running at http://localhost:3000 in offline demo mode. Remaining setup for live LLM behavior: configure .env and restart; README documents the steps and limitations.

## 2026-11-19 — Make the agents truly agentic
### Why
Review found the previous version was a fixed pipeline: Intake ran extract → validate with no tool choice, Fulfillment had no model and wrote template alerts, `search_catalog` was only logged, and the baseline and status-query metric were not run. That did not match "agents given controlled tools" in the proposal.

### Changes
- `src/agents.js`: one reusable LangGraph loop (think → act → think, max 6 rounds). Intake Agent, Fulfillment monitor and Fulfillment status agent each have their own prompt and tool set.
- `src/tools.js` (new): `search_catalog`, `update_order_draft`, `list_at_risk_orders`, `get_order`, `list_orders`, `create_alert`. Zod argument checks, per-agent permissions, errors returned to the agent.
- `src/llm.js` (new): OpenAI-compatible tool-calling client.
- `src/planners.js` (new): offline rule-based brains with the same interface, so the demo works without a key and is labelled as offline.
- `src/store.js`: guarded `createAlert` (refuses risks not in stored data), `newRisks`, `seedOrder`, alert columns `action`, `customer_message`, `source` with in-place migration; removed the old template monitor.
- `src/extraction.js`: plurals, `hazar`, `tak`, Roman Urdu weekdays and number words.
- `src/server.js`: scan and status questions go through the Fulfillment Agent; monitoring runs serialized and only invokes the agent for new risks.
- `scripts/`: messy (15) and status-question (10) datasets; evaluation runs real agents, compares with baseline in live mode, adds alert-decision and status-query accuracy.
- `public/`: agent steps panel, recommended action and customer draft on alerts, agent answers for questions and scans, new suggestion chips.

### Decisions
- Agents get no tool to create orders or change status; the customer confirms and the seller moves stages. Keeps irreversible actions with humans.
- Risk detection stays deterministic; the agent decides the response. Reliable detection, agentic handling, limited model cost.
- The order brief is rebuilt by server code from the saved draft, never from model text.

### Verification
- 14 automated tests pass, including a live-mode test against a fake OpenAI-compatible server (tool call → tool result → final reply).
- Offline evaluation run; report states that offline results are not LLM results.
- Browser check of overview, intake and fulfillment screens; preview image updated.
- Not done: live LLM and baseline evaluation (needs credentials).

## 2026-11-27 — Offline agent understood too little
### Problem
The user typed `2 ,total busgt is 2000 and i need delivery in 3 days`. The offline rules did not catch the leading "2", the typo "busgt", the word "total", or "in 3 days", so nothing was saved and the agent repeated the same three questions.

### Changes
- `src/extraction.js`: budget typos (words close to "budget"), budget phrases (total, up to, around, max, spend), a leading quantity ("2, …"), "x2", "need 2", "a couple of", and relative dates ("in 3 days", "3 din", "next week", "agle hafte", "parson").
- `src/planners.js`: when nothing new is understood, the agent says so honestly, shows what it already has and gives an example, instead of repeating the questions. It no longer lists the whole catalog for text like "hello". Over-budget/out-of-stock explanation now comes before the alternatives.
- New regression test for this exact message.

### Verification
15 tests pass. Offline evaluation: template splits unchanged at 100%; messy set 95% field / 86.7% order correctness (was 85% / 60%). Note the fixes were inspired by real user input, not by the messy dataset, but some patterns overlap, so the offline messy score remains somewhat optimistic.

## 2026-11-27 — Automatic rate-limit fallback
- User authorized automatic offline rules when Groq rate limits are reached; no additional design confirmation is needed for this agreed behavior.
- Added src/rate-limit.js and updated src/llm.js: structured HTTP 429 errors, shared provider cooldown, Retry-After seconds/date parsing, 60-second default, retry on a subsequent request after expiry.
- Updated src/agents.js: only 429/cooldown failures select the existing planner; retain current graph/tool results and stay offline for that response. Surface fallback metadata, audit step, and persistent Intake history label. No order is automatically confirmed.
- Updated src/server.js and public/app.js: state exposes cooldown, UI distinguishes temporary offline rules, API responses show notices and tool traces.
- Updated scripts/evaluate.js: strict --live evaluations disable fallback. Updated README with configuration, semantics, and limitations. API key and .env are untouched.
- Added test/fallback.test.js: Retry-After parsing/expiry, successful fallback and preview, shared Intake/Fulfillment cooldown, automatic live retry, no automatic order creation, persistent label, strict-mode rejection, and authentication errors. Focused tests passed 3/3 using fake provider responses; no real quota consumed. Full regression results recorded below.

- Full regression verification: npm.cmd test passed 18/18 tests (fake provider plus localhost HTTP integration). No real Groq requests or credits used. UI notice/indicator code syntax checked; browser rendering of this new notice has not been exercised.

## 2026-11-27 — Fix live model configuration
- Screenshot showed a generic provider failure. Inspection found LLM_MODEL still contained the instructional placeholder your_exact_groq_model_id. Replaced it with Groq's documented openai/gpt-oss-20b model; API key unchanged and not printed. This model is hosted by Groq, not billed through an OpenAI API account. Live synthetic smoke test follows.

- Live smoke-test result: Groq returned HTTP 401 authentication failure after model correction. No order created (in-memory database). Configured key is populated but provider rejects it; user must replace it with a valid Groq key locally. No secrets printed. Rate-limit fallback correctly does not conceal authentication errors. Live operation remains blocked on valid credentials.

## 2026-11-27 — Switch configured provider to Gemini
- User requested Gemini support and will supply their own key locally.
- Selected gemini-3.5-flash-lite using Google's current official model and pricing documentation: text output, function calling, and free-tier availability listed. Actual account access/quota remains to be verified after key entry.
- Configure .env/.env.example with AGENT_MODE=llm, Google's v1beta/openai endpoint, and exact model ID. Preserve existing .env API key; user must replace the previous Groq key. Sanitized .env.example contains no credentials.
- src/llm.js preserves provider extra_content continuation metadata across tool turns. Existing tool-call metadata remains intact. public/app.js uses provider-neutral fallback wording.
- Existing JSON baseline adapter supports the same endpoint without new dependencies; LangGraph and SQLite workflows are unchanged. Automatic 429 fallback remains; non-rate-limit errors are not converted to offline success.
- Added test/gemini.test.js with mocked compatible endpoint, authorization, model ID, tool execution round-trip, continuation metadata, server-calculated preview, no automatic order creation, and JSON baseline coverage. No real Gemini/Groq request was made for this change. Updated README with model selection and key instructions.

- Verification: full npm.cmd test passed 20/20 tests, including two Gemini-compatible contract tests, 429 recovery, strict evaluation, and order/HTTP regressions. JavaScript syntax checks passed. No live Gemini verification yet; user is supplying the key next.

## 2026-11-27 — Product separation and language matching
- User identified the combined customer/vendor experience and asked how to position this as a business workflow product. User authorized choosing the implementation sequence. Decision: establish separate customer and seller experiences and actual data permissions first; document integration milestones without claiming nonexistent integrations.
- Positioning: EcomAgent is the AI order operations backend; Gift Studio is a fictional example business/customer channel. A full business OS and multi-tenant SaaS are outside this implemented phase.
- Added src/access.js: first local seller-password setup; salted scrypt password hashes; random HttpOnly/SameSite cookies with stored token hashes; seller login/logout; five-failure login throttle; separate browser customer identities and conversation ownership. Added additive app_settings, browser_sessions, conversation_owners tables. No database reset is performed.
- Updated src/server.js: / welcome entry, /shop customer storefront, /seller seller-only workspace. Seller state/status/actions/scans/alerts/demo require login. Customer state exposes only catalog/mode/own orders; chat, confirmation and history verify ownership. Guest orders last for the browser identity; old unowned orders remain seller-visible only.
- Added public/welcome.html, public/shop.html, public/shop.js, public/seller.js, public/portal.css. Updated public/index.html and public/app.js: removed customer conversation UI/code from seller workspace, added storefront links and sign out. Customer has its own catalog, chat, confirmation, own-order history, and no seller controls or tool/audit feed. On a failed chat request the optimistic bubble is removed, avoiding duplicate failed messages.
- Language root causes: hardcoded greeting, general model instruction, no persisted per-turn language, and English-only offline templates. Added src/language.js; updated src/agents.js and src/planners.js for English/Roman Urdu routing, neutral follow-up persistence, explicit live prompt policy, and localized offline replies. New storefront starts with neutral English; confirmations use saved language. Internal seller UI/tool labels remain English.
- Updated src/tools.js and monitoring prompts/planner: include stored customerLanguage in risk/order facts and match customer-facing delay drafts. No actual notifications are sent; removed unverified promises from offline customer delay drafts.
- Language detection is heuristic (English/Roman Urdu only). Live model compliance is guided by explicit prompts, not guaranteed translation of arbitrary languages. Product names, order IDs, price/date facts, and lifecycle labels are preserved.
- Updated test/system.test.js for intentional Roman Urdu behavior and authenticated HTTP workflow. Added test/language.test.js and test/access.test.js for language switching, prompt policy, delay-draft language, seller boundaries, customer isolation, forbidden cross-customer actions, tracking/status updates, password hashing and logout. No regressions were weakened to avoid authentication checks.
- Final verification: JavaScript syntax checks passed for src/public/scripts/test. npm.cmd test passed 26/26 actual tests. Offline evaluation completed with original synthetic scores (template cases 100%, messy field 95%, messy order correctness 86.7%, fulfillment/status checks 100%); no live LLM/baseline measurements claimed.
- Browser verification on isolated localhost:3001/in-memory/offline mode: welcome page, customer catalog, English clarification, Roman Urdu follow-up/preview, confirmation and own-order tracking. Seller setup screen inspected; seller login/action boundaries verified in HTTP tests. Mobile customer chat and seller setup inspected at 390px with no page-wide horizontal overflow; keyboard Enter used. Browser console had no errors on customer flow. Authenticated seller dashboard rendering after code cleanup was not separately exercised in browser.
- Updated README, docs/architecture.md, docs/product.md, flow.md and generated offline reports. Product guide includes positioning, actor diagram, five-minute demonstration, and integration roadmap.
- Limitations: single seller/business; anonymous customer cookies (30 days), seller sessions (8 hours); no account recovery, payment/address collection, external adapters, partner API keys, webhooks or multi-business isolation. Initial seller setup must be completed locally. Public hosting still requires deployment hardening and durable identity/recovery design. No real API key, .env, or existing orders were used/modified during verification.

## 2026-11-27 — Feasible delivery time and customer consent
- User requested that a same-day date produce a realistic future delivery estimate and explicit timing approval before order confirmation.
- Added src/delivery.js: product-specific demo stage durations, quantity batching, server-clock ETA rounded up to an hour, 15-minute quotes, draft/price/policy fingerprints, and bilingual factual explanations. Birthday Hamper example totals 40 elapsed hours. These are clearly documented demonstration policies, not actual courier promises.
- Updated src/tools.js and src/agents.js: compute timing during controlled draft validation; return deliveryOffer and withhold the confirm preview if too early. Server replaces unsupported same-day LLM promises with the computed proposal. approveDelivery checks identity/revision/offer/fingerprint/expiry and prepares a separate confirmation preview; no order/stock mutation happens at approval.
- Updated src/server.js with owner-protected /api/approve-delivery and unchanged per-session serialization. Delayed sample data explicitly uses the internal scenarioOnly bypass; no customer API parameter enables it.
- Updated src/store.js: additive requested_deadline, estimated_delivery, timing_approved_at, fulfillment_plan columns; final domain-level feasibility guard; original request/agreed time/duration snapshot are retained. Risk checks honor each new order's duration snapshot; legacy orders retain their original risk policy. Existing databases are not reset.
- Updated src/planners.js and public/shop.js/shop.html/portal.css: conversational proposal, requested vs estimated PKT timestamps, preparation/transit breakdown, Approve delivery time before Confirm & place order, expired/stale proposal handling, and own-order tracking of original/agreed/estimated times. Live and offline paths share the same gate.
- Added test/delivery.test.js: same-day proposal, exact fixed-clock estimate, explicit approval, no premature inventory/order creation, persisted timing facts, risk alignment, idempotent confirmation, stale/forged/expired rejection, quantity duration, direct service bypass rejection, customer ownership, and overriding an LLM's false delivery promise.
- Verification: final npm.cmd test passed 31/31 tests; offline evaluation completed and retains existing synthetic metrics. Runner records case-level timingApprovalRequired and clarifies that legacy order-correctness metrics do not measure timing consent. Mock providers only; no real Gemini key or quota used.
- Browser verification (isolated memory DB, demo mode): Roman Urdu same-day Birthday Hamper request returned a 40-hour later PKT estimate; only Approve delivery time was available. Approval showed the revised preview but no order. Separate confirmation produced one order and tracked original request plus agreed deadline. No browser console errors observed.
- Updated README, docs/architecture.md, flow.md, and generated reports. Limitations: no live courier/working-calendar/queue calculations; configurable policies live in code; estimates expire after 15 minutes; actual delivery remains a fulfillment estimate.

## 2026-11-27 — Product-specific delivery profiles, cake variants, and catalog photos
- User requested realistic per-product timelines and clarified that ready-made and custom cakes must differ. User also requested product pictures and explicitly declined a public illustrative label.
- Expanded the curated catalog to 13 items: retained birthday-cake ID as Ready-made Birthday Cake (existing stock/price preserved), added Custom Birthday Cake with its own ID, price, capacity and aliases. No external training dataset is needed for product photos; the existing structured catalog remains authoritative.
- Replaced flat elapsed-hour policies in src/delivery.js with versioned business profiles: daily 09:00–18:00 PKT preparation/local delivery, same-day product cutoffs, and Monday–Saturday courier dispatch/transit with a 15:00 cutoff and no Sunday courier arrival. Ready-made cake: 1 working hour of handling/boxing + 2 local service hours, before 15:00; custom cake: 17.5 preparation working hours + local delivery, normally 2–3 preparation days. Production/packing scale per ten-unit batch. All profiles are explicitly fictional Gift Studio assumptions, not researched carrier guarantees.
- New policy snapshots are used by both ETA and fulfillment risk checks, avoiding closed-hour false delay alerts. Older orders retain prior snapshots. Approval expiry stays enforced even if the refreshed ETA coincidentally matches the old ETA; stale quotes cannot bypass consent. Modified store serialization remains backwards-compatible with raw hour maps.
- Updated extraction/planner: generic cake is ambiguous, specific alias spans beat contained generic matches, and multiple genuinely different products remain ambiguous. A short custom/ready-made response uses cake context. Search filters to best-matching available candidates; fixed an irrelevant hamper suggestion observed during browser review.
- Generated 13 separate product photos using the built-in image_gen tool, copied them locally to public/assets/products, and recorded the exact prompt set in docs/assets.md. No external image host, product-image dataset, or user's provider key is required at runtime. As requested, no illustrative label/badge appears in the storefront or seller catalog.
- Updated public shop/seller cards with photos, alt text, lazy loading, and visible delivery summaries. Timing offers distinguish working preparation time, courier days/local transit, shop hours, and elapsed calendar waiting. Updated static asset allowlist/cache headers.
- Updated catalog export to include 13 products/images/delivery metadata. Evaluation examples now explicitly name ready-made cake when the expected product is specific; generic cake ground truth is ambiguous. Existing offline language/catalog metrics remain scoped to the synthetic dataset and no live measurements were invented.
- Added test/product-policy.test.js for ready-made/custom behavior, same-day cutoff, night-time rollover, Sunday courier handling, working-hour stuck checks, aliases, short clarification, strongest search matches, all 13 image files, asset serving, and preservation of stock/price. Existing workflow fixtures use sufficiently future dates to isolate unrelated concerns; the dedicated timing tests retain exact fixed-clock calendar assertions.
- Verification: final npm.cmd test -- --test-reporter=dot passed all 37 tests. Offline evaluation completed with template field/catalog checks 100%, messy field 95%, messy order correctness 86.7%, fulfillment/status checks 100% on the small synthetic scenarios. Syntax checks passed; no real Gemini/Groq requests made.
- Browser inspection in isolated offline/in-memory preview: all 13 images loaded with correct alt text; full catalog visually reviewed. Ready-made/custom photos and delivery summaries were distinct. Generic cake clarification and subsequent custom-cake future-time proposal were checked. At 390px the page had no horizontal overflow; no browser console errors observed. Seller cards share the same asset metadata/markup but authenticated seller image rendering was not separately inspected.
- Updated README, docs/architecture.md, docs/delivery-profiles.md, docs/assets.md, flow.md, datasets and offline reports. Limitations: no live capacity/queue, public-holiday, distance or address validation; originals are PNGs and should receive optimized derivatives for bandwidth-sensitive hosting. Existing database and .env are not overwritten by application of these files.

## 2026-11-27 — Prepare configuration example for Git
- User requested clearing the API-key value from .env.example before staging the project. Replaced LLM_API_KEY value with an empty template entry and verified it is blank. Actual .env and its key were not edited. Existing .gitignore excludes .env, node_modules and local SQLite files. No Git commit or push performed.
