# Gift Studio delivery policies

These are configurable policies for this example business, not researched universal delivery guarantees. All exact proposals are computed from the current PKT time and quantity. The catalog summaries describe typical small orders; bulk quantities can take longer.

Preparation and local delivery operate daily from 09:00 to 18:00 Pakistan time. Courier dispatch operates Monday–Saturday, with a 15:00 cutoff. Courier transit excludes Sunday; estimated courier arrival is 16:00 on the applicable business day. Preparation completed after the dispatch cutoff waits for the next courier day. Public holidays, addresses/distance, live carrier capacity, and production queues are not modeled.

| Product | Preparation at standard quantity | Delivery method | Customer-facing policy |
| --- | --- | --- | --- |
| Ready-made Birthday Cake | 1 working hour | 2 local service hours | Same-day before 15:00; next service day after cutoff |
| Custom Birthday Cake | 17.5 working hours | 2 local service hours | Allow 2–3 preparation days; exact date shown before approval |
| Birthday Hamper | 4 working hours | 1 courier business day after dispatch | Assembly plus 1–2 courier business days |
| Chocolate Box | 1 working hour | 1 courier business day | Ready stock plus courier transit |
| Flower Bouquet | 1.5 working hours | 2 local service hours | Same-day before 14:00; next service day after cutoff |
| Custom Mug | 9 working hours | 2 courier business days | Typically 2–4 working days including personalization |
| Gift Basket | 5 working hours | 1 courier business day | Assembly plus courier transit |
| Teddy Bear | 1 working hour | 1 courier business day | Ready stock plus courier transit |
| Cookie Box | 5 working hours | 2 local service hours | Fresh bake; same-day before 11:00, otherwise next service day |
| Scented Candle | 1 working hour | 1 courier business day | Ready stock plus courier transit |
| Premium Hamper | 10 working hours | 2 courier business days | Typically 2–4 working days including premium assembly |
| Eid Hamper | 10 working hours | 2 courier business days | Seasonal assembly; currently out of stock |
| Greeting Card | 0.75 working hour | 1 courier business day | Ready stock plus courier transit |

The production and packing parts scale per batch of up to ten items. Unknown products use a conservative standard fallback; unsupported/out-of-stock catalog items still cannot be ordered.

Examples under these policies:

- Ready-made cake ordered Friday 27 Nov 2026 at 10:00 PKT: earliest estimate 13:00 the same day.
- Ready-made cake ordered after 15:00: next-day local service, rather than overnight delivery.
- Custom cake ordered Friday at 10:00 PKT: Sunday 29 Nov at approximately 12:00 PKT, because local preparation/delivery operate daily.
- Birthday Hamper ordered Friday at 15:00 PKT: preparation finishes Saturday, then the courier arrives Monday; Sunday is excluded from courier transit.

If the requested deadline is earlier than the computed estimate, timing approval is required before final confirmation. Approving the time alone creates no order. A 15-minute expiry and draft/price/policy fingerprint reject stale consent.

New orders persist the policy/calendar snapshot in fulfillment_plan. Stuck-stage and deadline-risk checks use the same calendar and do not count closed preparation hours as working time. Legacy orders retain their prior saved policy. Changing the policy configuration affects new quotes rather than rewriting old customer commitments.
