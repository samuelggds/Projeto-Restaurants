import { getWhatsappAiOperationalStatus } from '../../restaurantWhatsappAi/controllers/RestaurantWhatsappAiOperationalController.js';
import { listWhatsappInbox, readWhatsappInbox, sendWhatsappInbox } from '../../restaurantWhatsappAi/controllers/RestaurantWhatsappAiInboxController.js';
import { lookupWhatsappConversation, changeWhatsappConversationMode } from '../../restaurantWhatsappAi/controllers/RestaurantWhatsappAiHandoffController.js';
import { json, Router } from 'express';

import { authMiddleware } from '../../../middlewares/authMiddleware.js';

import CreateRestaurantSettingsController from '../controllers/CreateRestaurantSettingsController.js';
import GetRestaurantSettingsController from '../controllers/GetRestaurantSettingsController.js';
import UpdateRestaurantSettingsController from '../controllers/UpdateRestaurantSettingsController.js';
import GetPublicRestaurantSettingsController from '../controllers/GetPublicRestaurantSettingsController.js';
import GetPublicRestaurantSettingsRevisionController from '../controllers/GetPublicRestaurantSettingsRevisionController.js';
import GetPublicCardPaymentConfigController from '../controllers/GetPublicCardPaymentConfigController.js';
import OnboardRestaurantAsaasController from '../controllers/OnboardRestaurantAsaasController.js';
import GetAsaasConnectionStatusController from '../controllers/GetAsaasConnectionStatusController.js';
import GetPaymentConnectionsController from '../controllers/GetPaymentConnectionsController.js';
import GetAsaasWalletBalanceController from '../controllers/GetAsaasWalletBalanceController.js';
import WithdrawAsaasWalletController from '../controllers/WithdrawAsaasWalletController.js';
import StartMercadoPagoOAuthController from '../controllers/StartMercadoPagoOAuthController.js';
import DisconnectMercadoPagoController from '../controllers/DisconnectMercadoPagoController.js';
import MercadoPagoOAuthCallbackController from '../controllers/MercadoPagoOAuthCallbackController.js';
import UpdateWhatsappProfilePhotoController from '../controllers/UpdateWhatsappProfilePhotoController.js';
import EvolutionWhatsappConnectionController from '../controllers/EvolutionWhatsappConnectionController.js';
import LalamoveOnboardingController from '../../externalDelivery/controllers/LalamoveOnboardingController.js';
import LalamoveQuotationController from '../../externalDelivery/controllers/LalamoveQuotationController.js';
import LalamoveDispatchPreparationController from '../../externalDelivery/controllers/LalamoveDispatchPreparationController.js';
import LalamoveSandboxBookingController from '../../externalDelivery/controllers/LalamoveSandboxBookingController.js';
import LalamoveSandboxTrackingController from '../../externalDelivery/controllers/LalamoveSandboxTrackingController.js';
import { adminMiddleware } from '../../../middlewares/adminMiddleware.js';
import { staffMiddleware } from '../../../middlewares/staffMiddleware.js';
import GetOperationalRestaurantSettingsController from '../controllers/GetOperationalRestaurantSettingsController.js';
import { publicRestaurantBillingMiddleware } from '../../../middlewares/publicRestaurantBillingMiddleware.js';

const router = Router();
const settingsBody = json({ limit: '1536kb' });

router.get('/public/default/revision', publicRestaurantBillingMiddleware, (req, res) =>
  GetPublicRestaurantSettingsRevisionController.handle(req, res),
);

router.get('/public/slug/:slug/revision', publicRestaurantBillingMiddleware, (req, res) =>
  GetPublicRestaurantSettingsRevisionController.handle(req, res),
);

router.get('/public/:restaurantId/revision', publicRestaurantBillingMiddleware, (req, res) =>
  GetPublicRestaurantSettingsRevisionController.handle(req, res),
);

router.get('/public/:restaurantId/card-payment-config', publicRestaurantBillingMiddleware, (req, res) =>
  GetPublicCardPaymentConfigController.handle(req, res),
);

router.get('/public/default', publicRestaurantBillingMiddleware, (req, res) =>
  GetPublicRestaurantSettingsController.handle(req, res),
);

router.get('/public/slug/:slug', publicRestaurantBillingMiddleware, (req, res) =>
  GetPublicRestaurantSettingsController.handle(req, res),
);

router.get('/public/:restaurantId', publicRestaurantBillingMiddleware, (req, res) =>
  GetPublicRestaurantSettingsController.handle(req, res),
);

router.get('/operational', authMiddleware, staffMiddleware, (req, res) =>
  GetOperationalRestaurantSettingsController.handle(req, res),
);

router.post('/', authMiddleware, adminMiddleware, settingsBody, (req, res) =>
  CreateRestaurantSettingsController.handle(req, res),
);

router.get('/', authMiddleware, adminMiddleware, (req, res) =>
  GetRestaurantSettingsController.handle(req, res),
);

router.get('/payment-connections', authMiddleware, adminMiddleware, (req, res) =>
  GetPaymentConnectionsController.handle(req, res),
);

router.get('/delivery-partners/lalamove', authMiddleware, adminMiddleware, (req, res) =>
  LalamoveOnboardingController.status(req, res),
);

router.post('/delivery-partners/lalamove/request', authMiddleware, adminMiddleware, (req, res) =>
  LalamoveOnboardingController.request(req, res),
);

router.get('/delivery-partners/lalamove/quotes/:orderId', authMiddleware, adminMiddleware, (req, res) =>
  LalamoveQuotationController.current(req, res),
);
router.post('/delivery-partners/lalamove/quotes/:orderId', authMiddleware, adminMiddleware, (req, res) =>
  LalamoveQuotationController.request(req, res),
);
router.post('/delivery-partners/lalamove/quotes/:orderId/approve', authMiddleware, adminMiddleware, (req, res) =>
  LalamoveQuotationController.approve(req, res),
);

router.get('/delivery-partners/lalamove/dispatches/:orderId', authMiddleware, adminMiddleware, (req, res) =>
  LalamoveDispatchPreparationController.current(req, res),
);
router.post('/delivery-partners/lalamove/dispatches/:orderId/cancel', authMiddleware, adminMiddleware, (req, res) =>
  LalamoveDispatchPreparationController.cancel(req, res),
);
router.post('/delivery-partners/lalamove/dispatches/:orderId/refresh-sandbox', authMiddleware, adminMiddleware, (req, res) =>
  LalamoveSandboxTrackingController.refresh(req, res),
);

router.post('/delivery-partners/lalamove/dispatches/:orderId/book-sandbox', authMiddleware, adminMiddleware, (req, res) =>
  LalamoveSandboxBookingController.book(req, res),
);

router.post('/delivery-partners/lalamove/dispatches/:orderId/prepare', authMiddleware, adminMiddleware, (req, res) =>
  LalamoveDispatchPreparationController.prepare(req, res),
);

router.post('/mercado-pago/oauth/start', authMiddleware, adminMiddleware, (req, res) =>
  StartMercadoPagoOAuthController.handle(req, res),
);

router.post('/mercado-pago/disconnect', authMiddleware, adminMiddleware, (req, res) =>
  DisconnectMercadoPagoController.handle(req, res),
);

router.get('/mercado-pago/oauth/callback', (req, res) =>
  MercadoPagoOAuthCallbackController.handle(req, res),
);



router.post('/asaas/onboard', authMiddleware, adminMiddleware, (req, res) =>
  OnboardRestaurantAsaasController.handle(req, res),
);

router.get('/asaas/status', authMiddleware, adminMiddleware, (req, res) =>
  GetAsaasConnectionStatusController.handle(req, res),
);

router.get('/asaas/wallet/balance', authMiddleware, adminMiddleware, (req, res) =>
  GetAsaasWalletBalanceController.handle(req, res),
);

router.post('/asaas/wallet/withdraw', authMiddleware, adminMiddleware, (req, res) =>
  WithdrawAsaasWalletController.handle(req, res),
);

router.put('/whatsapp/profile-photo', authMiddleware, adminMiddleware, (req, res) =>
  UpdateWhatsappProfilePhotoController.handle(req, res),
);

router.get('/whatsapp/ai/operations', authMiddleware, adminMiddleware, getWhatsappAiOperationalStatus);
router.get('/whatsapp/ai/inbox', authMiddleware, adminMiddleware, listWhatsappInbox);
router.post('/whatsapp/ai/inbox/history', authMiddleware, adminMiddleware, json({ limit: '2kb' }), readWhatsappInbox);
router.post('/whatsapp/ai/inbox/send', authMiddleware, adminMiddleware, json({ limit: '8kb' }), sendWhatsappInbox);

router.post('/whatsapp/ai/conversation/lookup', authMiddleware, adminMiddleware, json({ limit: '2kb' }), lookupWhatsappConversation);
router.post('/whatsapp/ai/conversation/mode', authMiddleware, adminMiddleware, json({ limit: '2kb' }), changeWhatsappConversationMode);

router.get('/whatsapp/connection', authMiddleware, adminMiddleware, (req, res) =>
  EvolutionWhatsappConnectionController.status(req, res),
);

router.post('/whatsapp/connection', authMiddleware, adminMiddleware, (req, res) =>
  EvolutionWhatsappConnectionController.create(req, res),
);

router.get('/whatsapp/connection/qr-code', authMiddleware, adminMiddleware, (req, res) =>
  EvolutionWhatsappConnectionController.qrCode(req, res),
);

router.post('/whatsapp/connection/refresh', authMiddleware, adminMiddleware, (req, res) =>
  EvolutionWhatsappConnectionController.refresh(req, res),
);

router.post('/whatsapp/connection/disconnect', authMiddleware, adminMiddleware, (req, res) =>
  EvolutionWhatsappConnectionController.disconnect(req, res),
);

router.put('/:id', authMiddleware, adminMiddleware, settingsBody, (req, res) =>
  UpdateRestaurantSettingsController.handle(req, res),
);

export default router;
