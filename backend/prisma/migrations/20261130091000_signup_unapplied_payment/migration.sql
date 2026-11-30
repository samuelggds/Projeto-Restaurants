CREATE TABLE "RestaurantSignupUnappliedPayment" (
  "paymentId" VARCHAR(20) PRIMARY KEY CHECK ("paymentId" ~ '^[1-9][0-9]{0,19}$'),
  "requestId" UUID NOT NULL REFERENCES "RestaurantSignupRequest" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "refundStatus" TEXT NOT NULL DEFAULT 'PENDING' CHECK ("refundStatus" IN ('PENDING', 'FAILED', 'REFUNDED')),
  "nextAttemptAt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
  "refundedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (("refundStatus" = 'REFUNDED' AND "refundedAt" IS NOT NULL AND "nextAttemptAt" IS NULL) OR
         ("refundStatus" <> 'REFUNDED' AND "refundedAt" IS NULL AND "nextAttemptAt" IS NOT NULL))
);
CREATE INDEX "SignupUnappliedPayment_refund_retry_idx" ON "RestaurantSignupUnappliedPayment" ("refundStatus", "nextAttemptAt");
CREATE INDEX "RestaurantSignupUnappliedPayment_requestId_idx" ON "RestaurantSignupUnappliedPayment" ("requestId");

REVOKE ALL PRIVILEGES ON TABLE "RestaurantSignupUnappliedPayment" FROM PUBLIC;
DO $$
BEGIN
  IF to_regrole('anon') IS NOT NULL THEN
    REVOKE ALL PRIVILEGES ON TABLE "RestaurantSignupUnappliedPayment" FROM anon;
  END IF;
  IF to_regrole('authenticated') IS NOT NULL THEN
    REVOKE ALL PRIVILEGES ON TABLE "RestaurantSignupUnappliedPayment" FROM authenticated;
  END IF;
END;
$$;
