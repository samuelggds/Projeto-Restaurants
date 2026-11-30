-- NULL identifies a request created under the original paid offer.
ALTER TABLE "RestaurantSignupRequest"
  ADD COLUMN "trialDays" INTEGER,
  ADD CONSTRAINT "RestaurantSignupRequest_free_trial_terms" CHECK (
    "trialDays" IS NULL OR (
      (("plan" = 'BASICO' AND "trialDays" = 7) OR ("plan" = 'PREMIUM' AND "trialDays" = 15))
      AND status IN ('PENDING', 'APPROVED', 'REJECTED')
      AND "paidAt" IS NULL AND "paymentReference" IS NULL
    )
  );
