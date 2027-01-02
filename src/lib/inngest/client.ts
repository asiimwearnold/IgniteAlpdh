import "server-only";
import { Inngest } from "inngest";

export const inngest = new Inngest({ id: "ignite-alpha", eventKey: process.env.INNGEST_EVENT_KEY });
export const ANALYST_REQUESTED = "ignite/analyst.requested";
