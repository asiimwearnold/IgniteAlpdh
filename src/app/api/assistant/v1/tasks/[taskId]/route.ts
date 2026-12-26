import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDatabase } from "@/lib/db/client";
import { tasks } from "@/lib/db/schema";
import { authenticateIntegrationRequest } from "@/lib/integrations/authenticate";

export async function GET(request: Request, context: { params: Promise<{ taskId: string }> }) {
  const credential = await authenticateIntegrationRequest(request).catch(() => null);
  if (!credential) return NextResponse.json({ error: "A valid Ignite assistant bearer token is required." }, { status: 401 });
  const { taskId } = await context.params;
  if (!z.string().uuid().safeParse(taskId).success) return NextResponse.json({ error: "Invalid task id." }, { status: 400 });

  try {
    const task = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${credential.userId}, true)`);
      const [item] = await transaction.select({
        id: tasks.id,
        agent: tasks.agent,
        title: tasks.title,
        status: tasks.status,
        repositoryId: tasks.repositoryId,
        result: tasks.result,
        createdAt: tasks.createdAt,
        updatedAt: tasks.updatedAt,
      }).from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.orgId, credential.orgId))).limit(1);
      return item ?? null;
    });
    if (!task) return NextResponse.json({ error: "Task not found." }, { status: 404 });
    return NextResponse.json({ task });
  } catch {
    return NextResponse.json({ error: "Could not load this task." }, { status: 500 });
  }
}
