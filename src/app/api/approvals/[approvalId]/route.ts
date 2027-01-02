import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDatabase } from "@/lib/db/client";
import { approvals, tasks } from "@/lib/db/schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { inngest } from "@/lib/inngest/client";

const decisionSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  comment: z.string().trim().max(4_000).optional(),
});

async function getSignedInUser() {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  return user;
}

export async function GET(_request: Request, context: { params: Promise<{ approvalId: string }> }) {
  const user = await getSignedInUser();
  if (!user) return NextResponse.json({ error: "Sign in to view this approval." }, { status: 401 });
  const { approvalId } = await context.params;
  if (!z.string().uuid().safeParse(approvalId).success) return NextResponse.json({ error: "Invalid approval id." }, { status: 400 });

  try {
    const item = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      const [record] = await transaction.select({
        id: approvals.id,
        orgId: approvals.orgId,
        taskId: approvals.taskId,
        status: approvals.status,
        requestedAction: approvals.requestedAction,
        comment: approvals.comment,
        createdAt: approvals.createdAt,
        expiresAt: approvals.expiresAt,
        taskTitle: tasks.title,
        agent: tasks.agent,
        taskStatus: tasks.status,
        result: tasks.result,
      }).from(approvals).innerJoin(tasks, and(eq(tasks.id, approvals.taskId), eq(tasks.orgId, approvals.orgId)))
        .where(eq(approvals.id, approvalId)).limit(1);
      return record ?? null;
    });
    if (!item) return NextResponse.json({ error: "Approval not found." }, { status: 404 });
    return NextResponse.json({ approval: item });
  } catch {
    return NextResponse.json({ error: "Could not load this approval." }, { status: 500 });
  }
}

export async function POST(request: Request, context: { params: Promise<{ approvalId: string }> }) {
  const user = await getSignedInUser();
  if (!user) return NextResponse.json({ error: "Sign in to decide this approval." }, { status: 401 });
  const { approvalId } = await context.params;
  if (!z.string().uuid().safeParse(approvalId).success) return NextResponse.json({ error: "Invalid approval id." }, { status: 400 });
  const body = decisionSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Choose approve or reject and provide a comment up to 4,000 characters." }, { status: 400 });

  try {
    const approval = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      const [item] = await transaction.select({
        id: approvals.id,
        orgId: approvals.orgId,
        taskId: approvals.taskId,
        status: approvals.status,
        decidedBy: approvals.decidedBy,
        requestedAction: approvals.requestedAction,
      }).from(approvals).where(eq(approvals.id, approvalId)).limit(1);
      if (!item) return null;

      if (item.status === "pending") {
        await transaction.execute(sql`select public.decide_approval(
          ${approvalId}::uuid,
          ${body.data.decision}::public.approval_status,
          ${body.data.comment ?? null}
        )`);
        return { ...item, status: body.data.decision, decidedBy: user.id };
      }
      if (item.status === "approved" && item.decidedBy === user.id && body.data.decision === "approved") return item;
      return { ...item, status: "conflict" };
    });

    if (!approval) return NextResponse.json({ error: "Approval not found." }, { status: 404 });
    if (approval.status === "conflict") return NextResponse.json({ error: "This approval has already been decided." }, { status: 409 });

    try {
      await inngest.send({
        id: approval.id,
        name: "ignite/approval.decided",
        data: { approvalId: approval.id, orgId: approval.orgId, userId: user.id, decision: body.data.decision },
      });
    } catch {
      return NextResponse.json({
        approvalId: approval.id,
        status: body.data.decision,
        error: "Approval was saved, but the worker event could not be queued. Retry this same decision after restoring Inngest connectivity.",
      }, { status: 503 });
    }
    return NextResponse.json({ approvalId: approval.id, status: body.data.decision });
  } catch {
    return NextResponse.json({ error: "Could not save this approval decision." }, { status: 500 });
  }
}
