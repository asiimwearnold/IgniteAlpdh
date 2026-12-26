import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDatabase } from "@/lib/db/client";
import { integrationCredentials, memberships } from "@/lib/db/schema";
import { createIntegrationToken } from "@/lib/integrations/api-token";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { sql } from "drizzle-orm";

const createSchema = z.object({
  orgId: z.string().uuid(),
  name: z.string().trim().min(1).max(80),
});

const revokeSchema = z.object({ orgId: z.string().uuid(), credentialId: z.string().uuid() });

async function authenticatedUser() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

export async function GET(request: Request) {
  const user = await authenticatedUser();
  if (!user) return NextResponse.json({ error: "Sign in to manage assistant connections." }, { status: 401 });
  const orgId = z.string().uuid().safeParse(new URL(request.url).searchParams.get("org_id"));
  if (!orgId.success) return NextResponse.json({ error: "Invalid organization." }, { status: 400 });

  try {
    const records = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      return transaction.select({
        id: integrationCredentials.id,
        name: integrationCredentials.name,
        tokenPrefix: integrationCredentials.tokenPrefix,
        createdAt: integrationCredentials.createdAt,
        lastUsedAt: integrationCredentials.lastUsedAt,
        expiresAt: integrationCredentials.expiresAt,
        revokedAt: integrationCredentials.revokedAt,
      }).from(integrationCredentials)
        .where(eq(integrationCredentials.orgId, orgId.data))
        .orderBy(desc(integrationCredentials.createdAt));
    });
    return NextResponse.json({ credentials: records });
  } catch {
    return NextResponse.json({ error: "Could not load assistant credentials." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const user = await authenticatedUser();
  if (!user) return NextResponse.json({ error: "Sign in to create an assistant connection." }, { status: 401 });
  const body = createSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Provide a workspace and a connection name up to 80 characters." }, { status: 400 });

  const issued = createIntegrationToken();
  const credentialId = randomUUID();
  try {
    await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      const [membership] = await transaction.select({ orgId: memberships.orgId }).from(memberships)
        .where(and(eq(memberships.orgId, body.data.orgId), eq(memberships.userId, user.id))).limit(1);
      if (!membership) throw new Error("Workspace membership required");
      await transaction.insert(integrationCredentials).values({
        id: credentialId,
        orgId: body.data.orgId,
        createdBy: user.id,
        name: body.data.name,
        tokenPrefix: issued.prefix,
        tokenHash: issued.hash,
      });
    });
    return NextResponse.json({ credential: { id: credentialId, name: body.data.name, token: issued.token } }, { status: 201 });
  } catch {
    return NextResponse.json({ error: "Could not create the assistant connection. Check DATABASE_URL and apply the assistant credential migration." }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const user = await authenticatedUser();
  if (!user) return NextResponse.json({ error: "Sign in to revoke an assistant connection." }, { status: 401 });
  const body = revokeSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid workspace or connection." }, { status: 400 });

  try {
    const revoked = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      const [membership] = await transaction.select({ orgId: memberships.orgId }).from(memberships)
        .where(and(eq(memberships.orgId, body.data.orgId), eq(memberships.userId, user.id))).limit(1);
      if (!membership) return false;
      const result = await transaction.update(integrationCredentials).set({ revokedAt: new Date() })
        .where(and(eq(integrationCredentials.id, body.data.credentialId), eq(integrationCredentials.orgId, body.data.orgId), isNull(integrationCredentials.revokedAt)))
        .returning({ id: integrationCredentials.id });
      return result.length > 0;
    });
    if (!revoked) return NextResponse.json({ error: "Active connection not found." }, { status: 404 });
    return NextResponse.json({ revoked: true });
  } catch {
    return NextResponse.json({ error: "Could not revoke the assistant connection." }, { status: 500 });
  }
}
