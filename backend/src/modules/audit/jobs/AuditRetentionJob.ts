import prisma from '../../../config/prisma.js';

const DEFAULT_RETENTION_DAYS = 180;
const MINIMUM_RETENTION_DAYS = 90;
const MAXIMUM_RETENTION_DAYS = 3650;
const BATCH_SIZE = 1000;
const MAXIMUM_BATCHES_PER_RUN = 20;

export function normalizeAuditRetentionDays(value: unknown) {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) return DEFAULT_RETENTION_DAYS;
  return Math.min(Math.max(parsed, MINIMUM_RETENTION_DAYS), MAXIMUM_RETENTION_DAYS);
}

class AuditRetentionJob {
  async execute(now = new Date()) {
    const settings = await prisma.platformSettings.findUnique({
      where: { id: 1 },
      select: { auditRetentionDays: true },
    });
    const retentionDays = normalizeAuditRetentionDays(settings?.auditRetentionDays);
    const cutoff = new Date(now.getTime() - retentionDays * 86_400_000);
    let deletedCount = 0;

    // The latest portal rotation or revocation is live credential state. Keep
    // only its operational fields after retention, including its ID for grants
    // issued against that rotation. Superseded events follow ordinary retention.
    for (let batch = 0; batch < MAXIMUM_BATCHES_PER_RUN; batch += 1) {
      const [counts] = await prisma.$queryRaw<{ processed: number; deleted: number }[]>`
        WITH candidates AS MATERIALIZED (
          SELECT a.id, state.current_key, state.key_metadata
          FROM "AuditLog" a
          CROSS JOIN LATERAL (
            SELECT a.action IN ('ADMIN_PORTAL_KEY_ROTATED', 'ADMIN_PORTAL_KEY_REVOKED')
              AND EXISTS (SELECT 1 FROM "Restaurant" r WHERE r.id = a."restaurantId")
              AND NOT EXISTS (
                SELECT 1 FROM "AuditLog" newer
                WHERE newer."restaurantId" = a."restaurantId"
                  AND newer.action IN ('ADMIN_PORTAL_KEY_ROTATED', 'ADMIN_PORTAL_KEY_REVOKED')
                  AND (newer."createdAt", newer.id) > (a."createdAt", a.id)
              ) AS current_key,
              CASE WHEN a.action = 'ADMIN_PORTAL_KEY_ROTATED' AND a.metadata->>'keyHash' ~ '^[a-f0-9]{64}$'
                THEN jsonb_build_object('keyHash', a.metadata->>'keyHash') END AS key_metadata
          ) state
          WHERE a."createdAt" < ${cutoff}
            AND (NOT state.current_key OR a.metadata IS DISTINCT FROM state.key_metadata OR
              num_nonnulls(a."userId", a."userRole", a."userName", a."restaurantName", a.resource,
                a."ipAddress", a."requestId", a."userAgent") > 0)
          ORDER BY a."createdAt", a.id LIMIT ${BATCH_SIZE}
        ), deleted AS (
          DELETE FROM "AuditLog" a USING candidates c
          WHERE a.id = c.id AND NOT c.current_key RETURNING a.id
        ), anonymized AS (
          UPDATE "AuditLog" a SET "userId" = NULL, "userRole" = NULL, "userName" = NULL,
            "restaurantName" = NULL, resource = NULL, "ipAddress" = NULL,
            "requestId" = NULL, "userAgent" = NULL, metadata = c.key_metadata
          FROM candidates c WHERE a.id = c.id AND c.current_key RETURNING a.id
        )
        SELECT (SELECT count(*)::int FROM candidates) AS processed,
               (SELECT count(*)::int FROM deleted) AS deleted`;
      deletedCount += counts.deleted;
      if (counts.processed < BATCH_SIZE) break;
    }

    return { retentionDays, cutoff, deletedCount };
  }
}

export default new AuditRetentionJob();
