import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDatabase } from "@/lib/db/client";
import { githubInstallStates, memberships } from "@/lib/db/schema";
import { getGitHubAppConfig } from "@/lib/github/app";
import { signInstallState } from "@/lib/github/install-state";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";

/** Starts a GitHub re-authorization that refreshes the linked repository list. */
export async function POST() {
  const config = getGitHubAppConfig();
  if (!config) return NextResponse.json({ error: "GitHub App is not configured." }, { status: 503 });
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const id = randomUUID();
  const expiresAt = Date.now() + 10 * 60 * 1000;
  const orgId = await getDatabase().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
    const [member] = await tx.select({ orgId: memberships.orgId }).from(memberships)
      .where(eq(memberships.userId, user.id)).orderBy(memberships.createdAt).limit(1);
    if (!member) return null;
    await tx.insert(githubInstallStates).values({ id, orgId: member.orgId, userId: user.id, expiresAt: new Date(expiresAt) });
    return member.orgId;
  });
  if (!orgId) return NextResponse.json({ error: "Create a workspace first." }, { status: 400 });

  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("state", signInstallState({ id, orgId, userId: user.id, expiresAt }, config.stateSecret));
  return NextResponse.json({ url: url.toString() });
}
