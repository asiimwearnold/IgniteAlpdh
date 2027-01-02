import { and, desc, eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDatabase } from "@/lib/db/client";
import { repositories, tasks } from "@/lib/db/schema";
import { authenticateIntegrationRequest } from "@/lib/integrations/authenticate";
import { ANALYST_REQUESTED, inngest } from "@/lib/inngest/client";

const createTaskSchema = z.object({
  agent: z.enum(["devbot", "adbot", "socialbot", "business_analyst"]),
  title: z.string().trim().min(1).max(160),
  prompt: z.string().trim().min(1).max(12_000),
  repositoryId: z.string().uuid().optional(),
});

function unauthorized() {
  return NextResponse.json({ error: "A valid Ignite assistant bearer token is required." }, { status: 401 });
}

export async function GET(request: Request) {
  const credential = await authenticateIntegrationRequest(request).catch(() => null);
  if (!credential) return unauthorized();
  try {
    const items = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${credential.userId}, true)`);
      return transaction.select({
        id: tasks.id,
        agent: tasks.agent,
        title: tasks.title,
        status: tasks.status,
        repositoryId: tasks.repositoryId,
        createdAt: tasks.createdAt,
        updatedAt: tasks.updatedAt,
      }).from(tasks).where(eq(tasks.orgId, credential.orgId)).orderBy(desc(tasks.createdAt)).limit(25);
    });
    return NextResponse.json({ tasks: items });
  } catch {
    return NextResponse.json({ error: "Could not load workspace tasks." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const credential = await authenticateIntegrationRequest(request).catch(() => null);
  if (!credential) return unauthorized();
  const body = createTaskSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Provide a supported agent, a title, a prompt, and an optional linked repository." }, { status: 400 });
  if (body.data.agent !== "devbot" && body.data.agent !== "business_analyst") {
    return NextResponse.json({ error: "Only DevBot and the business analyst are enabled so far." }, { status: 501 });
  }
  if (!body.data.repositoryId) {
    return NextResponse.json({ error: "This task must target a linked GitHub repository." }, { status: 400 });
  }

  try {
    const taskId = randomUUID();
    const task = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${credential.userId}, true)`);
      if (body.data.repositoryId) {
        const [repository] = await transaction.select({ id: repositories.id }).from(repositories)
          .where(and(eq(repositories.id, body.data.repositoryId), eq(repositories.orgId, credential.orgId))).limit(1);
        if (!repository) return null;
      }
      const [created] = await transaction.insert(tasks).values({
        id: taskId,
        orgId: credential.orgId,
        createdBy: credential.userId,
        agent: body.data.agent,
        inngestEventId: taskId,
        title: body.data.title,
        repositoryId: body.data.repositoryId,
        request: { prompt: body.data.prompt, source: "jarvis" },
      }).returning({ id: tasks.id, agent: tasks.agent, title: tasks.title, status: tasks.status, createdAt: tasks.createdAt });
      return created;
    });
    if (!task) return NextResponse.json({ error: "The repository is not linked to this workspace." }, { status: 404 });
    try {
      await inngest.send({
        id: task.id,
        name: body.data.agent === "devbot" ? "ignite/task.created" : ANALYST_REQUESTED,
        data: { taskId: task.id, orgId: credential.orgId, userId: credential.userId },
      });
    } catch {
      await getDatabase().transaction(async (transaction) => {
        await transaction.execute(sql`select set_config('app.user_id', ${credential.userId}, true)`);
        await transaction.update(tasks).set({
          status: "failed",
          result: { error: "queue_unavailable", message: "Inngest did not accept the task event." },
          updatedAt: new Date(),
        }).where(and(eq(tasks.id, task.id), eq(tasks.orgId, credential.orgId), eq(tasks.status, "queued")));
      });
      return NextResponse.json({
        task,
        error: "The task could not be queued. Check Inngest connectivity and submit it again.",
      }, { status: 503 });
    }
    return NextResponse.json({
      task,
      execution: "queued",
      message: body.data.agent === "devbot" ? "DevBot will analyze the linked repository and request approval before any code execution." : "The business analyst will profile the linked repository.",
    }, { status: 202 });
  } catch {
    return NextResponse.json({ error: "Could not queue the task." }, { status: 500 });
  }
}
