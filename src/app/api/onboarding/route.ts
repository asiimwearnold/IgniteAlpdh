import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { getDatabase } from "@/lib/db/client";
import { memberships, organizations } from "@/lib/db/schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const requestSchema = z.object({ organizationName: z.string().trim().min(1).max(120) });

export async function POST(request: Request) {
  const body = requestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Enter an organization name up to 120 characters." }, { status: 400 });

  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in before creating a workspace." }, { status: 401 });

  try {
    const orgId = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      const [membership] = await transaction.select({ orgId: memberships.orgId }).from(memberships).where(eq(memberships.userId, user.id)).limit(1);
      if (membership) return membership.orgId;

      const newOrgId = randomUUID();
      await transaction.insert(organizations).values({ id: newOrgId, name: body.data.organizationName });
      await transaction.insert(memberships).values({ orgId: newOrgId, userId: user.id, role: "owner" });
      return newOrgId;
    });
    return NextResponse.json({ orgId });
  } catch {
    return NextResponse.json({ error: "Could not create the workspace. Configure DATABASE_URL and apply the Neon migrations." }, { status: 500 });
  }
}
