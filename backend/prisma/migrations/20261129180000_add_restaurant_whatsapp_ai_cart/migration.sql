-- Private structured cart state, never raw chat or customer details.
CREATE TABLE "RestaurantWhatsappAiCart" (
  "restaurantId" INTEGER NOT NULL,
  "conversationKey" VARCHAR(64) NOT NULL,
  "state" JSONB NOT NULL CHECK (jsonb_typeof("state") = 'object' AND octet_length("state"::text) <= 32768),
  "lastEventKey" VARCHAR(64) NOT NULL CHECK ("lastEventKey" ~ '^[a-f0-9]{64}$'),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("restaurantId", "conversationKey"),
  FOREIGN KEY ("restaurantId", "conversationKey")
    REFERENCES "RestaurantWhatsappAiConversation" ("restaurantId", "conversationKey") ON DELETE CASCADE
);
CREATE INDEX "RestaurantWhatsappAiCart_expiry_idx"
  ON "RestaurantWhatsappAiCart" ("restaurantId", "expiresAt");
ALTER TABLE "RestaurantWhatsappAiCart" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "RestaurantWhatsappAiCart" FORCE ROW LEVEL SECURITY;
CREATE POLICY "RestaurantWhatsappAiCart_tenant_isolation" ON "RestaurantWhatsappAiCart" AS PERMISSIVE FOR ALL TO PUBLIC
USING ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$'
  THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END)
WITH CHECK ("restaurantId" = CASE WHEN current_setting('app.restaurant_id', true) ~ '^[1-9][0-9]*$'
  THEN current_setting('app.restaurant_id', true)::integer ELSE NULL END);
