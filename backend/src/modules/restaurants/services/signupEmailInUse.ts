import type { Prisma } from '@prisma/client';

export async function signupEmailInUse(db: Pick<Prisma.TransactionClient, '$queryRaw'>, email: string) {
  // ILIKE interprets literal characters in valid addresses (notably '_' and '%') as wildcards.
  const [row] = await db.$queryRaw<{ used: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM "User" WHERE LOWER(email) = LOWER(${email}))
        OR EXISTS (SELECT 1 FROM "Restaurant" WHERE LOWER(email) = LOWER(${email})) AS used`;
  return row.used;
}
