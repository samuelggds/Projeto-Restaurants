ALTER TABLE "RestaurantSettings"
  ADD COLUMN "whatsappAiEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "whatsappAiTypingEnabled" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "whatsappAiMinDelaySeconds" INTEGER NOT NULL DEFAULT 3,
  ADD COLUMN "whatsappAiBusinessHoursOnly" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "RestaurantSettings_whatsappAiMinDelaySeconds_check"
    CHECK ("whatsappAiMinDelaySeconds" BETWEEN 0 AND 15);
