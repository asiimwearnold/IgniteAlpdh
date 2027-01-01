import { serve } from "inngest/next";
import { inngest } from "@/lib/inngest/client";
import { processAgentTask, processApprovalDecision } from "@/lib/inngest/functions";

export const maxDuration = 600;

export const { GET, POST, PUT } = serve({
  client: inngest,
  functions: [processAgentTask, processApprovalDecision],
});
