# EcomAgent system flow

Status: tool-calling agents implemented and verified offline (14 tests, offline evaluation); live provider evaluation requires credentials. Updated 2026-11-19.

## Intake
1. Customer submits a message to a persistent conversation.
2. The Intake Agent loop starts: the brain reads the conversation and the saved draft and decides which tools to call.
3. `update_order_draft` saves any product, quantity, budget or deadline the customer gave and returns what is still missing or invalid.
4. If the product is unclear, out of stock or over budget, the agent calls `search_catalog` and suggests real options.
5. The agent writes one reply (questions, options, or a summary). The server rebuilds the order brief from the saved draft.
6. Customer reviews the brief and presses Confirm.
7. Order creation atomically persists the order, stock reservation, initial Confirmed status, and status history. Duplicate confirmation must not create another order.
8. Both agents can retrieve the same persisted order.

## Fulfillment
1. Seller views orders and their recorded histories.
2. Validated transitions follow Confirmed → Production → Packed → Shipped → Delivered.
3. Every transition stores its timestamp and audit event.
4. Status questions go to the Fulfillment Agent, which chooses `get_order` or `list_orders` and answers from stored state; without an order ID it asks for one.
5. A scheduled or manual monitoring pass checks stage age and remaining time with time rules. If there is a new risk, the Fulfillment Agent runs: `list_at_risk_orders` → decides an action per risk → `create_alert`.
6. Alerts store the agent's seller message, recommended action and optional customer message; `create_alert` refuses risks not shown by stored data.
7. Seller can acknowledge alerts; repeated scans avoid duplicates. Advancing the order clears obsolete alerts, while timestamped order history remains persisted.

## Shared state and boundaries
- Browser → Node.js HTTP routes → agent loop (think → tools → think) → controlled tools → SQLite.
- Catalog and stored order state are authoritative; generated text cannot override them.
- Intake and Fulfillment coordinate through the database rather than directly calling each other.
- Environment variables supply credentials; secrets never travel to the browser.
- Tool and provider failures leave an actionable error without falsely confirming mutations.
- Offline demonstration and live LLM operation are visibly distinguished.

## Evaluation
1. Load versioned catalog, intake cases, and fulfillment timelines.
2. Separate development examples from held-out examples.
3. Run the full agents on every case: field accuracy, ambiguity, order correctness (template and messy sets), stuck/deadline detection, agent alert decisions, and status questions.
4. Compare specialized agents against a separately configured single-prompt baseline on identical cases.
5. Save case-level outcomes, aggregate metrics, mode, provider/model, and run configuration.
6. Report unavailable live-model measurements as not run.

## Flow update history
- 2026-11-08: Recorded initial proposed intake, fulfillment, persistence, and evaluation flows from the proposal. No application behavior has been implemented.
- 2026-11-08: Implemented intake extract → catalog lookup → validate → clarify/review. A separate confirmation action revalidates stock and commits the order atomically. Session revisions reject stale previews; serialization prevents same-session concurrent writes.
- 2026-11-08: Implemented fulfillment observe → factual status response or risk scan. Adjacent forward-only status actions persist history and clear obsolete alerts. Monitoring runs every 60 seconds; repeated alerts are deduplicated per order and risk type.
- 2026-11-08: Added explicit sample-data loading: three orders including a Production order aged 30 hours and due in eight hours, yielding stage-delay and deadline alerts.
- 2026-11-08: Added restart-persistent chat sessions. Offline demonstration extracts supported patterns; live Intake sends messages/catalog to a configured compatible LLM endpoint. Fulfillment remains deterministic over database state in both modes.
- 2026-11-08: Fixed order insertion to match the nine persisted columns; transaction boundaries and confirmation flow are unchanged.
- 2026-11-08: Demo extraction now passes signed/fractional quantities to validation without truncation, accepts bare-number quantity clarification, and clears an invalid ISO deadline correction. Journey visualization now uses semantic progress values under the existing security policy.
- 2026-11-08: Seller may enter a natural-language status question containing an order ID. Fulfillment resolves that ID and reads the persisted order/history; it never guesses an order from an unspecified customer identity.
- 2026-11-08: Verified the end-to-end customer and seller flows in the browser and nine automated tests. Exported reproducible catalog/intake/fulfillment JSON, offline evaluation reports, architecture/setup documentation, and a dashboard preview. Live-provider/baseline results remain unmeasured.
- 2026-11-19: Converted both agents into LangGraph tool-calling loops (think → act). Intake chooses between `search_catalog` and `update_order_draft`; Fulfillment monitor chooses `list_at_risk_orders`, `get_order`, `create_alert` and records a recommended action and customer message; Fulfillment status agent chooses `get_order` / `list_orders`. Offline planners use the same loop. Evaluation now runs the agents, adds a messy set, alert-decision accuracy and status-query accuracy. UI shows agent steps, recommended actions and customer drafts.

## 2026-11-27 — Rate-limit recovery flow
Live think → provider call → HTTP 429 → shared cooldown recorded → existing offline planner consumes current conversation/tool results → validated tools → labelled offline reply. Remaining think steps in that invocation stay offline. Other requests use offline rules during cooldown. First subsequent request after cooldown tries live mode again. Invalid keys, network failures, and non-429 HTTP errors remain errors. --live evaluation disables fallback. Database and confirmation flows are unchanged.

- 2026-11-27: Corrected live provider model configuration from placeholder to Groq openai/gpt-oss-20b. Request flow and 429-only fallback policy unchanged.

## 2026-11-27 — Gemini provider path
Browser → existing agent graph → Gemini OpenAI-compatible /v1beta/openai/chat/completions → permitted local tools → return tool results plus preserved continuation metadata → final reply. The model ID is gemini-3.5-flash-lite; the API key is supplied locally through .env. Intake/Fulfillment, confirmation, and shared state boundaries stay unchanged. HTTP 429 still selects labelled offline planners during the provider cooldown. Live account verification awaits the user's Gemini key.

## Current actor boundaries on 2026-11-27
1. / links to /shop and /seller. Gift Studio is the example customer channel; EcomAgent is the operations backend.
2. Customer visits /shop → server issues anonymous HttpOnly browser identity → server allocates/resumes a conversation owned by that identity.
3. Latest message → select English/Roman Urdu (neutral messages retain prior language) → Intake tool loop → authoritative validation → localized reply + preview. Customer explicitly confirms → ownership check + unchanged atomic order creation/stock reservation.
4. /api/customer/state filters orders by customer ownership. Customer refreshes My orders to see recorded stage history. Customers cannot list all orders, view audit/alerts, move statuses or run seller tools.
5. Seller visits /seller → first local password setup, or password login → hashed persistent seller session → operations dashboard. Validated stage actions update the same order database. Logout revokes the seller token.
6. Fulfillment monitors real stored times → internal English alerts/actions + optional customer draft matching saved language. Seller approves actual business actions; no customer messages are automatically transmitted.
7. Live Gemini and 429-only offline fallback continue through the same language and authorization boundaries. English/Roman Urdu prompts and offline templates are tested; live-provider compliance is not a measured language benchmark.
8. Existing database is extended with settings/token/ownership tables on restart. Existing orders remain seller-visible; legacy unowned conversations are not claimable by a new guest.
9. Future integrations must introduce scoped partner credentials, channel identities, idempotent messages, and reliable signed outbound event delivery. They are roadmap items, not connected channels in this build.

Verification: 26/26 automated tests, offline evaluation, isolated browser customer flow, seller setup screen, and 390px layout checks. See decision.md and docs/product.md for limitations and demonstration steps.

## 2026-11-27 — Requested deadline → proposed timing → consent → confirmation
1. Customer supplies product, quantity, budget and requested deadline.
2. Intake's update_order_draft validates real catalog/stock/price, then computes deterministic product preparation/packing/shipping duration and earliest estimated PKT delivery time.
3. If deadline is feasible: show review with estimate and allow ordinary final confirmation.
4. If too soon: store a fingerprinted, expiring deliveryOffer; show requested time vs proposed time and duration breakdown; withhold Confirm. The server's factual timing explanation takes precedence over unsupported model promises.
5. Customer clicks Approve delivery time → ownership/current revision/exact offer/price/policy/expiry checks → persist explicit agreement and revised deadline → show review. No order or stock reservation yet.
6. Customer separately clicks Confirm & place order → revalidate all fields, stock, price and timing → transaction creates order and reserves stock once.
7. Persist original requested deadline, agreed deadline, estimated delivery, approval timestamp and stage-duration snapshot. Fulfillment uses the agreed deadline and duration snapshot. Legacy orders remain intact.
8. Changed or expired offers cannot be reused. A new message refreshes the timing proposal. Quotes are editable demo-business estimates, not courier guarantees; queue/location/working-calendar logic is future work.

Verification: 31/31 tests plus isolated browser approval-before-confirmation flow; real provider quota untouched.

## 2026-11-27 — Cake variants, service calendars, and product photos
1. Customer browses 13 product cards with local photos and per-product delivery summaries. No public illustrative badge is shown.
2. Generic cake request → clarify Ready-made Birthday Cake vs Custom Birthday Cake. A specific name or cake-context short answer selects the variant; product IDs, stock and prices remain validated.
3. ETA planning → preparation/packing within daily 09:00–21:00 PKT → same-day cutoff for local ready/fresh items OR courier dispatch cutoff and Mon–Sat transit calendar → exact proposed PKT time.
4. Ready-made cakes may be same-day before 15:00; custom cakes require advance preparation. Other products have independent profiles. Night-time work and Sunday courier delivery are not assumed.
5. Too-early requested time → unchanged explicit Approve delivery time → separate final confirmation. Expired or changed policy/draft approval cannot be reused.
6. New order stores a versioned calendar/duration snapshot. Fulfillment uses the same snapshot to assess stage delays and deadline risk. Historical orders retain legacy policies.
7. Canonical image/name/alias/delivery metadata refresh without resetting existing stock/prices. Images are served from a fixed local catalog allowlist with caching and lazy loading.

Verification: 37 passing tests, refreshed offline datasets/reports, complete image-catalog visual inspection, cake clarification/timing checks, and mobile overflow check. Policy assumptions and image prompt set are in docs/delivery-profiles.md and docs/assets.md.
