import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { getDatabase } from "@/lib/db/client";
import { approvals, memberships, repositories, tasks } from "@/lib/db/schema";
import { createGitHubApp, getGitHubAppConfig } from "@/lib/github/app";

const mergeActionSchema = z.object({
  type: z.literal("merge_pull_request"),
  repositoryId: z.string().uuid(),
  pullNumber: z.number().int().positive(),
  headSha: z.string().regex(/^[a-f0-9]{40}$/i),
  branch: z.string().min(1).max(250),
  url: z.string().url(),
});

export async function mergeApprovedPullRequest(input: { approvalId: string; orgId: string; userId: string }) {
  const approvedAction = await getDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`select set_config('app.user_id', ${input.userId}, true)`);
    const [membership] = await transaction.select({ role: memberships.role }).from(memberships)
      .where(and(eq(memberships.orgId, input.orgId), eq(memberships.userId, input.userId))).limit(1);
    if (!membership) throw new Error("A workspace member must approve this merge.");
    const [approval] = await transaction.select({ taskId: approvals.taskId, orgId: approvals.orgId, status: approvals.status, requestedAction: approvals.requestedAction })
      .from(approvals).where(eq(approvals.id, input.approvalId)).limit(1);
    if (!approval || approval.orgId !== input.orgId || approval.status !== "approved") throw new Error("A matching approved approval row is required before merging.");
    const action = mergeActionSchema.safeParse(approval.requestedAction);
    if (!action.success) throw new Error("The approved action is not a pull request merge.");
    const [repository] = await transaction.select({ fullName: repositories.fullName, installationId: repositories.installationId, defaultBranch: repositories.defaultBranch })
      .from(repositories).where(and(eq(repositories.id, action.data.repositoryId), eq(repositories.orgId, input.orgId))).limit(1);
    if (!repository) throw new Error("The pull request repository is not linked to this workspace.");
    const [task] = await transaction.select({ id: tasks.id }).from(tasks)
      .where(and(eq(tasks.id, approval.taskId), eq(tasks.orgId, input.orgId))).limit(1);
    if (!task) throw new Error("The approved task no longer exists.");
    return { action: action.data, repository, taskId: task.id };
  });

  const config = getGitHubAppConfig();
  if (!config) throw new Error("GitHub App credentials are not configured.");
  const app = createGitHubApp(config);
  const octokit = await app.getInstallationOctokit(approvedAction.repository.installationId);
  const [owner, repo] = approvedAction.repository.fullName.split("/");
  if (!owner || !repo) throw new Error("Invalid linked repository name.");

  const pull = await octokit.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", { owner, repo, pull_number: approvedAction.action.pullNumber });
  if (pull.data.base.ref !== approvedAction.repository.defaultBranch || pull.data.head.ref !== approvedAction.action.branch) {
    throw new Error("Pull request base or branch does not match the approved action.");
  }
  if (pull.data.head.sha !== approvedAction.action.headSha) throw new Error("The pull request changed after approval. Request a new approval for the current commit.");
  if (pull.data.merged) return { merged: true, pullUrl: pull.data.html_url };

  const merge = await octokit.request("PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge", {
    owner,
    repo,
    pull_number: approvedAction.action.pullNumber,
    sha: approvedAction.action.headSha,
    merge_method: "squash",
  });
  await getDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`select set_config('app.user_id', ${input.userId}, true)`);
    await transaction.update(tasks).set({
      status: "completed",
      result: { stage: "merged", pullRequest: approvedAction.action.url, mergeSha: merge.data.sha },
      updatedAt: new Date(),
    }).where(and(eq(tasks.id, approvedAction.taskId), eq(tasks.orgId, input.orgId)));
  });
  return { merged: true, pullUrl: approvedAction.action.url, mergeSha: merge.data.sha };
}
