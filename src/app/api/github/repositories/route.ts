import { NextResponse, type NextRequest } from "next/server";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDatabase } from "@/lib/db/client";
import { repositories } from "@/lib/db/schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const orgIdSchema = z.string().uuid();

export async function GET(request: NextRequest) {
  const orgId = orgIdSchema.safeParse(request.nextUrl.searchParams.get("org_id"));
  if (!orgId.success) return NextResponse.json({ error: "Invalid organization." }, { status: 400 });

  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to view repositories." }, { status: 401 });
  try {
    const data = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      return transaction.select({ id: repositories.id, full_name: repositories.fullName, default_branch: repositories.defaultBranch })
        .from(repositories)
        .where(eq(repositories.orgId, orgId.data))
        .orderBy(repositories.fullName);
    });
    return NextResponse.json({ repositories: data });
  } catch {
    return NextResponse.json({ error: "Could not load linked repositories." }, { status: 500 });
  }
}
