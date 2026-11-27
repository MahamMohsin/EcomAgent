# EcomAgent product direction and demonstration

## Positioning

EcomAgent is an AI order operations backend for small businesses. It turns customer conversations into validated orders, keeps fulfillment state visible, and alerts the seller when work needs attention. Gift Studio is the example business/storefront, not the core product. The business keeps control of confirmation and fulfillment actions.

Suggested presentation statement:

“EcomAgent connects customer conversations with business operations. Specialized Intake and Fulfillment agents use controlled tools and shared persistent order state to prepare orders, answer status questions, and identify fulfillment risks. Our example storefront demonstrates one customer channel; the backend is designed to be extended with adapters for other channels.”

Describe it as an order operations layer or workflow backend. A full business operating system would imply many functions this project does not provide, such as accounting, payroll, purchasing, shipping networks, and business-wide permissions.

## Current demonstrable flow

```mermaid
flowchart LR
  C[Customer storefront] --> I[Intake agent and tools]
  I --> R[Customer reviews and confirms]
  R --> D[(Shared order database)]
  D --> F[Fulfillment agent and risk tools]
  F --> S[Authenticated seller workspace]
  S -->|Validated stage updates| D
  D --> T[Customer own-order tracking]
```

Two people can demonstrate the system simultaneously: one customer window/profile and one seller window. They have separate views and permissions, even on the same machine. For separate customers use different browser profiles because guest identities use cookies.

## Five-minute demonstration

1. Introduce the problem: informal order messages, missed details, and poor visibility into delayed work.
2. Customer opens /shop and asks for a product. Show clarification and real catalog suggestions. Switch between English and Roman Urdu to show language matching.
3. Review the product, quantity, total and requested date, then confirm. Explain that generated text cannot bypass server-side validation or create the order without confirmation.
4. Seller signs into /seller, refreshes the orders and sees the customer's order. Move it to Production. Customer refreshes tracking to see the same persisted change.
5. Load the explicit sample orders to demonstrate a delayed order, risk tool trace, recommended action, and draft customer message. State that drafts are not sent automatically.
6. Explain the shared-state coordination, tool permissions, and LangGraph loop. Distinguish live LLM results from rule-based offline fallback.
7. Show evaluation cases and limitations. End with the next integration milestone rather than claiming nonexistent connections.

## Development sequence

### Completed foundation

Separate customer storefront and seller workspace, local seller login, customer order ownership, persistent order lifecycle, controlled agents/tools, language selection, visible rate-limit fallback, and synthetic evaluation/testing.

### Next milestone for business integration

Build one authenticated channel adapter against a stable service API. Define a channel/customer identity, idempotent inbound-message IDs, business configuration, and event records. Demonstrate a mock external channel before attempting a real provider integration. Partner API credentials must be scoped and distinct from browser cookies. Add webhook signing, event delivery retries, and an outbox before claiming reliable external notifications.

### Next milestone for a fuller pilot

Customer contact/delivery fields with validation and appropriate consent, customer accounts/recovery, seller-managed catalog/stock, cancellation/restocking rules, and configurable stage-duration policies. Add staff roles, tenant isolation, metrics, deployment/backup checks, and independent language cases before offering the system to multiple businesses.

WhatsApp, Shopify, Instagram, payments, courier integrations, multi-business SaaS, automated outbound messages, and full business operating-system features are not implemented in this version. The current HTTP API is a foundation, not a claim that these integrations are already available.
