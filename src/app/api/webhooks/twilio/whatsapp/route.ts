import twilio from "twilio";
import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDatabase } from "@/lib/db/client";
import { approvals, messageEvents } from "@/lib/db/schema";
import { inngest } from "@/lib/inngest/client";

const commandSchema = z.string().trim().regex(/^(APPROVE|REJECT)\s+([0-9a-f-]{36})(?:\s+([\s\S]{1,4000}))?$/i);

function twiml(message: string, status = 200) {
  const response = new twilio.twiml.MessagingResponse();
  response.message(message);
  return new NextResponse(response.toString(), { status, headers: { "content-type": "text/xml; charset=utf-8" } });
}

export async function POST(request: Request) {
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const publicWebhookUrl = process.env.TWILIO_WEBHOOK_URL;
  const signature = request.headers.get("x-twilio-signature");
  if (!authToken || !publicWebhookUrl || !signature) return twiml("Approval messaging is not configured.", 503);

  const form = await request.formData().catch(() => null);
  if (!form) return twiml("Invalid message.", 400);
  const params: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === "string") params[key] = value;
  if (!twilio.validateRequest(authToken, signature, publicWebhookUrl, params)) return twiml("Invalid Twilio signature.", 403);

  const messageSid = params.MessageSid;
  const from = params.From;
  const command = commandSchema.safeParse(params.Body ?? "");
  if (!z.string().regex(/^SM[0-9a-f]{32}$/i).safeParse(messageSid).success || !from || !command.success) {
    return twiml("Reply with APPROVE <approval-id> or REJECT <approval-id> and an optional comment.", 200);
  }
  const phoneNumber = from.startsWith("whatsapp:") ? from.slice("whatsapp:".length) : from;
  if (!z.string().regex(/^\+[1-9][0-9]{7,14}$/).safeParse(phoneNumber).success) return twiml("This sender address is invalid.", 400);
  const [, action, id, comment] = command.data.match(/^(APPROVE|REJECT)\s+([0-9a-f-]{36})(?:\s+([\s\S]{1,4000}))?$/i) ?? [];
  const approvalId = z.string().uuid().safeParse(id);
  if (!approvalId.success || !action) return twiml("The approval command is invalid.", 200);
  const decision = action.toUpperCase() === "APPROVE" ? "approved" : "rejected";

  try {
    const result = await getDatabase().transaction(async (transaction) => {
      const senderRows = await transaction.execute(sql`
        select org_id, user_id from public.resolve_approval_sender(${approvalId.data}::uuid, ${phoneNumber})
      `);
      const sender = senderRows[0] as { org_id?: unknown; user_id?: unknown } | undefined;
      if (typeof sender?.org_id !== "string" || typeof sender.user_id !== "string") return { kind: "unauthorized" as const };
      await transaction.execute(sql`select set_config('app.user_id', ${sender.user_id}, true)`);

      const [pendingApproval] = await transaction.select({ id: approvals.id, status: approvals.status })
        .from(approvals).where(and(eq(approvals.id, approvalId.data), eq(approvals.orgId, sender.org_id))).limit(1);
      const [duplicate] = await transaction.select({ id: messageEvents.id }).from(messageEvents)
        .where(and(eq(messageEvents.orgId, sender.org_id), eq(messageEvents.messageSid, messageSid))).limit(1);
      if (duplicate) return { kind: "duplicate" as const, orgId: sender.org_id, userId: sender.user_id, decision: pendingApproval?.status === "approved" ? "approved" as const : "rejected" as const };
      if (!pendingApproval) return { kind: "unauthorized" as const };
      if (pendingApproval.status !== "pending") return { kind: "already-decided" as const, orgId: sender.org_id, userId: sender.user_id, decision: pendingApproval.status === "approved" ? "approved" as const : "rejected" as const };

      await transaction.execute(sql`select public.decide_approval(
        ${approvalId.data}::uuid,
        ${decision}::public.approval_status,
        ${comment ?? null}
      )`);
      await transaction.insert(messageEvents).values({ orgId: sender.org_id, messageSid, fromNumber: phoneNumber });
      return { kind: "decided" as const, orgId: sender.org_id, userId: sender.user_id, decision };
    });

    if (result.kind === "unauthorized") return twiml("This number is not authorized for that approval.", 403);
    if (result.kind === "duplicate") {
      await inngest.send({
        id: approvalId.data,
        name: "ignite/approval.decided",
        data: { approvalId: approvalId.data, orgId: result.orgId, userId: result.userId, decision: result.decision },
      });
      return twiml("This message was already processed.");
    }
    if (result.kind === "already-decided") {
      await inngest.send({
        id: approvalId.data,
        name: "ignite/approval.decided",
        data: { approvalId: approvalId.data, orgId: result.orgId, userId: result.userId, decision: result.decision },
      });
      return twiml(`This approval was already ${result.decision}.`);
    }
    if (result.kind === "decided" && "orgId" in result) {
      await inngest.send({
        id: approvalId.data,
        name: "ignite/approval.decided",
        data: { approvalId: approvalId.data, orgId: result.orgId, userId: result.userId, decision: result.decision },
      });
    }
    return twiml(decision === "approved" ? "Approval recorded." : "Rejection recorded.");
  } catch {
    return twiml("Could not process this approval. Please use the Ignite Alpha approval page.", 500);
  }
}
