# Architecture and technical notes

## Decisions

The accepted design uses SQLite persistent shared state and separate agent workflows. Implementation uses Node.js because this workstation has Node 22 and no working Python installation. LangGraph provides a think → act tool loop for each agent, with no direct Intake-to-Fulfillment dependency. See decision.md for chronological changes and flow.md for operational flow.

## Agent loop

Both agents use the same LangGraph graph (`makeToolAgent` in `src/agents.js`):

```
START → think ──(tool calls?)──► act ──► think … ──(no tool calls / 6 rounds)──► END
```

`think` sends the conversation and the agent's allowed tools to the brain (LLM in live mode, rule-based planner in demo mode). `act` runs the requested tools through `runTool`, which checks the tool is allowed for this agent, validates the arguments with Zod, and returns rule violations as readable errors the agent can react to. Every tool call is written to the audit table and returned to the UI as "agent steps".

## Tool permissions

| Agent | Tool | What it can do | Guardrail |
| --- | --- | --- | --- |
| Intake | search_catalog | Find products, optional price limit per item | Read-only; catalog is authoritative |
| Intake | update_order_draft | Save/clear product, quantity, budget, deadline; returns problems | Server validation of stock, budget, deadline; does not create an order |
| Customer (UI) | create_order (Confirm button) | Places the order | Fresh preview revision, revalidation, one transaction, idempotent |
| Fulfillment (monitor) | list_at_risk_orders | Real risks without an alert yet | Computed from stored times |
| Fulfillment (monitor / status) | get_order | Status, history, deadline, risks | Read-only |
| Fulfillment (status) | list_orders | Orders by status | Read-only |
| Fulfillment (monitor) | create_alert | Writes seller message, recommended action, optional customer message | Refused unless stored data shows that risk; deduplicated per order and kind |
| Seller (UI) | update_order_status | Moves an order to the next stage | Only the next stage is accepted; agents have no such tool |
| Seller (UI) | acknowledge alert | Marks an alert as seen | Does not change order state |

Detection of a risk is deterministic (time rules) so it is reliable and testable. The agent decides the response: which action to recommend, what to tell the seller, and whether to draft a customer message. The monitor only invokes the agent when a new risk exists, so live mode does not call the model every minute without reason.

## Persistence and consistency

Products hold initial catalog metadata and mutable available stock. Sessions hold extracted fields, chat messages, revision, preview, and confirmed order ID. Orders store one product, quantity, validated total, deadline, status, and timestamps. History records fulfillment transitions; alerts and audit record monitoring/operations.

Order creation uses `BEGIN IMMEDIATE`: recheck stock and budget, decrement inventory, create order, append Confirmed history, and audit within one transaction. A unique session ID on orders makes confirmation idempotent, including recovery if the process exits after commit but before saving the conversation. Session revision prevents stale previews from being confirmed. Same-session chat/confirmation requests are serialized within the server process.

There is no order cancellation/restocking flow yet. Confirmed orders cannot be edited; start another conversation for another order. Catalog changes in source seed only a new database; existing stock is never reset automatically.

## Fulfillment risk policy

Expected stage durations: Confirmed 4h, Production 24h, Packed 4h, Shipped 24h. An active order is stuck when stage age exceeds that stage's threshold. It is at deadline risk when remaining time is less than the sum of expected durations from its current stage through shipment. This is a conservative heuristic: it budgets a full current stage even if work has started, and is not a courier forecast. Delivered orders never generate risk alerts.

Alerts are deduplicated by order ID and risk kind. Acknowledged alerts remain visible until a stage transition clears obsolete alerts. Transitions retain order/status history; there is no separate permanent archive of cleared alerts. Scan audit events record scan counts. Monitoring runs on startup, each minute, and on manual request.

## HTTP API

All mutations use JSON POST requests. Cross-origin browser mutations are rejected. Request bodies are limited to 16 KB and chat text to 2,000 characters. SQL uses bound parameters. Frontend renders dynamic text through escaped markup or text nodes. Static asset paths use a fixed allowlist, with a restrictive content security policy.

| Route | Description |
| --- | --- |
| GET /api/state | Mode, catalog, orders, alerts, recent activity, stages |
| GET /api/sessions/:id | Resume a persistent local conversation |
| POST /api/chat | sessionId (optional), text |
| POST /api/confirm | sessionId, revision |
| POST /api/fulfillment | `orderId` → plain database view; `text` → Fulfillment Agent answers with read-only tools (returns reply, order, trace) |
| POST /api/status | orderId, status |
| POST /api/scan | Fulfillment Agent reviews new risks and writes alerts (returns reply, trace, alerts) |
| POST /api/acknowledge | alertId |
| POST /api/demo | Load three synthetic demo orders once |

Local HTTP access assumes a trusted workstation user. Endpoints have no authentication or role separation; session IDs are not a substitute for access control. External deployment needs a real identity and authorization layer.

## Evaluation methodology

Use a fixed reference time and isolated in-memory catalog for repeatability. Intake runs the full agent on each case and evaluates the saved draft: four fields (deadline compared by PKT day), missing-field ambiguity, and order validity, on template splits and a separately written messy set. Fulfillment measures stuck/deadline detection, the monitor agent's alert decisions on the 24 seeded timelines, and status-question accuracy. Live baseline uses the same model and static facts without tools, database or memory; it does not mutate orders.

There is no model fine-tuning. Synthetic scenario measurements demonstrate correctness on those cases only. API credentials were not supplied, so live model and baseline outcomes must remain unmeasured until explicitly run. Failed provider calls appear as failures in reports rather than invented successful measurements.

## Extension points

Add external-channel adapters before Intake, preserving an idempotent channel message/conversation identity. Add authenticated seller/customer roles at HTTP boundaries before public deployment. Move monitoring to a durable worker if continuous operation is required. Add richer date parsing, multi-item orders, cancellation, shipping integration, and richer independently authored held-out language examples after documenting the decision and new flow.

## Current portal and access update on 2026-11-27

This section supersedes earlier local-demo notes describing an unauthenticated combined interface. Access is now enforced in src/access.js and src/server.js. The public static pages do not contain order data; protected API reads return data only after authorization.

Customer and seller use separate cookies and pages. The server stores SHA-256 hashes of random session tokens and scrypt password hashes with random salts. Seller sessions last eight hours, guest sessions 30 days. HttpOnly and SameSite=Strict are set; Secure is set for direct TLS connections. The app defaults to loopback. Reverse-proxy production deployment requires trusted HTTPS handling and additional deployment work; there is no multi-tenant business isolation or password recovery yet.

The first password is set locally through /api/auth/setup and cannot be replaced through that endpoint. Login is throttled after five failed attempts per IP per minute. /api/auth/login issues seller access; /api/auth/logout revokes it. /api/auth/me reports configured/logged-in booleans only.

/api/state and all fulfillment/admin mutation routes require seller access. /api/customer/state returns catalog and the requesting guest's own orders only, without audit or alerts. /api/customer/conversation allocates/resumes a server-owned session; /api/chat, /api/confirm and session reads check ownership. /api/customer/status also checks the requested order's owner. Guest identities are tied to browser cookies and have no cross-device recovery.

Language selection is in src/language.js. Intake stores the latest language in its persistent conversation; neutral replies keep it. Each live turn receives an explicit language instruction. Offline templates localize conversational messages while preserving exact product names, IDs, prices, dates, and status labels. Seller questions select language per question. Monitoring writes internal English notes and customer drafts in the stored customer language.

## Delivery timing update on 2026-11-27

src/delivery.js contains product-specific demo elapsed-hour policies, a deterministic estimate, a fingerprint, quote expiry, and English/Roman Urdu explanations. It does not ask the LLM to invent an ETA. update_order_draft computes the proposal in its controlled service; when a request is too early, ready=false and deliveryOffer is returned. intakeMessage enforces the factual timing explanation even if a live model tries to promise same-day delivery.

POST /api/approve-delivery requires the customer owner cookie, sessionId, current revision, and exact offerId. It checks all order fields, stock/price, proposal fingerprint and 15-minute expiry, stores explicit timing approval, increments the revision, and returns a review preview. It does not create an order. A separate POST /api/confirm revalidates and commits the order. The create_order service also rejects infeasible unapproved timing, preventing route-level bypass.

The orders schema adds requested_deadline, estimated_delivery, timing_approved_at and fulfillment_plan as nullable TEXT columns through an additive migration. New orders retain the original request and the duration snapshot; risk checks use that snapshot. Existing orders/scenarios without it retain legacy stageHours behavior. Delayed sample orders use an explicit internal scenarioOnly option to remain reproducible; customer request bodies cannot set that option.

Quotes are estimates rounded up to an hour. They model sequential stages and production batches of ten, not working calendars, capacity queues, address/distance or actual carrier commitments. There is no reservation until final confirmation. Accepted revised quotes retain their timing for the original 15-minute quote validity period and are refreshed if expired.

## Product-specific service calendars and photos on 2026-11-27

This supersedes the initial flat elapsed-hour estimates. src/delivery.js now defines separate ready-stock, assembled, personalized, fresh-local and courier policies. Preparation and local delivery operate daily 09:00–18:00 PKT. Ready-made cakes have a 15:00 cutoff, fresh bouquets 14:00, cookies 11:00. Courier dispatch operates Monday–Saturday until 15:00; transit counts courier business days, skips Sunday, and estimates arrival at 16:00. These are configurable fictional-business policies, not a live carrier integration. See docs/delivery-profiles.md for every product.

New fulfillment_plan snapshots contain hours and a versioned policy/calendar. Store.order reads both this structure and the older raw hour map. ETA, expected stage completion and deadline-risk checks share the new policy. Closed preparation hours are not falsely counted as active work. Existing confirmed orders retain their original snapshots. Quotes fingerprint the full policy, so old quotes cannot silently survive a policy change.

birthday-cake retains its existing ID/stock/price but is explicitly Ready-made Birthday Cake. custom-birthday-cake is a separate new catalog item. Generic cake/birthday cake is ambiguous, with specific aliases resolving the chosen variant; shorter generic alias hits contained in a specific product phrase do not cause false ambiguity. Explicitly different product phrases stay ambiguous. A cake-context response like custom or ready-made selects the variant without guessing between unrelated categories. Catalog search keeps the strongest matching candidates so an available cake query does not suggest an unrelated hamper.

The canonical source adds image URLs and public delivery metadata. Existing stored catalog stock/price remain authoritative; names/aliases/images/policies refresh from the canonical definitions. Images are stored in public/assets/products, served only from the catalog's fixed allowlist with cache headers. Storefront and seller catalog render lazy-loaded images with alt text and reserved aspect ratios. Product assets and exact generation prompts are recorded in docs/assets.md; no storefront provenance badge is shown, per user preference.
