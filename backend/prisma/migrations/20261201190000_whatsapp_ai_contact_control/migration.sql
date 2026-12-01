-- Pseudonymous contact control, independent of connection generation.
CREATE TABLE "RestaurantWhatsappAiContactControl" (
  "restaurantId" INTEGER NOT NULL REFERENCES "Restaurant"("id") ON DELETE CASCADE,
  "contactKey" VARCHAR(64) NOT NULL CHECK ("contactKey" ~ '^[a-f0-9]{64}$'),
  "mode" TEXT NOT NULL CHECK ("mode" IN ('AI','MANUAL')),
  "changedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("restaurantId","contactKey")
);
ALTER TABLE "RestaurantWhatsappAiContactControl" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RestaurantWhatsappAiContactControl" FORCE ROW LEVEL SECURITY;
CREATE POLICY "RestaurantWhatsappAiContactControl_tenant_isolation" ON "RestaurantWhatsappAiContactControl" FOR ALL TO PUBLIC
USING ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$' THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END)
WITH CHECK ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$' THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END);
ALTER TABLE "RestaurantWhatsappAiConversation" ADD COLUMN "contactKey" VARCHAR(64)
  CHECK ("contactKey" IS NULL OR "contactKey" ~ '^[a-f0-9]{64}$');
CREATE INDEX "RestaurantWhatsappAiConversation_contact_idx" ON "RestaurantWhatsappAiConversation" ("restaurantId","contactKey");
ALTER TABLE "RestaurantWhatsappAiTransport" ADD COLUMN "contactKey" VARCHAR(64)
  CHECK ("contactKey" IS NULL OR "contactKey" ~ '^[a-f0-9]{64}$');
CREATE INDEX "RestaurantWhatsappAiTransport_contact_idx" ON "RestaurantWhatsappAiTransport" ("restaurantId","contactKey","status");
