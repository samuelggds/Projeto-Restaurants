import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { distributedRateLimitOptions } from './middlewares/security/PostgresRateLimitStore.js';
import { runtimeRealtimeReady } from './runtime/runtimeReadiness.js';

import routes from './routes/index.js';
import billingRoutes from './modules/billing/routes/BillingRoutes.js';
import { requestIdMiddleware } from './middlewares/security/requestIdMiddleware.js';
import { privateApiCacheMiddleware } from './middlewares/security/privateApiCacheMiddleware.js';
import { requestTimingMiddleware } from './middlewares/security/requestTimingMiddleware.js';
import { notFoundMiddleware } from './middlewares/security/notFoundMiddleware.js';
import { errorHandlerMiddleware } from './middlewares/security/errorHandlerMiddleware.js';
import { applyCorsAndGlobalRateLimit } from './middlewares/security/httpAccessProtection.js';
import { createCachedDatabaseReadiness } from './health/readiness.js';
import {
  platformMaintenanceMiddleware,
  platformStatusHandler,
} from './middlewares/platformMaintenanceMiddleware.js';
import platformPlanCatalogService from './modules/billing/services/PlatformPlanCatalogService.js';
import { PLAN_CONFIG } from './modules/billing/config/planConfig.js';
import customDomainController from './modules/customDomains/controllers/CustomDomainController.js';

const app = express();
const databaseReadiness = createCachedDatabaseReadiness();
// Health checks must remain independent of the database-backed public limiter.
const readinessRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
});

const authRateLimit = rateLimit({
  ...distributedRateLimitOptions('auth-global'),
  windowMs: Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
  max: Number(process.env.AUTH_RATE_LIMIT_MAX_REQUESTS || 50),
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Muitas tentativas de autenticacao. Aguarde alguns minutos.',
  },
});

app.set('trust proxy', 1);
app.use(requestIdMiddleware);
app.use(requestTimingMiddleware);
app.use(privateApiCacheMiddleware);
app.use(
  helmet({
    // This host only serves API/media responses, never the web application's scripts.
    contentSecurityPolicy: {
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"] },
    },
  }),
);

app.get('/health', (_req, res) => {
  return res.status(200).json({
    status: 'ok',
    service: 'gastronexa-backend',
    timestamp: new Date().toISOString(),
  });
});

app.get('/ready', readinessRateLimit, async (_req, res) => {
  const database = await databaseReadiness();
  const realtimeReady = runtimeRealtimeReady();
  res.setHeader('Cache-Control', 'no-store');
  return res.status(database.ready && realtimeReady ? 200 : 503).json({
    status: database.ready && realtimeReady ? 'ready' : 'unavailable',
    database: database.ready ? 'ok' : 'unavailable',
    realtime: realtimeReady ? 'ok' : 'unavailable',
    timestamp: new Date().toISOString(),
  });
});

// Endpoint sem dados sensíveis usado somente pelo gateway na rede privada.
// Fica antes do rate limit público porque o Caddy faz este pre-check para cada
// requisição de hostname customizado e para decisões de On-Demand TLS.
app.get('/infrastructure/custom-domains/caddy-allow', (req, res) =>
  customDomainController.caddyAllow(req, res),
);

applyCorsAndGlobalRateLimit(app);

app.get('/platform/status', platformStatusHandler);
app.get('/platform/plans', async (_req, res) => {
  try {
    const plans = await platformPlanCatalogService.list({ activeOnly: true });
    return res.status(200).json({
      plans: plans.map((plan) => ({
        code: plan.plan,
        name: plan.name,
        description: plan.description,
        monthlyFee: plan.monthlyFee,
        trialDays: PLAN_CONFIG[plan.plan].trialDays,
        features: plan.features,
        featured: plan.featured,
      })),
    });
  } catch {
    return res.status(503).json({ error: 'Planos temporariamente indisponíveis.' });
  }
});

app.use((_req, res, next) => {
  if (!runtimeRealtimeReady()) {
    return res
      .status(503)
      .json({ error: 'Serviço temporariamente indisponível. Tente novamente.' });
  }
  return next();
});

app.use(platformMaintenanceMiddleware);

app.use(['/restaurant-trials/menu-preview', '/restaurant-trials/menu/upload-photo'], express.json({ limit: '2504kb' }));
const defaultJsonBody = express.json({ limit: process.env.MAX_JSON_BODY_SIZE || '1mb' });
app.use((req, res, next) => {
  // Authenticated settings writes parse both restaurant photos together after the admin check.
  if ((req.method === 'POST' && /^\/settings\/?$/iu.test(req.path)) ||
      (req.method === 'PUT' && /^\/settings\/\d+\/?$/iu.test(req.path))) return next();
  return defaultJsonBody(req, res, next);
});
app.use(express.urlencoded({ extended: true }));

app.use('/auth', authRateLimit);
app.use('/billing', billingRoutes);

app.use(routes);
app.use(notFoundMiddleware);
app.use(errorHandlerMiddleware);

export default app;
