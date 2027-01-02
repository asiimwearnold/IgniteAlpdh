import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { getDatabase } from "@/lib/db/client";
import { githubInstallStates, githubInstallations, repositories } from "@/lib/db/schema";
import { createGitHubApp, getGitHubAppConfig } from "@/lib/github/app";
import { verifyInstallState } from "@/lib/github/install-state";
import { exchangeUserCode, findUserInstallation, listUserInstallationRepositories } from "@/lib/github/user-access";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const installationIdSchema = z.coerce.number().int().positive();

// Logs the reason only; never the code, tokens or query string.
function logSetupError(step: string, error: unknown) {
  const { message, status, cause } = error as { message?: string; status?: number; cause?: { message?: string; code?: string } };
  console.error(`[github setup] failed while ${step}:`, { message: message?.split("\nparams:")[0], status, cause: cause?.message, code: cause?.code });
}

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams;
  const setupAction = query.get("setup_action");
  if (setupAction === "request") return NextResponse.redirect(new URL("/onboarding?github=requested", request.url));

  const config = getGitHubAppConfig();
  const installationId = installationIdSchema.safeParse(query.get("installation_id"));
  const state = query.get("state");
  const code = query.get("code");
  if (!config || !state || !code) return NextResponse.redirect(new URL("/onboarding?github=invalid", request.url));

  const payload = verifyInstallState(state, config.stateSecret);
  if (!payload) return NextResponse.redirect(new URL("/onboarding?github=expired", request.url));

  const sessionClient = await createSupabaseServerClient();
  const { data: { user } } = await sessionClient.auth.getUser();
  if (!user) {
    // No session on this host: sign in, then return here to finish the same connection.
    console.error(`[github setup] no signed-in session on host ${request.headers.get("host")}`);
    const login = new URL("/login", request.url);
    login.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(login);
  }
  if (user.id !== payload.userId) {
    console.error("[github setup] signed in as a different account from the one that started the connection");
    return NextResponse.redirect(new URL("/login?error=github", request.url));
  }

  let stateValid = false;
  let alreadyDone = false;
  try {
    stateValid = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
      const [installState] = await transaction.select().from(githubInstallStates).where(eq(githubInstallStates.id, payload.id)).limit(1);
      if (!installState || installState.orgId !== payload.orgId || installState.userId !== user.id) return false;
      // A reload of a callback that already worked is not an error.
      if (installState.consumedAt) { alreadyDone = true; return false; }
      return installState.expiresAt.getTime() > Date.now();
    });
  } catch (error) {
    logSetupError("checking the install state", error);
    return NextResponse.redirect(new URL("/onboarding?github=failed", request.url));
  }
  if (alreadyDone) return NextResponse.redirect(new URL(`/onboarding?github=connected&org_id=${payload.orgId}`, request.url));
  if (!stateValid) {
    console.error("[github setup] connection link is no longer valid; start again from /onboarding");
    return NextResponse.redirect(new URL("/onboarding?github=expired", request.url));
  }

  try {
    // A refresh has no installation_id, so use the one already linked to this workspace.
    let targetId = installationId.success ? installationId.data : undefined;
    if (!targetId) {
      const [linked] = await getDatabase().transaction(async (transaction) => {
        await transaction.execute(sql`select set_config('app.user_id', ${user.id}, true)`);
        return transaction.select({ installationId: githubInstallations.installationId }).from(githubInstallations)
          .where(eq(githubInstallations.orgId, payload.orgId)).orderBy(desc(githubInstallations.grantedAt)).limit(1);
      });
      targetId = linked?.installationId;
    }
    const userToken = await exchangeUserCode(config, code);
    targetId ??= await findUserInstallation(userToken);
    if (!targetId) return NextResponse.redirect(new URL("/onboarding?github=not-installed", request.url));
    const app = createGitHubApp(config);
    const { data: installation } = await app.octokit.request("GET /app/installations/{installation_id}", { installation_id: targetId });
    const account = installation.account;
    const accountLogin = account && "login" in account ? account.login : account?.slug;
    if (!accountLogin) return NextResponse.redirect(new URL("/onboarding?github=invalid", request.url));

    const githubRepos = await listUserInstallationRepositories(userToken, targetId);
    if (githubRepos.length === 0) return NextResponse.redirect(new URL("/onboarding?github=no-repositories", request.url));

    const repositoryRows = githubRepos.map((repository) => ({
      orgId: payload.orgId,
      githubRepoId: repository.id,
      fullName: repository.full_name,
      defaultBranch: repository.default_branch || "main",
      installationId: targetId,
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
        .where(eq(githubInstallations.installationId, targetId))
        .limit(1);
      if (existingInstallation && existingInstallation.orgId !== payload.orgId) throw new Error("GitHub installation is already linked to another workspace");
      if (existingInstallation) {
        await transaction.update(githubInstallations)
          .set({ accountLogin, grantedAt: new Date() })
          .where(eq(githubInstallations.installationId, targetId));
      } else {
        await transaction.insert(githubInstallations).values({
          orgId: payload.orgId,
          installationId: targetId,
          accountLogin,
          grantedAt: new Date(),
        });
      }
      await transaction.insert(repositories).values(repositoryRows).onConflictDoUpdate({
        target: [repositories.orgId, repositories.githubRepoId],
        set: { fullName: sql`excluded.full_name`, defaultBranch: sql`excluded.default_branch`, installationId: targetId },
      });
    });

    const destination = new URL("/onboarding", request.url);
    destination.searchParams.set("github", "connected");
    destination.searchParams.set("org_id", payload.orgId);
    return NextResponse.redirect(destination);
  } catch (error) {
    logSetupError("linking repositories", error);
    return NextResponse.redirect(new URL("/onboarding?github=failed", request.url));
  }
}
