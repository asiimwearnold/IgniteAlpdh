import { serve } from "inngest/next";
import { analystFunction } from "@/lib/analyst/function";
import { inngest } from "@/lib/inngest/client";
import { processAgentTask, processApprovalDecision } from "@/lib/inngest/functions";

export const runtime = "nodejs";
export const maxDuration = 600;
export const { GET, POST, PUT } = serve({ client: inngest, functions: [processAgentTask, processApprovalDecision, analystFunction] });
