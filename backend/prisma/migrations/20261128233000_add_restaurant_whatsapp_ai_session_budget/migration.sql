-- Additive operational WhatsApp AI foundation. No raw phone or message body.
CREATE TABLE "RestaurantWhatsappAiConversation" (
  "restaurantId" INTEGER NOT NULL REFERENCES "Restaurant"("id") ON DELETE CASCADE,
  "conversationKey" VARCHAR(64) NOT NULL CHECK ("conversationKey" ~ '^[a-f0-9]{64}$'),
  "phase" TEXT NOT NULL DEFAULT 'AWAITING_ORDER' CHECK ("phase" IN ('AWAITING_ORDER', 'AWAITING_DETAILS', 'HUMAN_HANDOFF')),
  "activeEventKey" VARCHAR(64) CHECK ("activeEventKey" ~ '^[a-f0-9]{64}$'),
  "lastMessageAt" BIGINT NOT NULL DEFAULT 0 CHECK ("lastMessageAt" >= 0),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("restaurantId", "conversationKey")
);
CREATE INDEX "RestaurantWhatsappAiConversation_expiry_idx"
  ON "RestaurantWhatsappAiConversation" ("restaurantId", "expiresAt");
CREATE TABLE "RestaurantWhatsappAiInbound" (
  "restaurantId" INTEGER NOT NULL,
  "eventKey" VARCHAR(64) NOT NULL CHECK ("eventKey" ~ '^[a-f0-9]{64}$'),
  "conversationKey" VARCHAR(64) NOT NULL,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('TEXT', 'AUDIO')),
  "status" TEXT NOT NULL DEFAULT 'PROCESSING' CHECK ("status" IN ('PROCESSING', 'DONE')),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  PRIMARY KEY ("restaurantId", "eventKey"),
  FOREIGN KEY ("restaurantId", "conversationKey")
    REFERENCES "RestaurantWhatsappAiConversation" ("restaurantId", "conversationKey") ON DELETE CASCADE,
  CHECK (("status" = 'PROCESSING' AND "completedAt" IS NULL) OR
         ("status" = 'DONE' AND "completedAt" IS NOT NULL))
);
CREATE INDEX "RestaurantWhatsappAiInbound_conversation_idx"
  ON "RestaurantWhatsappAiInbound" ("restaurantId", "conversationKey", "createdAt");

-- Aggregate only: no tenant or customer identity. Global budget operations
-- are serialized by a transaction advisory lock.
CREATE TABLE "RestaurantWhatsappAiPlatformBudget" (
  "period" VARCHAR(7) PRIMARY KEY CHECK ("period" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  "limitMicros" BIGINT NOT NULL CHECK ("limitMicros" > 0),
  "encumberedMicros" BIGINT NOT NULL DEFAULT 0 CHECK ("encumberedMicros" >= 0),
  "blocked" BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE "RestaurantWhatsappAiTenantBudget" (
  "restaurantId" INTEGER NOT NULL REFERENCES "Restaurant"("id") ON DELETE CASCADE,
  "period" VARCHAR(7) NOT NULL REFERENCES "RestaurantWhatsappAiPlatformBudget"("period") ON DELETE RESTRICT,
  "limitMicros" BIGINT NOT NULL CHECK ("limitMicros" > 0),
  "encumberedMicros" BIGINT NOT NULL DEFAULT 0 CHECK ("encumberedMicros" >= 0),
  PRIMARY KEY ("restaurantId", "period")
);
-- Financial records survive conversation retention; one hold per message.
CREATE TABLE "RestaurantWhatsappAiReservation" (
  "restaurantId" INTEGER NOT NULL,
  "eventKey" VARCHAR(64) NOT NULL CHECK ("eventKey" ~ '^[a-f0-9]{64}$'),
  "period" VARCHAR(7) NOT NULL,
  "model" VARCHAR(80) NOT NULL,
  "reservedMicros" BIGINT NOT NULL CHECK ("reservedMicros" > 0),
  "chargedMicros" BIGINT,
  "status" TEXT NOT NULL DEFAULT 'HELD' CHECK ("status" IN ('HELD', 'UNCERTAIN', 'SETTLED')),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("restaurantId", "eventKey"),
  FOREIGN KEY ("restaurantId", "period")
    REFERENCES "RestaurantWhatsappAiTenantBudget" ("restaurantId", "period") ON DELETE CASCADE,
  CHECK (("status" = 'SETTLED' AND "chargedMicros" IS NOT NULL AND
          "chargedMicros" > 0 AND "chargedMicros" <= "reservedMicros") OR
         ("status" IN ('HELD', 'UNCERTAIN') AND "chargedMicros" IS NULL))
);
CREATE INDEX "RestaurantWhatsappAiReservation_period_idx"
  ON "RestaurantWhatsappAiReservation" ("restaurantId", "period", "status");

ALTER TABLE "RestaurantWhatsappAiConversation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RestaurantWhatsappAiConversation" FORCE ROW LEVEL SECURITY;
CREATE POLICY "RestaurantWhatsappAiConversation_tenant_isolation" ON "RestaurantWhatsappAiConversation" AS PERMISSIVE FOR ALL TO PUBLIC
USING ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$'
  THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END)
WITH CHECK ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$'
  THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END);

ALTER TABLE "RestaurantWhatsappAiInbound" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RestaurantWhatsappAiInbound" FORCE ROW LEVEL SECURITY;
CREATE POLICY "RestaurantWhatsappAiInbound_tenant_isolation" ON "RestaurantWhatsappAiInbound" AS PERMISSIVE FOR ALL TO PUBLIC
USING ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$'
  THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END)
WITH CHECK ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$'
  THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END);

ALTER TABLE "RestaurantWhatsappAiReservation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RestaurantWhatsappAiReservation" FORCE ROW LEVEL SECURITY;
CREATE POLICY "RestaurantWhatsappAiReservation_tenant_isolation" ON "RestaurantWhatsappAiReservation" AS PERMISSIVE FOR ALL TO PUBLIC
USING ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$'
  THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END)
WITH CHECK ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$'
  THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END);

ALTER TABLE "RestaurantWhatsappAiTenantBudget" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RestaurantWhatsappAiTenantBudget" FORCE ROW LEVEL SECURITY;
CREATE POLICY "RestaurantWhatsappAiTenantBudget_tenant_isolation" ON "RestaurantWhatsappAiTenantBudget" AS PERMISSIVE FOR ALL TO PUBLIC
USING ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$'
  THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END)
WITH CHECK ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$'
  THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END);
