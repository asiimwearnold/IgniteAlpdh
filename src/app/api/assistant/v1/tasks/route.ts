import { and, desc, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDatabase } from "@/lib/db/client";
import { repositories, tasks } from "@/lib/db/schema";
import { authenticateIntegrationRequest } from "@/lib/integrations/authenticate";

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

  try {
    const task = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${credential.userId}, true)`);
      if (body.data.repositoryId) {
        const [repository] = await transaction.select({ id: repositories.id }).from(repositories)
          .where(and(eq(repositories.id, body.data.repositoryId), eq(repositories.orgId, credential.orgId))).limit(1);
        if (!repository) return null;
      }
      const [created] = await transaction.insert(tasks).values({
        orgId: credential.orgId,
        createdBy: credential.userId,
        agent: body.data.agent,
        title: body.data.title,
        repositoryId: body.data.repositoryId,
        request: { prompt: body.data.prompt, source: "jarvis" },
      }).returning({ id: tasks.id, agent: tasks.agent, title: tasks.title, status: tasks.status, createdAt: tasks.createdAt });
      return created;
    });
    if (!task) return NextResponse.json({ error: "The repository is not linked to this workspace." }, { status: 404 });
    return NextResponse.json({
      task,
      execution: "not_configured",
      message: "The task is saved, but no Inngest agent worker is configured to execute it yet.",
    }, { status: 202 });
  } catch {
    return NextResponse.json({ error: "Could not queue the task." }, { status: 500 });
  }
}
