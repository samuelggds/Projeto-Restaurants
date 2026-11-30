CREATE TYPE "RestaurantSignupStatus" AS ENUM ('AWAITING_PAYMENT', 'PAID', 'PENDING', 'APPROVED', 'REJECTED');
CREATE TABLE "RestaurantSignupRequest" (
  "id" UUID PRIMARY KEY,
  "email" TEXT NOT NULL,
  "restaurantName" TEXT NOT NULL,
  "ownerName" TEXT NOT NULL,
  "whatsapp" TEXT NOT NULL,
  "whatsappConsentAt" TIMESTAMP(3),
  "category" TEXT NOT NULL,
  "plan" "PlanType" NOT NULL,
  "monthlyFee" DECIMAL(10,2) NOT NULL,
  "passwordHash" TEXT,
  "menuItems" JSONB,
  "status" "RestaurantSignupStatus" NOT NULL DEFAULT 'AWAITING_PAYMENT',
  "paymentReference" TEXT,
  "checkoutUrl" TEXT,
  "paidAt" TIMESTAMP(3),
  "refundStatus" TEXT CHECK ("refundStatus" IN ('PENDING','FAILED','REFUNDED')),
  "refundNextAttemptAt" TIMESTAMP(3),
  "refundedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedAt" TIMESTAMP(3),
  "decidedById" INTEGER,
  "restaurantId" INTEGER,
  "rejectionReason" TEXT
);
CREATE UNIQUE INDEX "RestaurantSignupRequest_open_email_key" ON "RestaurantSignupRequest" ("email") WHERE "status" IN ('AWAITING_PAYMENT','PAID','PENDING');
CREATE UNIQUE INDEX "RestaurantSignupRequest_paymentReference_key" ON "RestaurantSignupRequest" ("paymentReference");
CREATE INDEX "RestaurantSignupRequest_email_createdAt_idx" ON "RestaurantSignupRequest" ("email", "createdAt");
CREATE INDEX "RestaurantSignupRequest_restaurantId_status_idx" ON "RestaurantSignupRequest" ("restaurantId", "status");
CREATE INDEX "RestaurantSignupRequest_status_createdAt_idx" ON "RestaurantSignupRequest" ("status", "createdAt");
CREATE INDEX "RestaurantSignupRequest_refund_retry_idx" ON "RestaurantSignupRequest" ("status", "refundStatus", "refundNextAttemptAt");

ALTER TABLE "TrialSignupMenuAsset" ADD COLUMN "requestId" UUID REFERENCES "RestaurantSignupRequest"("id") ON DELETE CASCADE;
CREATE INDEX "TrialSignupMenuAsset_requestId_idx" ON "TrialSignupMenuAsset" ("requestId");

REVOKE ALL PRIVILEGES ON TABLE "RestaurantSignupRequest" FROM PUBLIC;
DO $$
BEGIN
  IF to_regrole('anon') IS NOT NULL THEN
    REVOKE ALL PRIVILEGES ON TABLE "RestaurantSignupRequest" FROM anon;
  END IF;
  IF to_regrole('authenticated') IS NOT NULL THEN
    REVOKE ALL PRIVILEGES ON TABLE "RestaurantSignupRequest" FROM authenticated;
  END IF;
END;
$$;
