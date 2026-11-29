CREATE TABLE "TrialSignupMenuAsset" (
  "id" UUID NOT NULL PRIMARY KEY,
  "ownerKey" CHAR(64) NOT NULL,
  "fingerprint" CHAR(64),
  "image" TEXT,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE UNIQUE INDEX "TrialSignupMenuAsset_ownerKey_fingerprint_key" ON "TrialSignupMenuAsset" ("ownerKey", "fingerprint");
CREATE INDEX "TrialSignupMenuAsset_expiresAt_idx" ON "TrialSignupMenuAsset" ("expiresAt");
