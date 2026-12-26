import { NextResponse, type NextRequest } from "next/server";
import { and, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDatabase } from "@/lib/db/client";
import { githubInstallStates, githubInstallations, repositories } from "@/lib/db/schema";
import { createGitHubApp, getGitHubAppConfig } from "@/lib/github/app";
import { verifyInstallState } from "@/lib/github/install-state";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const installationIdSchema = z.coerce.number().int().positive();

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const setupAction = query.get("setup_action");
  if (setupAction === "request") return NextResponse.redirect(new URL("/onboarding?github=requested", request.url));

  const config = getGitHubAppConfig();
  const installationId = installationIdSchema.safeParse(query.get("installation_id"));
  const state = query.get("state");
  if (!config || !installationId.success || !state) return NextResponse.redirect(new URL("/onboarding?github=invalid", request.url));

  const payload = verifyInstallState(state, config.stateSecret);
  if (!payload) return NextResponse.redirect(new URL("/onboarding?github=expired", request.url));

  const sessionClient = await createSupabaseServerClient();
  const { data: { user } } = await sessionClient.auth.getUser();
  if (!user || user.id !== payload.userId) return NextResponse.redirect(new URL("/login?error=github", request.url));

  let stateValid = false;
  try {
    stateValid = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      const [installState] = await transaction.select().from(githubInstallStates).where(eq(githubInstallStates.id, payload.id)).limit(1);
      return Boolean(installState && installState.orgId === payload.orgId && installState.userId === user.id && !installState.consumedAt && installState.expiresAt.getTime() > Date.now());
    });
  } catch {
    return NextResponse.redirect(new URL("/onboarding?github=failed", request.url));
  }
  if (!stateValid) {
    return NextResponse.redirect(new URL("/onboarding?github=expired", request.url));
  }

  try {
    const app = createGitHubApp(config);
    const { data: installation } = await app.octokit.request("GET /app/installations/{installation_id}", { installation_id: installationId.data });
    const account = installation.account;
    const accountLogin = account && "login" in account ? account.login : account?.slug;
    if (!accountLogin) return NextResponse.redirect(new URL("/onboarding?github=invalid", request.url));

    const installationOctokit = await app.getInstallationOctokit(installationId.data);
    const githubRepos: Array<{ id: number; full_name: string; default_branch: string | null }> = [];
    for (let page = 1; page <= 30; page += 1) {
      const { data } = await installationOctokit.request("GET /installation/repositories", { per_page: 100, page });
      githubRepos.push(...data.repositories.map((repository) => ({
        id: Number(repository.id),
        full_name: repository.full_name,
        default_branch: repository.default_branch,
      })));
      if (data.repositories.length < 100) break;
    }
    if (githubRepos.length === 0) return NextResponse.redirect(new URL("/onboarding?github=no-repositories", request.url));

    const repositoryRows = githubRepos.map((repository) => ({
      orgId: payload.orgId,
      githubRepoId: repository.id,
      fullName: repository.full_name,
      defaultBranch: repository.default_branch || "main",
      installationId: installationId.data,
    }));
    await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      const [consumedState] = await transaction.update(githubInstallStates)
        .set({ consumedAt: new Date() })
        .where(and(eq(githubInstallStates.id, payload.id), eq(githubInstallStates.userId, user.id), isNull(githubInstallStates.consumedAt), gt(githubInstallStates.expiresAt, new Date())))
        .returning({ id: githubInstallStates.id });
      if (!consumedState) throw new Error("install state already consumed or expired");

      const [existingInstallation] = await transaction.select({ orgId: githubInstallations.orgId })
        .from(githubInstallations)
        .where(eq(githubInstallations.installationId, installationId.data))
        .limit(1);
      if (existingInstallation && existingInstallation.orgId !== payload.orgId) throw new Error("GitHub installation is already linked to another workspace");
      if (existingInstallation) {
        await transaction.update(githubInstallations)
          .set({ accountLogin, grantedAt: new Date() })
          .where(eq(githubInstallations.installationId, installationId.data));
      } else {
        await transaction.insert(githubInstallations).values({
          orgId: payload.orgId,
          installationId: installationId.data,
          accountLogin,
          grantedAt: new Date(),
        });
      }
      await transaction.insert(repositories).values(repositoryRows).onConflictDoUpdate({
        target: [repositories.orgId, repositories.githubRepoId],
        set: { fullName: sql`excluded.full_name`, defaultBranch: sql`excluded.default_branch`, installationId: installationId.data },
      });
    });

    const destination = new URL("/onboarding", request.url);
    destination.searchParams.set("github", "connected");
    destination.searchParams.set("org_id", payload.orgId);
    return NextResponse.redirect(destination);
  } catch {
    return NextResponse.redirect(new URL("/onboarding?github=failed", request.url));
  }
}
