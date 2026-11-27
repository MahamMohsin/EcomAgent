# Gift Studio delivery policies

These are configurable policies for this example business, not researched universal delivery guarantees. All exact estimates are computed from the current PKT time and quantity. Bulk quantities take longer (production and packing scale per batch of up to ten items).

The shop prepares and delivers daily from 09:00 to 21:00 Pakistan time, using its own in-city riders. Each product has a same-day cutoff: orders after the cutoff start the next morning at 09:00. Work never runs in closed hours, so no delivery is planned for the middle of the night.

| Product | Preparation (1 item) | Rider delivery | Same-day cutoff | Typical total |
| --- | --- | --- | --- | --- |
| Ready-made Birthday Cake | 0.75 h | 1.5 h | 18:00 | about 2–3 hours |
| Custom Birthday Cake | 6 h | 1.5 h | 13:00 | about 7–8 hours |
| Birthday Hamper | 1.5 h | 2 h | 17:00 | about 3–4 hours |
| Chocolate Box | 0.75 h | 2 h | 18:00 | about 2–3 hours |
| Flower Bouquet | 1 h | 1.5 h | 18:00 | about 2–3 hours |
| Custom Mug | 3.5 h | 2 h | 15:00 | about 5–6 hours |
| Gift Basket | 1.5 h | 2 h | 17:00 | about 3–4 hours |
| Teddy Bear | 0.75 h | 2 h | 18:00 | about 2–3 hours |
| Cookie Box | 2 h | 1.5 h | 17:00 | about 3–4 hours |
| Scented Candle | 0.75 h | 2 h | 18:00 | about 2–3 hours |
| Premium Hamper | 3 h | 2 h | 16:00 | about 5–6 hours |
| Eid Hamper | 3 h | 2 h | 16:00 | about 5–6 hours (currently out of stock) |
| Greeting Card | 0.75 h | 2 h | 18:00 | about 2–3 hours |

Products the seller adds through the Seller Assistant get their own preparation and delivery hours (saved with the product). Courier delivery (Monday–Saturday, 17:00 dispatch cutoff, Sunday excluded) is still supported in code for such products.

Examples (Friday 27 Nov 2026):

- Ready-made cake ordered at 10:00 PKT: estimate 13:00 the same day.
- Ready-made cake ordered at 21:00 PKT: next morning, about 12:00.
- Custom cake ordered at 10:00 PKT: estimate 18:00 the same day.
- Custom cake ordered at 15:00 PKT (after the 13:00 cutoff): next day about 17:00.

If the requested deadline is earlier than the estimate, the customer must approve the new time before confirming. Approving the time alone creates no order. A 15-minute expiry and a draft/price/policy fingerprint reject stale approvals.

New orders save the policy in fulfillment_plan, so changing these numbers later does not rewrite old orders.
