-- Optional, short-lived, connection-bound authorization for audio processing.
ALTER TABLE "RestaurantWhatsappAiConversation" ADD COLUMN "audioConsentUntil" TIMESTAMP(3);
