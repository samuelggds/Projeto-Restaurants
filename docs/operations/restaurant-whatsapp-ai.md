# Restaurant WhatsApp AI — secure foundation (draft)
 
## Status
 
This PR is a read-only, disabled-by-default foundation. It does **not** wire the existing Evolution webhook, call OpenAI, create an order, charge a wallet, create a payment, change deployment configuration or send a message. Existing production behavior is unchanged. Do not merge/deploy on the strength of this document or mocks.
 
The commercial assistant remains separate. The pilot policy allows only explicitly selected tenant IDs on the server and defaults to off. It uses the proposed economical model `gpt-6-luna`, but there is no live model integration in this PR. Its catalog and quote contract supports simple pickup products only; delivery, modifiers, combos and payments are deliberately not enabled.
 
## Data boundaries
 
- Tenant comes only from the authenticated provider instance binding; never accept a tenant, recipient, customer, price, paid status or payment credentials from model output.
- Authenticate the instance and its secret, require connected state, tenant opt-in, billing access, active restaurant, WhatsApp enabled and opening hours. Use transaction-local RLS context and explicit tenant filters for catalog/price access. The existing connection lookup must occur before tenant context.
- Model-visible catalog DTO is restricted to ephemeral reference, validated public product name and price in cents. No customer records, phone, address, payment data, restaurant ID, internal product ID, exact stock, private settings, or raw DB errors. No model-generated free-text replies. Text filters are defense in depth, not a proof of absence of PII. Before enabling external inference, use a separate deterministic intake for name/address, phone and payment; assess redaction limitations and retention, including raw audio.
- Reject extra fields, unknown references, duplicates, invalid quantities and oversized output. Quote using the existing backend pricing service, never the model; recheck connection and current catalog before quoting. This quote is not a reservation or a final order price. Actual checkout must validate everything again atomically.
 
## Cost policy
 
- Prices at design time: standard uncached Luna USD 0.10 input and USD 0.50 output per million tokens. The helper estimates micro-USD rounded upward. Price changes require review against https://developers.openai.com/api/docs/pricing.
- Proposed maximum 6,000 input and 400 completion tokens per inference; estimated 800 micro-USD at those caps. These are planning limits, **not** an enforced provider or monthly budget. No paid request is implemented.
- Greeting, menu presentation, validation, prices, confirmations, notifications and payment state should be deterministic where possible. Do not pay for a model to render known system state.
- Before any inference is wired, implement durable per-tenant and platform-wide monetary reservation, settlement against provider usage, idempotent message identity, cap on messages/audio/calls, bounded context, atomic reservation under concurrency, and fail closed on missing usage, unknown pricing, expired budget or provider uncertainty. Retain conservative holds for uncertain requests. Do not debit an arbitrary ADMIN wallet. Audit with non-sensitive identifiers and amounts only.
- Initial commercial proposal: included pilot allocation (e.g. R$5–10 in model costs), then opt-in top-up; verify FX, actual usage, support, infrastructure and transport costs before setting entitlements. No unlimited plan.
 
## Required follow-up before activation
 
1. Durable inbound inbox/outbox and per-conversation serialization keyed by tenant + bound recipient + provider message ID; reject groups, self events, stale deliveries, spoofed identities; revalidate connection and consent before sending. Prevent unsafe retries and cross-tenant context. Encrypt short-lived state and delete on TTL. No raw audio/message in logs.
2. Add deterministic state machine, explicit confirmation of exact cart/price/address, versioned quote, existing checkout and stock transaction, existing idempotency/authorization and payment provider webhook verification. Never claim payment based on the model or customer text.
3. Add dedicated audio pipeline, trusted media fetch and size/duration checks; separate customer PII collection from inference. Never request card data in chat; use validated provider checkout links, sent only to the initiating conversation.
4. Implement per-tenant ADMIN configuration with authorization, audit and feature entitlement; human handoff and cancellation. Do not alter commercial agent or existing greetings until pilot is verified.
5. Test adversarial prompt/catalog, malformed provider messages, wrong instance secret, same customer across tenants, tenant disabled during conversation, repeated/concurrent messages and confirmations, stale quote/stock, mismatched payments, lost responses, data redaction, queue/realtime isolation, rate limits and concurrent budget reservation. Exercise real PostgreSQL disposable DB with runtime role, and HTTP/webhook E2E when routing exists; no real charges.
6. Require typecheck, lint, unit/integration tests, tenant E2E and RLS suite, migration checks if needed, staging with synthetic tenants and actual provider tests. Explicit approval before merge or production activation.
 
## Included tests
 
Policy unit tests and a disposable PostgreSQL tenant E2E scenario cover feature allowlisting, budget estimate bounds, malicious/PII inputs, strict output contract, wrong tenant webhook secret, independent catalogs and quotes, price changes and disabling the tenant. No real network/provider calls are made. These tests do not prove security of future ordering or payment paths. CI must verify them.
