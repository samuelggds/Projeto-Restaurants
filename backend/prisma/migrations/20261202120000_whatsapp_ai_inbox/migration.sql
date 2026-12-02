-- Opt-in operational inbox; encrypted content only.
CREATE TABLE "RestaurantWhatsappAiInboxMessage" (
  "restaurantId" INTEGER NOT NULL REFERENCES "Restaurant"("id") ON DELETE CASCADE,
  "messageKey" VARCHAR(64) NOT NULL CHECK ("messageKey" ~ '^[a-f0-9]{64}$'),
  "contactKey" VARCHAR(64) NOT NULL CHECK ("contactKey" ~ '^[a-f0-9]{64}$'),
  "connectionKey" VARCHAR(64) NOT NULL CHECK ("connectionKey" ~ '^[a-f0-9]{64}$'),
  "direction" TEXT NOT NULL CHECK ("direction" IN ('CUSTOMER','AI','MANUAL')),
  "status" TEXT NOT NULL CHECK ("status" IN ('RECEIVED','ACCEPTED','PROCESSING','UNCERTAIN','NOT_SENT')),
  "contactCiphertext" TEXT NOT NULL CHECK ("contactCiphertext" LIKE 'enc:v1:%'),
  "previewCiphertext" TEXT NOT NULL CHECK ("previewCiphertext" LIKE 'enc:v1:%'),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("restaurantId","messageKey"),
  CHECK (("direction"='CUSTOMER' AND "status"='RECEIVED') OR
    ("direction"='AI' AND "status"='ACCEPTED') OR
    ("direction"='MANUAL' AND "status" IN ('PROCESSING','ACCEPTED','UNCERTAIN','NOT_SENT')))
);
CREATE INDEX "RestaurantWhatsappAiInboxMessage_contact_idx" ON "RestaurantWhatsappAiInboxMessage"
  ("restaurantId","connectionKey","contactKey","createdAt" DESC);
CREATE INDEX "RestaurantWhatsappAiInboxMessage_retention_idx" ON "RestaurantWhatsappAiInboxMessage" ("restaurantId","createdAt");
ALTER TABLE "RestaurantWhatsappAiInboxMessage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RestaurantWhatsappAiInboxMessage" FORCE ROW LEVEL SECURITY;
CREATE POLICY "RestaurantWhatsappAiInboxMessage_tenant_isolation" ON "RestaurantWhatsappAiInboxMessage" FOR ALL TO PUBLIC
USING ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$' THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END)
WITH CHECK ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$' THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END);
