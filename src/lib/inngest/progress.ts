import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { getDatabase } from "@/lib/db/client";
import { tasks } from "@/lib/db/schema";

type Job = { taskId: string; orgId: string; userId: string };

/** Adds one line to a task's activity feed. A failed note never fails the task. */
export async function addProgress(job: Job, text: string) {
  try {
    await getDatabase().transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.user_id', ${job.userId}, true)`);
      await tx.update(tasks).set({
        request: sql`jsonb_set(${tasks.request}, '{progress}', coalesce(${tasks.request} -> 'progress', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('at', now(), 'text', ${text}::text)))`,
      }).where(and(eq(tasks.id, job.taskId), eq(tasks.orgId, job.orgId)));
    });
  } catch {
    console.error("[progress] could not record a step");
  }
}
