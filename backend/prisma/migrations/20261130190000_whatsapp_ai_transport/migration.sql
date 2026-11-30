-- Short-lived encrypted operational inbox, with deduplication tombstones.
CREATE TABLE "RestaurantWhatsappAiTransport" (
  "restaurantId" INTEGER NOT NULL REFERENCES "Restaurant"("id") ON DELETE CASCADE,
  "eventKey" VARCHAR(64) NOT NULL CHECK ("eventKey" ~ '^[a-f0-9]{64}$'),
  "conversationKey" VARCHAR(64) NOT NULL CHECK ("conversationKey" ~ '^[a-f0-9]{64}$'),
  "messageAt" BIGINT NOT NULL,
  "payload" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("status" IN ('PENDING','PROCESSING','DONE','DISCARDED','UNCERTAIN')),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseUntil" TIMESTAMP(3),
  PRIMARY KEY ("restaurantId", "eventKey"),
  CHECK (("status" = 'PENDING' AND "payload" IS NOT NULL) OR ("status" <> 'PENDING' AND "payload" IS NULL))
);
CREATE INDEX "RestaurantWhatsappAiTransport_pending_idx"
  ON "RestaurantWhatsappAiTransport" ("restaurantId", "status", "createdAt");
CREATE INDEX "RestaurantWhatsappAiTransport_conversation_idx"
  ON "RestaurantWhatsappAiTransport" ("restaurantId", "conversationKey", "messageAt");
ALTER TABLE "RestaurantWhatsappAiTransport" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RestaurantWhatsappAiTransport" FORCE ROW LEVEL SECURITY;
CREATE POLICY "RestaurantWhatsappAiTransport_tenant_isolation" ON "RestaurantWhatsappAiTransport" FOR ALL TO PUBLIC
USING ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$' THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END)
WITH CHECK ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$' THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END);
