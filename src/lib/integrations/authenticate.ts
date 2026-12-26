import "server-only";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import { getDatabase } from "@/lib/db/client";
import { integrationCredentials } from "@/lib/db/schema";
import { getIntegrationTokenParts, readBearerToken } from "@/lib/integrations/api-token";

export async function authenticateIntegrationRequest(request: Request) {
  const token = readBearerToken(request);
  if (!token) return null;
  const { prefix, hash } = getIntegrationTokenParts(token);
  return getDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`select set_config('app.integration_token_hash', ${hash}, true)`);
    const [credential] = await transaction.select({ orgId: integrationCredentials.orgId, userId: integrationCredentials.createdBy })
      .from(integrationCredentials).where(and(
        eq(integrationCredentials.tokenPrefix, prefix),
        eq(integrationCredentials.tokenHash, hash),
        isNull(integrationCredentials.revokedAt),
        or(isNull(integrationCredentials.expiresAt), gt(integrationCredentials.expiresAt, new Date())),
      )).limit(1);
    if (!credential) return null;
    await transaction.update(integrationCredentials).set({ lastUsedAt: new Date() })
      .where(eq(integrationCredentials.tokenPrefix, prefix));
    return credential;
  });
}
