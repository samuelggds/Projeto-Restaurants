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

## Increment 2 — durable sessions and budget holds

This increment adds five additive SQL tables. Four tenant-scoped tables are
covered by ENABLE/FORCE RLS and the runtime role inventory; the global budget
table holds aggregate amounts only, with no customer or restaurant identifiers.

- The authenticated instance binding resolves the restaurant, then the strict
  direct-message envelope and timestamp are checked. Only normal Brazilian
  phone JIDs are supported in this pilot, not groups, broadcasts or LID aliases.
  A separate random key `RESTAURANT_WHATSAPP_AI_IDENTITY_KEY` (64 hex characters)
  derives HMAC conversation and event keys from tenant and connection generation.
  No phone, message body, name, address, audio, or webhook secret is persisted.
  Rotating the identity key or connection secret starts a new namespace; do not
  rotate during an active pilot without reconciliation.
- Conversation row locking serializes claims. Duplicate provider message IDs
  do not claim again, even if the recipient is changed. Busy/stale events are
  not dispatched. Session phase expires after 30 minutes idle, except human
  handoff stays sticky. Claims are not automatically replayed after crashes.
  There is no automatic cleanup or worker recovery yet. Retention/purge,
  persistent message delivery, structured cart, authenticated human takeover
  and recovery, and address collection remain required.
- `RESTAURANT_WHATSAPP_AI_TENANT_MONTHLY_MICROS` and
  `RESTAURANT_WHATSAPP_AI_PLATFORM_MONTHLY_MICROS` are positive integer
  micro-USD limits; absent/invalid means no reserve. UTC calendar-month buckets,
  one conservative text hold per message (800 micro-USD under the existing
  proposed Luna policy), no retries or automatic cap increase mid-month.
  This is separate from ADMIN credits, not a subscription entitlement.
- Budget transactions serialize globally across replicas; both caps are
  checked and updated atomically. Valid actual usage settles once and releases
  unused hold. Uncertain/invalid usage retains the hold and pauses further
  reservations globally across months. A crash may leave a HELD record.
  Implement audited reconciliation before any live provider calls. No external
  model request is made by this change. Audio transcription has no budget path
  and cannot use the text hold. Provider pricing and enforceable token limits
  must be reverified before inference. Caps are not a provider invoice.
- E2E tests exercise the disposable PostgreSQL runtime role: same customer and
  same provider ID at different restaurants, concurrent claims, cross-tenant
  reads/writes, concurrent holds, settlement and uncertainty.
- The production Compose runtime allowlist forwards the five operational AI
  options to backend and worker. The enable flag defaults to false, and the
  pilot IDs, identity key and both budget limits default to empty. No secret
  value is committed. Existing webhook, worker behavior, customer ordering and
  commercial AI remain unchanged. Do not enable a live pilot until remaining
  security, budget and recovery gates have passed.


## Increment 3 — bounded text interpretation and interrupted claims

- The internal interpreter connects the authenticated session claim, public
  catalog, strict selection parser, existing quote service and credit
  reservation to an OpenAI Chat Completions adapter for GPT-6 Luna. There is
  no registered webhook, worker or external message delivery. The adapter
  is never executed by the current production path.
- Greeting, catalog presentation, missing/unsupported order details and
  private-data rejection use deterministic messages. Unknown words and
  unsupported modifiers require clarification; this intentionally sacrifices
  linguistic coverage in the first pilot. Only bounded canonical grammar,
  small quantities and terms from authorized public candidate product names
  are projected into the model input; no raw chat, history, prices, phone,
  address, tenant IDs, provider token or internal IDs are sent. Product labels
  are public catalog data, still untrusted; the model has no tools.
- Standard service tier, fixed model, store=false, no retries, no custom
  provider URL, 15-second timeout, 400 completion tokens and conservative
  input-size bound. Reserve before calling; settle usage even if the model's
  JSON is invalid. Missing/invalid usage, unexpected model/tier or failure
  retain the hold and pause inference. No real paid call is part of the tests.
  Store=false does not itself guarantee provider zero data retention.
- Model output is limited to a preliminary pickup quote or a bounded
  clarification enum. The backend validates references/quantities and
  rechecks price and availability. The deterministic reply explicitly says
  no order or payment was created. It is a draft, not a delivery record.
- A new authenticated message can recover an expired active claim. Old
  capability is invalidated, held credit becomes uncertain, session goes to
  sticky human handoff, and no request is retried. An expired claim with no
  reservation is also moved to handoff. The old provider result cannot
  automatically release an uncertain reservation. Recovery does not scan
  other tenants or run a background job.
- Required before real activation: audited reconciliation of uncertain holds
  (including zero or greater-than-hold costs and safe global unpause), an
  authenticated operator recovery workflow, durable inbox/outbox and sender
  revalidation, retention/purge, provider billing verification, consent and
  live staging evaluation. No automatic release of uncertain funds. Audio,
  multi-turn cart, delivery, orders, payment and admin UI remain pending.
- Added unit coverage and disposable PostgreSQL E2E with a fake completion:
  same phone and provider ID across tenants, deterministic no-model paths,
  refusal of injected action fields, budget settlement, privacy checks,
  interruption and global pause. No change to the commercial assistant.
