import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { NonRetriableError } from "inngest";
import { getDatabase } from "@/lib/db/client";
import { businessProfiles, repositories, tasks } from "@/lib/db/schema";
import { ANALYST_REQUESTED, inngest } from "@/lib/inngest/client";
import { addProgress } from "@/lib/inngest/progress";
import { generateProfile } from "@/lib/analyst/llm";
import { readRepository } from "@/lib/analyst/repository";

type Job = { taskId: string; orgId: string; userId: string };
type Transaction = Parameters<Parameters<ReturnType<typeof getDatabase>["transaction"]>[0]>[0];

// Every query runs as the user who created the task, so row-level security still applies.
function asUser<T>(userId: string, work: (tx: Transaction) => Promise<T>) {
  return getDatabase().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    return work(tx);
  });
}

const openTask = (job: Job) => and(eq(tasks.id, job.taskId), eq(tasks.orgId, job.orgId), inArray(tasks.status, ["queued", "running"]));

export const analystFunction = inngest.createFunction(
  {
    id: "business-analyst",
    triggers: [{ event: ANALYST_REQUESTED }],
    retries: 2,
    concurrency: { limit: 1, key: "event.data.orgId" },
    onFailure: async ({ event }) => {
      const job = event.data.event.data as Job;
      await asUser(job.userId, (tx) => tx.update(tasks)
        .set({ status: "failed", result: { error: event.data.error.message.slice(0, 500) }, updatedAt: new Date() })
        .where(openTask(job)));
    },
  },
  async ({ event, step }) => {
    const job = event.data as Job;

    const repo = await step.run("claim-task", () => asUser(job.userId, async (tx) => {
      const [task] = await tx.update(tasks).set({ status: "running", updatedAt: new Date() })
        .where(and(openTask(job), eq(tasks.agent, "business_analyst"), eq(tasks.createdBy, job.userId)))
        .returning({ repositoryId: tasks.repositoryId, request: tasks.request });
      if (!task?.repositoryId) throw new NonRetriableError("Task is not open or has no repository");
      const [row] = await tx.select().from(repositories)
        .where(and(eq(repositories.id, task.repositoryId), eq(repositories.orgId, job.orgId))).limit(1);
      if (!row) throw new NonRetriableError("Repository is not linked to this workspace");
      return {
        id: row.id, fullName: row.fullName, branch: row.defaultBranch,
        githubRepoId: row.githubRepoId, installationId: row.installationId,
        prompt: (task.request as { prompt?: string }).prompt ?? "",
      };
    }));

    await step.run("note-read", () => addProgress(job, "Reading the repository and writing the profile"));

    // One step, so repository contents are never stored in Inngest's step state.
    const profile = await step.run("analyse-repository", async () => {
      const { files, paths } = await readRepository(repo);
      const result = await generateProfile(JSON.stringify({ request: repo.prompt, paths, files }));
      return { ...result, sources: result.sources.filter((source) => files.some((file) => file.path === source)) };
    });

    await step.run("save-profile", () => asUser(job.userId, async (tx) => {
      const values = { profile, confidence: profile.confidence, sources: profile.sources, updatedAt: new Date() };
      await tx.insert(businessProfiles).values({ orgId: job.orgId, repositoryId: repo.id, ...values })
        .onConflictDoUpdate({
          target: [businessProfiles.orgId, businessProfiles.repositoryId],
          set: { ...values, version: sql`${businessProfiles.version} + 1` },
        });
      await tx.update(tasks).set({ status: "completed", result: profile, updatedAt: new Date() }).where(openTask(job));
    }));
  },
);
