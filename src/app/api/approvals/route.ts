import { and, desc, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db/client";
import { approvals, tasks } from "@/lib/db/schema";
import { readSession } from "@/lib/supabase/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const { user, unreachable } = await readSession(supabase);
  if (unreachable) return NextResponse.json({ error: "The sign-in service is not responding." }, { status: 503 });
  if (!user) return NextResponse.json({ error: "Sign in to view approvals." }, { status: 401 });
  try {
    const items = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      return transaction.select({
        id: approvals.id,
        taskId: approvals.taskId,
        status: approvals.status,
        requestedAction: approvals.requestedAction,
        createdAt: approvals.createdAt,
        expiresAt: approvals.expiresAt,
        taskTitle: tasks.title,
        agent: tasks.agent,
      }).from(approvals).innerJoin(tasks, and(eq(tasks.id, approvals.taskId), eq(tasks.orgId, approvals.orgId)))
        .where(eq(approvals.status, "pending"))
        .orderBy(desc(approvals.createdAt)).limit(50);
    });
    return NextResponse.json({ approvals: items });
  } catch {
    return NextResponse.json({ error: "Could not load workspace approvals." }, { status: 500 });
  }
}
