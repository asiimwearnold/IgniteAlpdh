import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getDatabase } from "@/lib/db/client";
import { githubInstallStates, memberships } from "@/lib/db/schema";
import { getGitHubAppConfig } from "@/lib/github/app";
import { signInstallState } from "@/lib/github/install-state";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const requestSchema = z.object({ orgId: z.string().uuid() });

export async function POST(request: Request) {
  const config = getGitHubAppConfig();
  if (!config) return NextResponse.json({ error: "GitHub App ID, slug, private key, client ID, client secret, and a 32-character state secret must be configured." }, { status: 503 });

  const body = requestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return NextResponse.json({ error: "Invalid organization." }, { status: 400 });

  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in before connecting GitHub." }, { status: 401 });
  const id = randomUUID();
  const expiresAt = Date.now() + 10 * 60 * 1000;
  const state = signInstallState({ id, orgId: body.data.orgId, userId: user.id, expiresAt }, config.stateSecret);
  try {
    await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      const [membership] = await transaction.select({ orgId: memberships.orgId }).from(memberships).where(and(eq(memberships.orgId, body.data.orgId), eq(memberships.userId, user.id))).limit(1);
      if (!membership) throw new Error("membership required");
      await transaction.insert(githubInstallStates).values({ id, orgId: body.data.orgId, userId: user.id, expiresAt: new Date(expiresAt) });
    });
  } catch {
    return NextResponse.json({ error: "Could not create a secure GitHub installation request. Check DATABASE_URL and apply the Neon migrations." }, { status: 500 });
  }

  const installUrl = new URL(`https://github.com/apps/${config.appSlug}/installations/new`);
  installUrl.searchParams.set("state", state);
  return NextResponse.json({ installUrl: installUrl.toString() });
}
