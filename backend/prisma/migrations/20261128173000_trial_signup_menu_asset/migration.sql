CREATE TABLE "TrialSignupMenuAsset" (
  "id" UUID NOT NULL PRIMARY KEY,
  "ownerKey" CHAR(64) NOT NULL,
  "fingerprint" CHAR(64),
  "image" TEXT,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL
);
CREATE UNIQUE INDEX "TrialSignupMenuAsset_ownerKey_fingerprint_key" ON "TrialSignupMenuAsset" ("ownerKey", "fingerprint");
CREATE INDEX "TrialSignupMenuAsset_expiresAt_idx" ON "TrialSignupMenuAsset" ("expiresAt");

-- Only the backend may access draft photos, including on Supabase projects
-- whose default privileges expose new public-schema tables to the Data API.
REVOKE ALL PRIVILEGES ON TABLE "TrialSignupMenuAsset" FROM PUBLIC;
DO $$
BEGIN
  IF to_regrole('anon') IS NOT NULL THEN
    REVOKE ALL PRIVILEGES ON TABLE "TrialSignupMenuAsset" FROM anon;
  END IF;
  IF to_regrole('authenticated') IS NOT NULL THEN
    REVOKE ALL PRIVILEGES ON TABLE "TrialSignupMenuAsset" FROM authenticated;
  END IF;
END;
$$;
