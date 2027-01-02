import { addProgress } from "@/lib/inngest/progress";
import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { createGitHubApp, getGitHubAppConfig } from "@/lib/github/app";
import { chunkDiscoveryPaths, filterDiscoveryPaths } from "@/lib/agents/contracts";
import { generateForAgent } from "@/lib/agents/llm-adapters";
import { inngest } from "@/lib/inngest/client";
import { getDatabase } from "@/lib/db/client";
import { approvalPhoneAllowlist, approvals, businessProfiles, repositories, tasks } from "@/lib/db/schema";
import { executeApprovedPlan } from "@/lib/agents/execute-approved-plan";
import { mergeApprovedPullRequest } from "@/lib/github/merge-approved-pull-request";
import { sendApprovalWhatsApp } from "@/lib/twilio/approval-messages";

type TaskCreatedEvent = {
  taskId: string;
  orgId: string;
  userId: string;
};

type ApprovalDecisionEvent = TaskCreatedEvent & { approvalId: string; decision: "approved" | "rejected" };

const DevBotPlanSchema = z.object({
  summary: z.string().min(1).max(2_000),
  steps: z.array(z.string().min(1).max(500)).min(1).max(12),
  files_to_change: z.array(z.object({
    path: z.string().min(1).max(400),
    reason: z.string().min(1).max(500),
  })).min(1).max(20),
  verification_commands: z.array(z.string().min(1).max(300)).max(12),
  risks: z.array(z.string().min(1).max(500)).max(12),
  approval_summary: z.string().min(1).max(1_000),
});

type RepoContext = {
  repoId: string;
  installationId: number;
  fullName: string;
  defaultBranch: string;
  title: string;
  prompt: string;
  profile: unknown;
};

function base64Text(value: string): string {
  return Buffer.from(value.replace(/\n/g, ""), "base64").toString("utf8");
}

function redactSensitiveText(value: string): string {
  return value
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED PRIVATE KEY]")
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16}|AIza[0-9A-Za-z_-]{35})\b/g, "[REDACTED TOKEN]")
    .replace(/(authorization\s*:\s*bearer\s+)[^\s"']+/gi, "$1[REDACTED]")
    .replace(/((?:api[_-]?key|client[_-]?secret|secret|password|auth[_-]?token|access[_-]?token|private[_-]?key|bearer)\s*[:=]\s*["']?)[^\s"'`,;]+/gi, "$1[REDACTED]");
}

function contentText(data: unknown): string | null {
  if (typeof data !== "object" || data === null || !("type" in data) || !("content" in data)) return null;
  if (data.type !== "file" || typeof data.content !== "string") return null;
  return base64Text(data.content);
}

async function buildRepositoryContext(context: RepoContext) {
  const config = getGitHubAppConfig();
  if (!config) throw new Error("GitHub App credentials are not configured.");
  const app = createGitHubApp(config);
  const octokit = await app.getInstallationOctokit(context.installationId);
  const [owner, repo] = context.fullName.split("/");
  if (!owner || !repo) throw new Error("The linked GitHub repository name is invalid.");

  const [readmeResponse, packageResponse, treeResponse] = await Promise.all([
    octokit.request("GET /repos/{owner}/{repo}/readme", { owner, repo, ref: context.defaultBranch }).catch(() => null),
    octokit.request("GET /repos/{owner}/{repo}/contents/{path}", { owner, repo, path: "package.json", ref: context.defaultBranch }).catch(() => null),
    octokit.request("GET /repos/{owner}/{repo}/git/trees/{tree_sha}", { owner, repo, tree_sha: context.defaultBranch, recursive: "true" }),
  ]);

  const readme = readmeResponse ? contentText(readmeResponse.data) : null;
  const packageJson = packageResponse ? contentText(packageResponse.data) : null;
  const filteredPaths = filterDiscoveryPaths(treeResponse.data.tree
    .filter((entry) => entry.type === "blob" && typeof entry.path === "string")
    .map((entry) => entry.path ?? ""));
  const tokenSet = new Set(context.prompt.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2));
  const rankedPaths = filteredPaths.map((path) => {
    const lower = path.toLowerCase();
    const score = [...tokenSet].reduce((total, token) => total + (lower.includes(token) ? 1 : 0), 0);
    const preferred = /(^|\/)(src|app|pages|components|lib)(\/|$)/.test(lower) ? 1 : 0;
    return { path, score: score * 4 + preferred };
  }).sort((a, b) => b.score - a.score || a.path.localeCompare(b.path));
  const sourcePaths = rankedPaths.filter(({ path }) =>
    path !== "README.md" && path !== "package.json" &&
    /\.(?:tsx?|jsx?|json|mdx?|css|scss|html|ya?ml|toml|txt|sql|prisma|sh|py|go|rs|java|kt|swift|vue|svelte)$/i.test(path),
  )
    .slice(0, 8).map(({ path }) => path);
  const sourceChunks = chunkDiscoveryPaths(sourcePaths, 8);
  const sources: Array<{ path: string; content: string }> = [];

  for (const path of sourceChunks.flat()) {
    try {
      const response = await octokit.request("GET /repos/{owner}/{repo}/contents/{path}", { owner, repo, path, ref: context.defaultBranch });
      const content = contentText(response.data);
      if (content) sources.push({ path, content: content.slice(0, 6_000) });
    } catch {
      // A file may have changed since the tree snapshot; skip it and keep the task bounded.
    }
  }

  return {
    repository: context.fullName,
    defaultBranch: context.defaultBranch,
    totalFilteredFiles: filteredPaths.length,
    filePathSample: filteredPaths.slice(0, 500),
    readme: readme ? redactSensitiveText(readme).slice(0, 12_000) : "README.md was not available.",
    packageJson: packageJson ? redactSensitiveText(packageJson).slice(0, 8_000) : "package.json was not available.",
    sources: [
      ...(packageJson ? [{ path: "package.json", content: redactSensitiveText(packageJson).slice(0, 8_000) }] : []),
      ...sources.map((source) => ({ path: source.path, content: redactSensitiveText(source.content) })),
    ],
    businessProfile: context.profile ? redactSensitiveText(JSON.stringify(context.profile)) : null,
  };
}

async function setFailed(payload: TaskCreatedEvent, reason: string) {
  await getDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`select set_config('app.user_id', ${payload.userId}, true)`);
    await transaction.update(tasks).set({
      status: "failed",
      result: { error: "agent_task_failed", message: redactSensitiveText(reason).slice(0, 1_000) },
      updatedAt: new Date(),
    }).where(and(
      eq(tasks.id, payload.taskId),
      eq(tasks.orgId, payload.orgId),
      sql`${tasks.status} in ('queued', 'running')`,
    ));
  });
}

export const processAgentTask = inngest.createFunction(
  {
    id: "ignite-process-agent-task",
    triggers: [{ event: "ignite/task.created" }],
    retries: 2,
    onFailure: async ({ event, error }) => {
      const payload = event.data.event.data as TaskCreatedEvent;
      await setFailed(payload, error.message || "The agent task exhausted its retries.");
    },
  },
  async ({ event, step }) => {
    const payload = event.data as TaskCreatedEvent;
    const task = await step.run("load-task", async () => getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${payload.userId}, true)`);
      const [item] = await transaction.select({
        id: tasks.id,
        agent: tasks.agent,
        status: tasks.status,
        title: tasks.title,
        request: tasks.request,
        repositoryId: tasks.repositoryId,
      }).from(tasks).where(and(eq(tasks.id, payload.taskId), eq(tasks.orgId, payload.orgId))).limit(1);
      return item ?? null;
    }));

    if (!task || task.status !== "queued") return { ignored: true };

    const context = await step.run("mark-running-and-load-repository", async () => getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${payload.userId}, true)`);
      const [repo] = task.repositoryId ? await transaction.select({
        id: repositories.id,
        installationId: repositories.installationId,
        fullName: repositories.fullName,
        defaultBranch: repositories.defaultBranch,
      }).from(repositories).where(and(eq(repositories.id, task.repositoryId), eq(repositories.orgId, payload.orgId))).limit(1) : [];
      if (!repo) throw new Error("DevBot requires a repository linked to this workspace.");
      const [profile] = await transaction.select({ profile: businessProfiles.profile })
        .from(businessProfiles)
        .where(and(eq(businessProfiles.orgId, payload.orgId), eq(businessProfiles.repositoryId, repo.id)))
        .limit(1);
      const request = typeof task.request === "object" && task.request !== null ? task.request : {};
      const prompt = "prompt" in request && typeof request.prompt === "string" ? request.prompt : "";
      if (task.agent !== "devbot") throw new Error(`The ${task.agent} runtime has not been implemented yet.`);
      if (!prompt) throw new Error("The task prompt is missing.");
      await transaction.update(tasks).set({ status: "running", updatedAt: new Date() })
        .where(and(eq(tasks.id, task.id), eq(tasks.orgId, payload.orgId), eq(tasks.status, "queued")));
      return {
        repoId: repo.id,
        installationId: repo.installationId,
        fullName: repo.fullName,
        defaultBranch: repo.defaultBranch,
        title: task.title,
        prompt,
        profile: profile?.profile ?? null,
      } satisfies RepoContext;
    }));

    await step.run("note-read", () => addProgress(payload, "Reading the repository"));
    const repositoryContext = await step.run("analyze-repository", () => buildRepositoryContext(context));
    await step.run("note-plan", () => addProgress(payload, "Writing the plan"));
    const plan = await step.run("plan-task-with-devbot", () => generateForAgent("devbot", {
      system: [
        "You are DevBot, a senior software engineer planning a narrowly scoped repository change.",
        "Use only the supplied repository evidence. Do not claim to have changed or tested files.",
        "Return a concrete, minimal implementation plan with exact repository-relative paths chosen only from the supplied source file list and verification commands.",
        "Flag uncertainty and risks. Do not include secrets or request access to secrets.",
      ].join(" "),
      input: JSON.stringify({ title: redactSensitiveText(context.title), task: redactSensitiveText(context.prompt), repository: repositoryContext }),
      schema: DevBotPlanSchema,
      maxOutputTokens: 4_000,
    }));
    const inspectedPaths = new Set(repositoryContext.sources.map((source) => source.path));
    if (plan.files_to_change.some((file) => !inspectedPaths.has(file.path))) {
      throw new Error("DevBot proposed a file that was not included in the bounded repository context. Narrow the task and retry.");
    }

    const approvalId = await step.run("save-plan-and-request-approval", async () => getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${payload.userId}, true)`);
      const [existingApproval] = await transaction.select({ id: approvals.id })
        .from(approvals)
        .where(and(eq(approvals.orgId, payload.orgId), eq(approvals.taskId, task.id), eq(approvals.status, "pending")))
        .limit(1);
      if (existingApproval) return existingApproval.id;
      const [createdApproval] = await transaction.insert(approvals).values({
          orgId: payload.orgId,
          taskId: task.id,
          requestedFor: payload.userId,
          requestedAction: { type: "devbot_execute_plan", plan },
        }).returning({ id: approvals.id });
      await transaction.update(tasks).set({
        status: "awaiting_approval",
        result: { stage: "plan_ready", plan },
        updatedAt: new Date(),
      }).where(and(eq(tasks.id, task.id), eq(tasks.orgId, payload.orgId), eq(tasks.status, "running")));
      return createdApproval.id;
    }));

    await step.run("note-ready", () => addProgress(payload, "Plan ready for your approval"));
    await step.run("notify-approved-reviewers", async () => {
      if (!process.env.TWILIO_CONTENT_SID || !process.env.NEXT_PUBLIC_APP_URL) return { sent: false, reason: "Twilio template messaging is not configured." };
      const phones = await getDatabase().transaction(async (transaction) => {
        await transaction.execute(sql`select set_config('app.user_id', ${payload.userId}, true)`);
        return transaction.select({ phoneNumber: approvalPhoneAllowlist.phoneNumber }).from(approvalPhoneAllowlist)
          .where(and(eq(approvalPhoneAllowlist.orgId, payload.orgId), eq(approvalPhoneAllowlist.userId, payload.userId), sql`${approvalPhoneAllowlist.verifiedAt} is not null`));
      });
      const delivery: Array<{ sent: boolean; reason?: string }> = [];
      for (const phone of phones) {
        try {
          delivery.push(await sendApprovalWhatsApp({ to: phone.phoneNumber, approvalId, taskTitle: redactSensitiveText(context.title) }));
        } catch {
          delivery.push({ sent: false, reason: "Twilio could not send the approval template." });
        }
      }
      return { attempted: phones.length, delivery };
    });

    return { taskId: task.id, status: "awaiting_approval", approvalId, plan };
  },
);

export const processApprovalDecision = inngest.createFunction(
  {
    id: "ignite-process-approval-decision",
    triggers: [{ event: "ignite/approval.decided" }],
    retries: 2,
    onFailure: async ({ event, error }) => {
      const payload = event.data.event.data as ApprovalDecisionEvent;
      const failure = await getDatabase().transaction(async (transaction) => {
        await transaction.execute(sql`select set_config('app.user_id', ${payload.userId}, true)`);
        const [approval] = await transaction.select({ taskId: approvals.taskId, orgId: approvals.orgId })
          .from(approvals).where(eq(approvals.id, payload.approvalId)).limit(1);
        if (!approval || approval.orgId !== payload.orgId) return null;
        await transaction.update(tasks).set({
          status: "failed",
          result: { stage: "approval_action_failed", message: redactSensitiveText(error.message).slice(0, 1_000) },
          updatedAt: new Date(),
        }).where(and(eq(tasks.id, approval.taskId), eq(tasks.orgId, payload.orgId)));
        return approval.taskId;
      });
      return failure;
    },
  },
  async ({ event, step }) => {
    const payload = event.data as ApprovalDecisionEvent;
    const approval = await step.run("load-decided-approval", async () => getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${payload.userId}, true)`);
      const [item] = await transaction.select({ taskId: approvals.taskId, orgId: approvals.orgId, status: approvals.status, requestedAction: approvals.requestedAction })
        .from(approvals).where(eq(approvals.id, payload.approvalId)).limit(1);
      return item?.orgId === payload.orgId ? item : null;
    }));
    if (!approval || approval.status !== payload.decision) return { ignored: true };

    const action = typeof approval.requestedAction === "object" && approval.requestedAction !== null ? approval.requestedAction : {};
    if (payload.decision === "rejected") {
      await step.run("record-rejection", async () => getDatabase().transaction(async (transaction) => {
        await transaction.execute(sql`select set_config('app.user_id', ${payload.userId}, true)`);
        await transaction.update(tasks).set({ status: "failed", result: { stage: "rejected", approvalId: payload.approvalId }, updatedAt: new Date() })
          .where(and(eq(tasks.id, approval.taskId), eq(tasks.orgId, payload.orgId)));
      }));
      return { taskId: approval.taskId, status: "rejected" };
    }

    if ("type" in action && action.type === "devbot_execute_plan") {
      await step.run("note-execute", () => addProgress({ ...payload, taskId: approval.taskId }, "Plan approved. Making and checking the changes"));
      return step.run("execute-approved-devbot-plan", () => executeApprovedPlan(payload));
    }
    if ("type" in action && action.type === "merge_pull_request") {
      return step.run("merge-approved-pull-request", () => mergeApprovedPullRequest(payload));
    }
    throw new Error("Unsupported approved action type.");
  },
);
