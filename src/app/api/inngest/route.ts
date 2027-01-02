import { serve } from "inngest/next";
import { analystFunction } from "@/lib/analyst/function";
import { inngest } from "@/lib/inngest/client";

export const runtime = "nodejs";
export const maxDuration = 300;
export const { GET, POST, PUT } = serve({ client: inngest, functions: [analystFunction] });
