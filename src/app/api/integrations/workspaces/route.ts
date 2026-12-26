import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db/client";
import { memberships, organizations } from "@/lib/db/schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to manage assistant connections." }, { status: 401 });
  try {
    const workspaces = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      return transaction.select({ id: organizations.id, name: organizations.name }).from(organizations)
        .innerJoin(memberships, eq(memberships.orgId, organizations.id))
        .where(eq(memberships.userId, user.id)).orderBy(organizations.name);
    });
    return NextResponse.json({ workspaces });
  } catch {
    return NextResponse.json({ error: "Could not load your workspaces." }, { status: 500 });
  }
}
