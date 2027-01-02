import { and, count, desc, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db/client";
import { approvals, businessProfiles, memberships, organizations, repositories, tasks } from "@/lib/db/schema";
import { ANALYST_REQUESTED, inngest } from "@/lib/inngest/client";
import { readSession } from "@/lib/supabase/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function currentUser() {
  const supabase = await createSupabaseServerClient();
  return readSession(supabase);
}

function load(userId: string) {
  return getDatabase().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${userId}, true)`);
    const [org] = await tx.select({ id: organizations.id, name: organizations.name }).from(memberships)
      .innerJoin(organizations, eq(organizations.id, memberships.orgId))
      .where(eq(memberships.userId, userId)).orderBy(memberships.createdAt).limit(1);
    if (!org) return null;
    const repos = await tx.select().from(repositories).where(eq(repositories.orgId, org.id)).orderBy(repositories.createdAt);
    const recent = await tx.select({ id: tasks.id, agent: tasks.agent, title: tasks.title, status: tasks.status, createdAt: tasks.createdAt })
      .from(tasks).where(eq(tasks.orgId, org.id)).orderBy(desc(tasks.createdAt)).limit(10);
    const totals = await tx.select({ status: tasks.status, total: count() }).from(tasks).where(eq(tasks.orgId, org.id)).groupBy(tasks.status);
    const [pending] = await tx.select({ total: count() }).from(approvals).where(and(eq(approvals.orgId, org.id), eq(approvals.status, "pending")));
    const [profile] = await tx.select().from(businessProfiles).where(eq(businessProfiles.orgId, org.id)).orderBy(desc(businessProfiles.updatedAt)).limit(1);
    return { org, repo: repos[0] ?? null, repositories: repos.map(({ id, fullName, defaultBranch }) => ({ id, fullName, defaultBranch })), tasks: recent, totals, pending: pending.total, profile: profile ?? null };
  });
}

export async function GET() {
  const { user, unreachable } = await currentUser();
  if (unreachable) return NextResponse.json({ error: "The sign-in service is not responding." }, { status: 503 });
  if (!user) return NextResponse.json({ error: "Sign in to see your workspace." }, { status: 401 });
  try {
    const data = await load(user.id);
    return NextResponse.json({ email: user.email ?? "", ...data });
  } catch (error) {
    console.error("[dashboard] load failed:", (error as { cause?: { message?: string } }).cause?.message ?? (error as Error).name);
    return NextResponse.json({ error: "Your workspace could not be loaded." }, { status: 500 });
  }
}

/** Starts a business analysis of the workspace's first linked repository. */
export async function POST() {
  const { user } = await currentUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const data = await load(user.id);
  if (!data?.repo) return NextResponse.json({ error: "Connect a repository first." }, { status: 400 });
  const asUser = <T,>(work: (tx: Parameters<Parameters<ReturnType<typeof getDatabase>["transaction"]>[0]>[0]) => Promise<T>) =>
    getDatabase().transaction(async (tx) => {
      await tx.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      return work(tx);
    });
  const { org, repo } = data;
  const [task] = await asUser((tx) => tx.insert(tasks).values({
    orgId: org.id, repositoryId: repo.id, agent: "business_analyst", title: `Analyse ${repo.fullName}`.slice(0, 160), request: {}, createdBy: user.id,
  }).returning({ id: tasks.id }));
  try {
    await inngest.send({ id: task.id, name: ANALYST_REQUESTED, data: { taskId: task.id, orgId: org.id, userId: user.id } });
  } catch {
    await asUser((tx) => tx.update(tasks).set({ status: "failed", updatedAt: new Date() }).where(eq(tasks.id, task.id)));
    return NextResponse.json({ error: "The worker is unavailable." }, { status: 503 });
  }
  return NextResponse.json({ ok: true }, { status: 202 });
}
