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


## Increment 4 — consent-bound and metered voice transcription

- Operational voice support has its own flag `RESTAURANT_WHATSAPP_AI_AUDIO_ENABLED`
  (false by default in both backend and worker). The existing tenant pilot
  allowlist, authenticated connection and billing access are still required.
- Explicit text authorization lasts 30 minutes for the exact tenant/customer/
  connection generation. Revocation and human handoff clear it. A voice
  recording is never treated as a consent command. No download or provider
  call before consent. A concurrent message can be BUSY; durable queueing and
  prioritized revocation are still required before connecting live webhooks.
- The tenant Evolution adapter uses the stored instance token, never the global
  token, and sends only a validated provider message key to a fixed configured
  server endpoint. No webhook media URL is used, redirects are denied, response
  bytes and strict base64 are bounded to an initial 1 MiB input. The installed
  Evolution version must be verified to resolve the stored key with the correct
  sender and instance before activation. Malformed/unsupported media fails closed.
- Restrict decoding to ordinary mono/stereo Ogg Opus, with FFmpeg installed in
  the backend runtime image. Force the codec and pipe-only protocols, bound
  allocations, wall time, output and local concurrency; re-encode as plain
  mono 16 kHz PCM WAV and reject decoded duration above 30 seconds. No temporary
  audio file or source metadata is uploaded. FFmpeg is an untrusted-media
  parser and requires sandbox/resource-limit review, patching and load tests.
- Use GPT-Transcribe via the official OpenAI endpoint, no retries, Portuguese
  language and duration usage required. Published design-time tariff:
  USD 0.0045/minute, with a conservative USD 0.0045 hold per recording (up to
  60 billed seconds). Separate deterministic reservation identity for audio
  and text under the same monthly budget. Settle audio before allowing Luna;
  a missing or inconsistent duration retains the hold and blocks new paid
  inference. If the remaining budget is insufficient, do not call Luna.
- The raw voice may itself contain personal information. The customer notice
  discloses external transcription and offers text as an alternative. Audio
  and transcript remain in memory in our application, not stored or logged;
  the text interpreter projects only its restricted catalog vocabulary to Luna.
  Consent and provider data handling/retention need review before production.
- Tests use a simulated provider/decoder and actual disposable PostgreSQL RLS
  transactions to check same-phone isolation, permission expiry/revocation,
  provider token/endpoint binding, duplicate events and two-stage accounting.
  Validate actual Opus decoding and provider compatibility in staging.
- No webhook registration, outbox, live customer response, order, payment,
  commercial AI change or automatic reconciliation is enabled by this change.
  Missing prerequisites from previous increments remain activation blockers.


## Increment 5 — persistent pickup cart and explicit customization

- A private RLS table stores bounded structured cart state per authenticated
  conversation, with 30-minute logical expiry. It contains internal product and
  configuration IDs, quantities, revision fingerprints and opaque codes, never
  raw messages, addresses, payment or customer details. Physical retention
  cleanup is still required.
- Natural-language simple product selections produce an unaccepted proposal.
  The customer accepts the exact revision before it becomes the cart. Explicit
  local commands support menu, configuration choices, additions, quantities,
  removal, clear, review and quotation confirmation. Commands do not call AI.
- Product-local choices support legacy ingredients, regular options, quantities,
  removable composition items, portions and combo groups through the existing
  OrderPricingService. Complex natural-language personalization is not yet
  implemented; customers use displayed revision-bound commands. No free-text
  observations are stored. Menu bounded to 20 products and configuration to 20
  choices; cart bounded to 10 lines and 20 units.
- Session row locking serializes mutation; event identity prevents applying a
  command twice. Every quotation uses current tenant-scoped catalog and stock,
  and changes invalidate confirmation. Revision codes are not authorization:
  the authenticated tenant and consumer conversation remain mandatory.
- Confirmation is only a preliminary pickup quotation, not an order, inventory
  reservation or financial commitment. No checkout, order mutation, payment or
  inventory movement is performed. Future checkout must revalidate all prices,
  configuration and stock atomically and enforce the confirmed revision.
- Future order modification policy: allow changing a created order only after
  confirming customer/tenant ownership, unpaid and not in preparation, and
  absence of pending/ambiguous payment or fulfillment. Reconcile/invalidate the
  old payment attempt before replacing a charge; use existing order/stock
  workflows and audit/idempotency. Paid or preparing orders require human
  handling. This policy is not implemented by this cart increment.
- Existing live WhatsApp handlers remain disconnected. Durable inbox/outbox,
  atomic finalization with reply delivery, recovery, privacy retention, full
  checkout and administrative controls remain rollout blockers.
- Added unit and PostgreSQL/RLS tests for proposal acceptance, same-phone
  isolation, revision invalidation, mandatory selections, stock checks and
  absence of order creation. Real WhatsApp/model and every customization variant
  still require staging validation.


## Increment 6 — internal cash pickup checkout

- Separate checkout feature flag defaults to false in backend and worker.
- Explicit text command with the confirmed revision and customer name is required.
  Audio transcripts and model outputs cannot authorize creation. Phone is
  derived from the authenticated provider envelope. Name and phone go only to
  the existing guest order flow, not to a model or AI cart storage.
- Reuse CreateOrderService, serializable transaction, order idempotency,
  stock decrement and kitchen printing. The server-only transaction guard
  rechecks the tenant, connection, session, revision, availability and actual
  pricing fingerprint and consumes the cart atomically with order creation.
- Same revision and conversation share one idempotency key even when the
  message ID changes. Duplicate requests do not create another order.
  Replies do not expose internal IDs or personal data.
- Cash on pickup only; no online payment, delivery, order editing or
  automatic cancellation added. Existing kitchen and capacity rules apply.
  Customer must seek human assistance for changing created orders.
- New tests are mock-only with disposable PostgreSQL. No live WhatsApp
  dispatch. Durable inbox/outbox, authenticated operational activation,
  privacy review and end-to-end staging validation remain prerequisites.

## Increment 7 — delivery checkout

- Separate disabled-by-default delivery flag; requires checkout and existing pilot flags. Initial scope requires both pickup cart support and distance-based delivery with active ranges. Flat fee and delivery-only restaurants are not supported yet.
- Explicit structured address text, notice of routing provider use, encrypted draft with tenant/conversation/revision AAD, five-minute logical quote validity and three routing attempts per confirmed cart revision. Not a global rate limit. Physical retention cleanup remains pending.
- Existing routing provider and pricing service calculate distance and actual fee; no fallback price, no address or name in Luna requests. Routing provider may retain addresses under its existing policies; verify geocoding accuracy, logging and privacy before rollout. Address format validation does not prove actual existence.
- Explicit second confirmation with cart and freight codes; cash on delivery only. Existing serializable order transaction recomputes pricing and checks cart, scope, distance and fee before consuming cart. Same idempotency namespace as pickup prevents a second order for the same revision. Existing authorized order flow stores the address for fulfillment.
- Added unit and PostgreSQL/RLS scenarios with mocked routing. No live delivery dispatch, online payment or webhook activation. Test execution and staging validation pending.

## Increment 8A — online Pix foundation

- Disabled-by-default Pix flag. Mercado Pago only; authenticated restaurant credentials and explicit text command, never model or audio authorization. Pickup and delivery reuse confirmed quote checks and the same cart-revision idempotency keys.
- Persist a Pix OrderPaymentAttempt and expiration in the serializable order/stock/cart transaction. Keep order pending and out of preparation. Claim dispatch once before external call; never retry uncertain creation. Provider reference, amount, currency and tenant evidence are checked before linking. Status command only reads original charge. Canonical finalizer is responsible for payment approval; no raw provider error or model approval.
- Unknown dispatch without linked provider ID requires operator reconciliation; no automated redispatch or release. Existing linked-charge expiration and webhook paths remain unchanged. The unknown-attempt stock cleanup, provider search recovery, account-rotation binding, cancellation races, canonical attempt status reconciliation and card checkout are activation blockers. No live webhook registration. Do not enable pilot before these are addressed.
- Tests cover strict commands, payload checksum, uncertain dispatch and duplicate prevention with simulated provider. Happy-path provider integration and actual sandbox payment approval still require tests and staging validation.

## Increment 8B — Pix reconciliation and tenant payment account binding

- Pix is the only online payment method planned for the WhatsApp agent. Existing cash checkout and other GastroNexa payment channels are unchanged.
- Each attempt binds to a fingerprint of the restaurant Admin Mercado Pago connection generation and public key. Strict credential resolution never uses platform fallback. Reconnection changes the generation; unresolved prior attempts remain blocked. Historical attempts without a snapshot require operator review.
- Separate bounded worker sweep recovers a single original Pix by server reference; empty or ambiguous results never authorize another charge. Approval requires canonical evidence and updates the attempt atomically. Expired undispatched attempts and verified terminal unpaid charges cancel and restore stock using CAS. Other expiration and manual confirmation paths cannot release these orders.
- Remaining blockers: live provider sandbox verification, historical/rotated account operator recovery, late payment refund workflow with the original account, natural-language and audio final confirmation, real WhatsApp outbox/webhook and operational monitoring. Keep pilot disabled. No card integration in agent.

## Friendly conversation pilot

Optional disabled-by-default RESTAURANT_WHATSAPP_AI_FRIENDLY_ENABLED uses friendly deterministic templates and bounded local phrases. Internal revisions remain server-side. A generic yes accepts a proposal only; explicit text with matching amount, method, modality and name is required to authorize checkout. Address and financial authorization remain text-only; consented audio supports cart actions. Existing canonical pricing and payment guards remain authoritative. Payment status requires a unique recent order in the same conversation. No card integration, automatic WhatsApp delivery, configurable personality or unrestricted natural-language personalization yet. Test and stage before activation.

## Transport pilot (Evolution)

- Separate default-off RESTAURANT_WHATSAPP_AI_TRANSPORT_ENABLED, in addition to global pilot allowlist and friendly mode. Admin preferences default on, but do not enable production traffic on their own.
- Authenticated direct messages are stored as minimal encrypted envelopes (including the binding token needed for reauthentication), under forced RLS. No media bytes, raw webhook, or plaintext chat is persisted. Pending payloads expire after five minutes; the worker removes ciphertext when claiming, and retains deduplication tombstones for 24 hours. Disabled/disconnected tenants and rotated bindings cannot send a reply.
- A worker polls every ten seconds; grouping collapses bounded consecutive greetings/order-introduction phrases with a following non-financial request. Exact checkout commands and audio are processed separately. No automatic re-execution after uncertain processing or provider dispatch; operator review is required for uncertain outcomes. Existing order/Pix reconciliation is independent. Provider acceptance is not proof of device delivery.
- The per-tenant minimum delay is 0–15 seconds plus up to two seconds jitter (zero is immediate); Evolution v2 delay enables composing presence. When typing is off, wait locally and revalidate before dispatch. A request already sent to the provider cannot be recalled. Actual latency also depends on worker polling, backlog and provider/model time.
- Activation requires staging validation of Evolution version, credentials, encryption, model, metering, delivery status and payments. Pilot remains disabled by default; no blanket activation for all restaurants until homologation. General fragmented product/checkout conversation understanding, provider delivery receipts and recovery/operator tooling are not yet complete.

## Increment 9A — controlled cancellation and replacement by customer

- Separate default-off `RESTAURANT_WHATSAPP_AI_ORDER_CHANGES_ENABLED` flag, requires friendly checkout and the existing authenticated active tenant conversation. Recognizes explicit cancellation/change requests; only a typed exact temporary confirmation code can cancel. Generic yes, audio and model output cannot authorize cancellation. The HMAC binds the code to tenant, consumer/connection, specific order, current update timestamp, amount and five-minute time bucket (current or previous, maximum ten minutes).
- Select one recent open order from the exact WhatsApp creation actor; multiple orders, missing ownership, paid orders, any online charge/attempt, refund activity, preparation, print jobs, delivery assignment/dispatch, or unsupported type require human review. Pending cash pickup/delivery only. Order row lock serializes with pickup payment reservation; conditional mutation verifies current state, restores stock, releases coupon, audits and enqueues normal status notification in the same transaction. Realtime and capacity queue are updated after commit. Repeated/stale commands cannot restore stock twice.
- Changes to registered orders are deliberately cancel-and-rebuild, never silently edit the original or create a replacement. Customer must confirm a fresh cart/price/payment via the existing checkout. Pix cancellation, original-account refunds, in-place order modification, fully natural voice authorization and live provider homologation are not implemented here. No global flag enabled. Existing payment rules and admin flows are unchanged.

## Increment 9B — original-account Pix refunds

The existing authorized order cancellation/refund workflow now dispatches WhatsApp Pix refunds only through the original-account adapter. The existing `RESTAURANT_WHATSAPP_AI_PIX_CANCELLATION_ENABLED` flag (default false) gates fresh refunds; reconciliation of a persisted PROCESSING attempt remains read-only even when disabled. No new public endpoint and no chat authorization of an approved refund. Existing authorization and order-state checks remain in force.

- The regular cancellation workflow atomically claims PROCESSING with its deterministic idempotency key. Reload the exact order/attempt inside tenant RLS. Require a single approved PIX/MERCADO_PAGO linked attempt, matching payment ID, order creation key, total and original account fingerprint. Never fall back to the current/global account. Only canonical full approved refund evidence can finalize the operational cancellation and restore stock. Ambiguous provider results retain PROCESSING; subsequent calls only reconcile. Historical FAILED attempts are also read-only.
- A verified late approval of an already cancelled WhatsApp order uses a separate durable refund claim and original account. Retain the numeric original payment ID, keep the order cancelled/unpaid, never restore inventory a second time, and persist the refund receipt. Only linked terminal attempts are eligible; missing/rotated accounts and unknown evidence stay blocked. The existing Admin reconciliation endpoint reads PROCESSING without another POST. A late event has no authority to create a new order. Reconciliation can still require an operator when the original connection is unavailable. No periodic scan of cancelled orders is introduced here.
- References: Mercado Pago Payments refund API and Pix contingency guide. Integration tests use fixtures, not actual transfers. Real provider homologation and recovery of historical rotated accounts remain pending.

## Increment 10A — natural cart selection and bounded fragmented messages

Optional `RESTAURANT_WHATSAPP_AI_NATURAL_CART_ENABLED` (default false) uses the existing friendly/pilot gates. A deterministic local grammar recognizes explicit quantities and unique exact public simple-product names (including a conservative first-word plural alias). It does not infer missing quantities, accept ambiguous labels, add customization silently, or grant payment authorization. The resulting proposal is repriced by the existing server cart service, not the model. Customer acceptance and checkout confirmation remain separate. Explicit continuation ("e mais", "também") can extend a pending proposal using its validated snapshot; other requests cannot silently replace that proposal in this mode.

The authenticated transport may group up to five consecutive text messages from the same conversation within a bounded 20-second arrival window and 15-second provider timestamp window. All substantive fragments must form one unambiguous local cart selection; no partial consumption or financial/address/cancellation/audio merging. The queued encrypted messages and tombstones use the existing tenant RLS. A catalog fingerprint binds the grouped selection to the exact fresh catalog; a changed snapshot fails closed. The grouped text bypasses the general command and model interpreter entirely and is used only to propose cart items. No raw additional chat history is persisted or sent to the model. Existing manual mode, payment validation, quotas and feature flags are unchanged. Multi-turn missing-quantity context after a bot reply, fuzzy names, unrestricted modifiers, audio enhancements and provider homologation remain later increments.

## Increment 10B — named customizations and structured context

- Optional default-off `RESTAURANT_WHATSAPP_AI_NAMED_CUSTOMIZATION_ENABLED`, requires the existing friendly and natural-cart pilots. Text-only local parsing for one named product, exact unique tenant-catalog label, explicit quantity, removable composition, named extras and two named portions. Existing canonical pricing/required-choice rules decide the result. Contextual quantity and modifiers use only a short-lived structured draft, scoped by the authenticated conversation, catalog fingerprint and RLS. No raw chat history or personal data stored. Draft invalidates checkout authorization and blocks confirmation/payment until completed or explicitly discarded via menu/clear; expires after five minutes. Only one named product at a time; duplicate names, unsupported options and incomplete required groups fail closed.
- Explicit name-to-name swap to a simple available product and named quantity changes target exactly one current cart line. Context-only modifications of an existing cart require exactly one line with one unit. Existing proposal/accepted cart is repriced; new proposal needs customer acceptance, and fresh checkout confirmation is required. No mutations of registered orders, no model-generated commands, no stock reservation or payment in this path. Existing audio, checkout and isolation rules unchanged. For combos, quantity-based extras, ambiguous products and more complex requests, use the existing numbered option flow or human support. Provider homologation and CI remain required.

## Increment 11 — advanced audio cart interpretation

Optional default-off `RESTAURANT_WHATSAPP_AI_ADVANCED_AUDIO_ENABLED` uses the existing audio, friendly, natural cart and named customization pilots. Existing authenticated Evolution media fetch, Ogg decode, 30-second limit, explicit 30-minute revocable consent and durable audio cost reservation are retained. After a successfully settled transcription the advanced path checks consent, connection, active event and settled audio again inside the same tenant transaction as the cart action. The transcript stays ephemeral, is not echoed or sent to a second model. No audio synthesis or raw audio history is introduced.

Voice can request menu/cart summaries or create structured cart drafts and proposals for exact products, quantities, named extras/removals, portions, substitutions and contextual edits supported by 10A/10B. Ambiguity or unsupported language asks for clarification. Voice cannot accept or confirm a proposal, choose checkout modality, supply an address, authorize payment, consult financial state, cancel registered orders, change consent, or execute legacy coded commands in this mode. Those paths require a separate authenticated original text message. The advanced path does not fall back to a model, legacy command interpreter or financial flow. The existing mode remains unchanged when this flag is disabled; no pilot or provider is activated here. Audio-only conversations still receive text replies. Multi-audio batching, more flexible speech recognition and provider homologation remain pending. Tests use simulated media/transcription, no real provider charges.

## Increment 12A — per-customer human handoff

Admin > Settings > WhatsApp > Atendimento por conversa: enter the customer's WhatsApp number, look up the mode, then explicitly assume or return the conversation. The existing pilot/transport gate remains required; normal AI settings and order-status notifications are independent. The endpoint uses authenticated ADMIN role and tenant exclusively, strict request DTO, forced RLS and a stable keyed contact hash (no phone or raw transcript stored). The admin sends/reads human messages in the restaurant's connected WhatsApp app, not a new in-app inbox.

Manual mode survives session expiry and connection rotation while the identity key is unchanged. Initial claims, queue insertion and dispatch revalidate manual mode. Mode transitions share the transport advisory lock; an active interpreter claim or PROCESSING transport for that contact prevents a switch, rather than interrupting a potentially in-flight checkout or provider dispatch. Pending payloads are discarded, cart/draft/consent cleared and previous sessions reset atomically; a newly received post-transition message is required before automation resumes. Replayed IDs are tombstoned, delayed pre-transition events are rejected. An already accepted provider message cannot be recalled. Legacy pending queue rows without contact linkage are discarded after migration; a legacy processing row blocks switching until drained. Legacy sticky handoffs become searchable after the next authenticated inbound associates the contact key. No automatic release of uncertain financial claims, no change to the payment or inventory lifecycle. Operator recovery, conversation list/history and provider homologation remain later work. No global pilot activation.

## Increment 12B — admin inbox

Opt-in `RESTAURANT_WHATSAPP_AI_INBOX_ENABLED` defaults off and requires existing transport pilot, billing access and connected tenant channel. Review the restaurant privacy notice and retention obligations before activation. Admin > Settings > WhatsApp > Central de atendimento. The last seven days of supported inbound text, audio placeholders, accepted AI replies and panel manual replies are encrypted with tenant/connection/message-bound AAD and forced RLS. Sensitive-content filtering is heuristic, not complete anonymization. Lists are capped at 50 contacts and 100 messages per contact. No imported WhatsApp history, external manual replies, audio playback or confirmed delivery receipts. Manual sends use a durable request UUID, current tenant connection, known recent contact, manual mode and rate limit. Uncertain sends are not automatically replayed. History is best-effort; a history write failure never repeats an AI send. Cleanup uses the existing worker. CI, integration tests and live homologation remain required.

## Increment 13A — tenant operational monitoring

Read-only Admin > Settings > WhatsApp > Monitoramento do atendimento. Uses existing tenant RLS and authenticated ADMIN scope, with no client-selected restaurant, raw contacts, payloads, credentials, order identifiers or platform spending. Reports persisted connection/feature preferences (not a live connectivity probe), transport queue backlog/expired leases and retained terminal-event totals for 24 hours, manual inbox outcomes for 24 hours, current UTC month USD micro-unit budget accounting, unresolved reservations across periods, and open Pix/cancellation/refund counts. The transport DONE count includes grouped events and no-reply outcomes; provider acceptance is not delivery. Existing retention may make the historical totals incomplete. Only the shared inference-pause boolean is exposed, never the global budget or other restaurants' values. Estimates are not provider invoices. The panel is manually refreshed; no polling or live external calls. Read-only: never retries messages, clears uncertain operations, unblocks the shared budget, changes limits, releases stock, or modifies payments. Existing flags remain unchanged and default-off. Operator recovery and richer durable outcome telemetry remain a separate increment, followed by provider homologation.
