import { and, desc, eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDatabase } from "@/lib/db/client";
import { memberships, repositories, tasks } from "@/lib/db/schema";
import { readSession } from "@/lib/supabase/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { inngest } from "@/lib/inngest/client";

const createTaskSchema = z.object({
  orgId: z.string().uuid(),
  repositoryId: z.string().uuid(),
  agent: z.enum(["devbot", "business_analyst"]),
  title: z.string().trim().min(1).max(160),
  prompt: z.string().trim().min(1).max(12_000),
});

export async function GET() {
  const supabase = await createSupabaseServerClient();
  const { user, unreachable } = await readSession(supabase);
  if (unreachable) return NextResponse.json({ error: "The sign-in service is not responding." }, { status: 503 });
  if (!user) return NextResponse.json({ error: "Sign in to view agent activity." }, { status: 401 });
  try {
    const items = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      return transaction.select({
        id: tasks.id,
        title: tasks.title,
        agent: tasks.agent,
        status: tasks.status,
        result: tasks.result,
        progress: sql<{ at: string; text: string }[] | null>`${tasks.request} -> 'progress'`,
        prompt: sql<string | null>`${tasks.request} ->> 'prompt'`,
        repository: repositories.fullName,
        createdAt: tasks.createdAt,
        updatedAt: tasks.updatedAt,
      }).from(tasks).leftJoin(repositories, and(eq(repositories.id, tasks.repositoryId), eq(repositories.orgId, tasks.orgId)))
        .orderBy(desc(tasks.createdAt)).limit(100);
    });
    return NextResponse.json({ tasks: items });
  } catch {
    return NextResponse.json({ error: "Could not load agent tasks." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  const { user, unreachable } = await readSession(supabase);
  if (unreachable) return NextResponse.json({ error: "The sign-in service is not responding." }, { status: 503 });
  if (!user) return NextResponse.json({ error: "Sign in to create an agent task." }, { status: 401 });
  const body = createTaskSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Choose a linked repository and provide a title and task prompt." }, { status: 400 });

  try {
    const taskId = randomUUID();
    const task = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      const [membership] = await transaction.select({ orgId: memberships.orgId }).from(memberships)
        .where(and(eq(memberships.orgId, body.data.orgId), eq(memberships.userId, user.id))).limit(1);
      if (!membership) return null;
      const [repository] = await transaction.select({ id: repositories.id }).from(repositories)
        .where(and(eq(repositories.id, body.data.repositoryId), eq(repositories.orgId, body.data.orgId))).limit(1);
      if (!repository) return null;
      const [created] = await transaction.insert(tasks).values({
        id: taskId,
        inngestEventId: taskId,
        orgId: body.data.orgId,
        repositoryId: repository.id,
        createdBy: user.id,
        agent: body.data.agent,
        title: body.data.title,
        request: { prompt: body.data.prompt, source: "dashboard" },
      }).returning({ id: tasks.id, title: tasks.title, agent: tasks.agent, status: tasks.status, createdAt: tasks.createdAt });
      return created;
    });
    if (!task) return NextResponse.json({ error: "Workspace or repository not found for your account." }, { status: 404 });
    try {
      await inngest.send({
        id: task.id,
        name: body.data.agent === "devbot" ? "ignite/task.created" : "ignite/analyst.requested",
        data: { taskId: task.id, orgId: body.data.orgId, userId: user.id },
      });
    } catch {
      await getDatabase().transaction(async (transaction) => {
        await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
        await transaction.update(tasks).set({ status: "failed", result: { error: "queue_unavailable" }, updatedAt: new Date() })
          .where(and(eq(tasks.id, task.id), eq(tasks.orgId, body.data.orgId), eq(tasks.status, "queued")));
      });
      return NextResponse.json({ error: "Inngest could not accept this task. Check queue connectivity and try again." }, { status: 503 });
    }
    return NextResponse.json({ task, execution: "queued" }, { status: 202 });
  } catch {
    return NextResponse.json({ error: "Could not create the agent task." }, { status: 500 });
  }
}
