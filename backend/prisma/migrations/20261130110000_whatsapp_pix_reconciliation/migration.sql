ALTER TABLE "RestaurantSettings" ADD COLUMN "mercadoPagoConnectionId" VARCHAR(36);
UPDATE "RestaurantSettings" SET "mercadoPagoConnectionId" = gen_random_uuid()::text WHERE "mercadoPagoAccessToken" IS NOT NULL AND "mercadoPagoRefreshToken" IS NOT NULL AND "mercadoPagoPublicKey" IS NOT NULL;
-- Distinguish WhatsApp Pix from legacy expiration paths.
ALTER TABLE "Order" ADD COLUMN "whatsappPixCheckout" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "OrderPaymentAttempt" ADD COLUMN "whatsappPixAccountFingerprint" VARCHAR(64);
CREATE INDEX "Order_whatsappPixCheckout_paid_id_idx" ON "Order"("whatsappPixCheckout", "paid", "id");
-- Preserve any pilot rows even under FORCE RLS. Historical attempts lack an
-- account snapshot and must not be automatically matched to a new account.
DO $$
DECLARE tenant_id INTEGER;
BEGIN
  FOR tenant_id IN SELECT DISTINCT "restaurantId" FROM "Order"
    WHERE "paymentMethod" = 'PIX' AND "creationActor" IS NOT NULL
  LOOP
    PERFORM set_config('app.restaurant_id', tenant_id::text, true);
    UPDATE "Order" o SET "whatsappPixCheckout" = true
    WHERE o."restaurantId" = tenant_id AND o."paymentMethod" = 'PIX'
      AND EXISTS (SELECT 1 FROM "OrderPaymentAttempt" a
        WHERE a."restaurantId" = tenant_id AND a."orderId" = o."id"
          AND a."method" = 'PIX' AND a."provider" = 'MERCADO_PAGO'
          AND a."providerStatus" IN ('whatsapp_pix_reserved','whatsapp_pix_dispatched','whatsapp_pix_linked'));
  END LOOP;
  PERFORM set_config('app.restaurant_id', '', true);
END $$;
