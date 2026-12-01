BEGIN;

CREATE TABLE "RestaurantLegacySlug" (
  slug TEXT PRIMARY KEY,
  "restaurantId" INTEGER NOT NULL REFERENCES "Restaurant"(id) ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "RestaurantLegacySlug_restaurantId_idx" ON "RestaurantLegacySlug" ("restaurantId");
REVOKE ALL ON TABLE "RestaurantLegacySlug" FROM PUBLIC;
DO $$
BEGIN
  IF to_regrole('anon') IS NOT NULL THEN REVOKE ALL ON TABLE "RestaurantLegacySlug" FROM anon; END IF;
  IF to_regrole('authenticated') IS NOT NULL THEN REVOKE ALL ON TABLE "RestaurantLegacySlug" FROM authenticated; END IF;
END $$;

-- A shared or printed link must never be reassigned to a different restaurant.
CREATE FUNCTION reject_legacy_restaurant_slug() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT FROM public."RestaurantLegacySlug" WHERE slug = NEW.slug) THEN
    RAISE EXCEPTION 'Restaurant URL is already reserved' USING ERRCODE = '23505', CONSTRAINT = 'Restaurant_slug_key';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_legacy_restaurant_slug BEFORE INSERT OR UPDATE OF slug ON "Restaurant"
FOR EACH ROW EXECUTE FUNCTION reject_legacy_restaurant_slug();

-- Only URLs with the signature of this restaurant's approved signup are eligible.
-- Also handles an approval racing the deployment from an older application worker.
CREATE FUNCTION shorten_legacy_signup_slug(store_id integer, signup_id uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  previous_slug text;
  stem text;
  candidate text;
  suffix integer := 1;
BEGIN
  SELECT r.slug INTO previous_slug
  FROM public."Restaurant" r
  JOIN public."RestaurantSignupRequest" s ON s."restaurantId" = r.id
  WHERE r.id = store_id AND s.id = signup_id AND s.status = 'APPROVED'
  FOR UPDATE OF r;
  IF previous_slug IS NULL OR previous_slug !~ '^[a-z0-9-]{1,42}-[0-9a-f]{16}$'
      OR right(previous_slug, 16) <> left(replace(signup_id::text, '-', ''), 16) THEN RETURN; END IF;
  stem := left(previous_slug, length(previous_slug) - 17);
  IF length(stem) < 3 OR stem = ANY (ARRAY[
    'admin','api','assets','ativar','attendant','billing','cardapio-inicial','change-password','contato','cookies',
    'courier','demo','demonstracao','equipe','healthz','kitchen','login','marketing','marketing-v3',
    'marketing-vitrines','mesa','nfc','orders','pedido','pedidos','planos','privacidade','profile',
    'recursos','recover-password','register','restaurant-required','super-admin','suporte','system-blocked',
    'system-maintenance','team','termos','tutoriais','waiter'
  ]) THEN stem := 'restaurante-' || stem; END IF;

  INSERT INTO public."RestaurantLegacySlug" (slug, "restaurantId") VALUES (previous_slug, store_id);
  LOOP
    candidate := CASE WHEN suffix = 1 THEN stem ELSE stem || '-' || suffix END;
    IF NOT EXISTS (SELECT FROM public."Restaurant" WHERE slug = candidate)
        AND NOT EXISTS (SELECT FROM public."RestaurantLegacySlug" WHERE slug = candidate) THEN
      BEGIN
        UPDATE public."Restaurant" SET slug = candidate, "updatedAt" = now() WHERE id = store_id;
        RETURN;
      EXCEPTION WHEN unique_violation THEN
        -- A concurrent signup or manual creation won this candidate.
        NULL;
      END;
    END IF;
    suffix := suffix + 1;
  END LOOP;
END $$;

CREATE FUNCTION shorten_approved_restaurant_slug() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM public.shorten_legacy_signup_slug(NEW."restaurantId", NEW.id);
  RETURN NEW;
END $$;
CREATE TRIGGER shorten_old_signup_on_approval AFTER INSERT OR UPDATE OF status, "restaurantId" ON "RestaurantSignupRequest"
FOR EACH ROW WHEN (NEW.status = 'APPROVED' AND NEW."restaurantId" IS NOT NULL)
EXECUTE FUNCTION shorten_approved_restaurant_slug();

DO $$
DECLARE approved record;
BEGIN
  FOR approved IN
    SELECT s.id, s."restaurantId" FROM "RestaurantSignupRequest" s
    JOIN "Restaurant" r ON r.id = s."restaurantId"
    WHERE s.status = 'APPROVED' AND r.slug ~ '^[a-z0-9-]{1,42}-[0-9a-f]{16}$'
    ORDER BY s."decidedAt", r.id
  LOOP
    PERFORM shorten_legacy_signup_slug(approved."restaurantId", approved.id);
  END LOOP;
END $$;
COMMIT;
