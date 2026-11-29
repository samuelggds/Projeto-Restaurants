# AI Security — GastroNexa

The standalone workflow `.github/workflows/ai-security.yml` runs on every PR to main, main pushes and manual dispatch. The job **AI Security Validation** is intended as a required status check; a repository administrator must configure that requirement separately.

Local validation from `backend/` (Node 22 and Docker):

```sh
npm ci
node scripts/runTsxWithOsUserInfoFallback.cjs --test src/modules/restaurantWhatsappAi/domain/restaurantWhatsappAi*.test.ts
node scripts/runTenantE2E.mjs --ai-security-only
```

The E2E runner provisions its own PostgreSQL database and a non-bypass RLS role. Do not pass a database URL or real API keys. The new adversarial suite covers text and transcribed prompt injection, canary leakage in prompt/reply/logs, poisoned catalog names, malformed or privileged model responses, price and payment field injection, unknown references and absence of order/stock mutations. Existing AI suites exercise tenant and consumer isolation, replay, consent, budget settlement and fail-closed claims. Tests use mock model completions and audio; there are no paid OpenAI calls.

This is regression testing, not a proof of absence of vulnerabilities. The interpreter still returns drafts only; live WhatsApp delivery, real-model evaluation, checkout/payment authorization and broader production logging/infrastructure audits remain separate work.
