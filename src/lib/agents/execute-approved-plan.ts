import "server-only";
import { Sandbox } from "e2b";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { createGitHubApp, getGitHubAppConfig } from "@/lib/github/app";
import { filterDiscoveryPaths } from "@/lib/agents/contracts";
import { generateForAgent } from "@/lib/agents/llm-adapters";
import { getDatabase } from "@/lib/db/client";
import { approvalPhoneAllowlist, approvals, repositories, tasks } from "@/lib/db/schema";
import { sendApprovalWhatsApp } from "@/lib/twilio/approval-messages";

const PlanSchema = z.object({
  summary: z.string(),
  steps: z.array(z.string()),
  files_to_change: z.array(z.object({ path: z.string(), reason: z.string() })),
  verification_commands: z.array(z.string()),
  risks: z.array(z.string()),
  approval_summary: z.string(),
});

const ChangeSetSchema = z.object({
  changes: z.array(z.object({
    path: z.string().min(1).max(400),
    content: z.string().max(45_000),
    summary: z.string().min(1).max(500),
  })).min(1).max(12),
});

type ApprovalEvent = { approvalId: string; orgId: string; userId: string };
type RepositoryContext = { taskId: string; taskTitle: string; prompt: string; repoId: string; installationId: number; fullName: string; defaultBranch: string; plan: z.infer<typeof PlanSchema> };

function base64Text(value: string): string {
  return Buffer.from(value.replace(/\n/g, ""), "base64").toString("utf8");
}

function redact(value: string): string {
  return value
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED PRIVATE KEY]")
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{30,}|sk-[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16}|AIza[0-9A-Za-z_-]{35})\b/g, "[REDACTED TOKEN]")
    .replace(/(authorization\s*:\s*bearer\s+)[^\s"']+/gi, "$1[REDACTED]")
    .replace(/((?:api[_-]?key|client[_-]?secret|secret|password|auth[_-]?token|access[_-]?token|private[_-]?key|bearer)\s*[:=]\s*["']?)[^\s"'`,;]+/gi, "$1[REDACTED]");
}

function decodedFile(data: unknown): { content: string; sha: string } | null {
  if (typeof data !== "object" || data === null || !("type" in data) || !("content" in data) || !("sha" in data)) return null;
  if (data.type !== "file" || typeof data.content !== "string" || typeof data.sha !== "string") return null;
  return { content: base64Text(data.content), sha: data.sha };
}

function safePath(path: string): boolean {
  return path.length <= 400 && !path.startsWith("/") && !path.split("/").some((part) => part === ".." || part === ".") &&
    filterDiscoveryPaths([path]).includes(path) && /\.(?:tsx?|jsx?|json|mdx?|css|scss|html|ya?ml|toml|txt|sql|prisma|sh|py|go|rs|java|kt|swift|vue|svelte)$/i.test(path);
}

async function loadApprovedContext(payload: ApprovalEvent): Promise<RepositoryContext | null> {
  return getDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`select set_config('app.user_id', ${payload.userId}, true)`);
    const [approval] = await transaction.select({ taskId: approvals.taskId, orgId: approvals.orgId, status: approvals.status, requestedAction: approvals.requestedAction })
      .from(approvals).where(eq(approvals.id, payload.approvalId)).limit(1);
    if (!approval || approval.orgId !== payload.orgId || approval.status !== "approved") return null;
    const action = typeof approval.requestedAction === "object" && approval.requestedAction !== null ? approval.requestedAction : {};
    if (!("type" in action) || action.type !== "devbot_execute_plan" || !("plan" in action)) return null;
    const plan = PlanSchema.safeParse(action.plan);
    if (!plan.success) throw new Error("The approved DevBot plan is malformed.");

    const [task] = await transaction.select({ id: tasks.id, title: tasks.title, request: tasks.request, repositoryId: tasks.repositoryId })
      .from(tasks).where(and(eq(tasks.id, approval.taskId), eq(tasks.orgId, payload.orgId))).limit(1);
    if (!task?.repositoryId) throw new Error("The approved task no longer has a linked repository.");
    const [repository] = await transaction.select({ id: repositories.id, installationId: repositories.installationId, fullName: repositories.fullName, defaultBranch: repositories.defaultBranch })
      .from(repositories).where(and(eq(repositories.id, task.repositoryId), eq(repositories.orgId, payload.orgId))).limit(1);
    if (!repository) throw new Error("The linked repository could not be found.");
    const request = typeof task.request === "object" && task.request !== null ? task.request : {};
    const prompt = "prompt" in request && typeof request.prompt === "string" ? request.prompt : "";
    return { taskId: task.id, taskTitle: task.title, prompt, repoId: repository.id, installationId: repository.installationId, fullName: repository.fullName, defaultBranch: repository.defaultBranch, plan: plan.data };
  });
}

async function applyChangesInSandbox(baseFiles: Array<{ path: string; content: string }>, changes: z.infer<typeof ChangeSetSchema>["changes"]) {
  if (!process.env.E2B_API_KEY) throw new Error("E2B_API_KEY is not configured.");
  if (!process.env.E2B_TEMPLATE_ID) throw new Error("E2B_TEMPLATE_ID must point to a template that supports 2 vCPU and 4 GB RAM.");
  const sandbox = await Sandbox.create({
    template: process.env.E2B_TEMPLATE_ID,
    timeoutMs: 600_000,
    cpuCount: 2,
    memoryMB: 4_096,
    allowInternetAccess: false,
    envs: {},
  });
  try {
    await sandbox.commands.run("mkdir -p /workspace", { timeoutMs: 10_000 });
    await sandbox.files.write(baseFiles.map((file) => ({ path: `/workspace/${file.path}`, data: file.content })));
    const init = await sandbox.commands.run("git init && git -C /workspace config user.name 'Ignite Alpha DevBot' && git -C /workspace config user.email 'devbot@ignitealpha.online' && git -C /workspace add -A && git -C /workspace commit -m 'Baseline for isolated verification'", { cwd: "/workspace", timeoutMs: 60_000 });
    if (init.exitCode !== 0) throw new Error(`Could not prepare the isolated workspace: ${init.stderr.slice(0, 1_000)}`);
    await sandbox.files.write(changes.map((file) => ({ path: `/workspace/${file.path}`, data: file.content })));
    const diffCheck = await sandbox.commands.run("git diff --check", { cwd: "/workspace", timeoutMs: 30_000 });
    if (diffCheck.exitCode !== 0) throw new Error(`Whitespace verification failed: ${diffCheck.stderr.slice(0, 1_000)}`);
    return { command: "git diff --check", exitCode: diffCheck.exitCode, stdout: diffCheck.stdout.slice(0, 8_000), stderr: diffCheck.stderr.slice(0, 8_000), note: "Repository test scripts were not run because internet access and project secrets are disabled in the sandbox." };
  } finally {
    await sandbox.kill().catch(() => false);
  }
}

async function createPullRequest(context: RepositoryContext, changes: z.infer<typeof ChangeSetSchema>["changes"], verification: unknown) {
  const config = getGitHubAppConfig();
  if (!config) throw new Error("GitHub App credentials are not configured.");
  const app = createGitHubApp(config);
  const octokit = await app.getInstallationOctokit(context.installationId);
  const [owner, repo] = context.fullName.split("/");
  if (!owner || !repo) throw new Error("Invalid GitHub repository name.");
  const branch = `ignite-alpha/task-${context.taskId.slice(0, 12)}`;
  const defaultRef = await octokit.request("GET /repos/{owner}/{repo}/git/ref/{ref}", { owner, repo, ref: `heads/${context.defaultBranch}` });
  const baseSha = defaultRef.data.object.sha;
  const existingRef = await octokit.request("GET /repos/{owner}/{repo}/git/ref/{ref}", { owner, repo, ref: `heads/${branch}` }).catch(() => null);
  if (!existingRef) await octokit.request("POST /repos/{owner}/{repo}/git/refs", { owner, repo, ref: `refs/heads/${branch}`, sha: baseSha });
  const currentRef = existingRef ?? await octokit.request("GET /repos/{owner}/{repo}/git/ref/{ref}", { owner, repo, ref: `heads/${branch}` });
  const currentCommit = await octokit.request("GET /repos/{owner}/{repo}/git/commits/{commit_sha}", { owner, repo, commit_sha: currentRef.data.object.sha });
  const blobs = await Promise.all(changes.map(async (change) => {
    const blob = await octokit.request("POST /repos/{owner}/{repo}/git/blobs", { owner, repo, content: Buffer.from(change.content, "utf8").toString("base64"), encoding: "base64" });
    return { path: change.path, mode: "100644" as const, type: "blob" as const, sha: blob.data.sha };
  }));
  const tree = await octokit.request("POST /repos/{owner}/{repo}/git/trees", { owner, repo, base_tree: currentCommit.data.tree.sha, tree: blobs });
  const commit = await octokit.request("POST /repos/{owner}/{repo}/git/commits", { owner, repo, message: `DevBot: ${redact(context.taskTitle)}`.slice(0, 240), tree: tree.data.sha, parents: [currentRef.data.object.sha] });
  await octokit.request("PATCH /repos/{owner}/{repo}/git/refs/{ref}", { owner, repo, ref: `heads/${branch}`, sha: commit.data.sha, force: false });
  const existingPulls = await octokit.request("GET /repos/{owner}/{repo}/pulls", { owner, repo, state: "open", head: `${owner}:${branch}`, per_page: 1 });
  const pull = existingPulls.data[0] ?? (await octokit.request("POST /repos/{owner}/{repo}/pulls", {
    owner,
    repo,
    title: `DevBot: ${redact(context.taskTitle)}`.slice(0, 240),
    head: branch,
    base: context.defaultBranch,
    body: ["## DevBot summary", context.plan.summary, "", "## Verification", JSON.stringify(verification, null, 2), "", "## Requested task", redact(context.prompt)].join("\n").slice(0, 60_000),
  })).data;
  return { pullNumber: pull.number, pullUrl: pull.html_url, branch, headSha: pull.head.sha, owner, repo };
}

export async function executeApprovedPlan(payload: ApprovalEvent) {
  const context = await loadApprovedContext(payload);
  if (!context) return { ignored: true };
  const config = getGitHubAppConfig();
  if (!config) throw new Error("GitHub App credentials are not configured.");
  const app = createGitHubApp(config);
  const octokit = await app.getInstallationOctokit(context.installationId);
  const [owner, repo] = context.fullName.split("/");
  if (!owner || !repo) throw new Error("Invalid GitHub repository name.");

  const sourceFiles: Array<{ path: string; content: string; sha: string }> = [];
  const requestedPaths = [...new Set(context.plan.files_to_change.map((file) => file.path))];
  if (requestedPaths.length === 0) throw new Error("DevBot plan did not identify files to change.");
  for (const path of requestedPaths) {
    if (!safePath(path)) throw new Error(`The approved plan includes an unsafe or unsupported path: ${path}`);
  const response = await octokit.request("GET /repos/{owner}/{repo}/contents/{path}", { owner, repo, path, ref: context.defaultBranch });
    const file = decodedFile(response.data);
    if (!file) throw new Error(`Could not read planned file ${path}.`);
    if (redact(file.content) !== file.content) throw new Error(`The planned file ${path} appears to contain a credential. Remove it from the repository before DevBot edits this file.`);
    if (file.content.length > 35_000) throw new Error(`The planned file ${path} is too large for safe full-file editing. Narrow the task to smaller files.`);
    sourceFiles.push({ path, content: file.content, sha: file.sha });
  }

  const changeSet = await generateForAgent("devbot", {
    system: [
      "You are DevBot. Implement only the explicitly approved plan and only its listed repository-relative files.",
      "Return complete file contents, not diffs. Do not change secrets, credential files, lockfiles, or unrelated files.",
      "Do not add shell commands, access tokens, or network calls. Preserve existing behavior unless the task requires changing it.",
      "All changes will be reviewed in a pull request. The sandbox has no secrets and no internet access.",
    ].join(" "),
    input: JSON.stringify({ title: redact(context.taskTitle), task: redact(context.prompt), approvedPlan: context.plan, sourceFiles: sourceFiles.map(({ path, content }) => ({ path, content })) }),
    schema: ChangeSetSchema,
    maxOutputTokens: 8_000,
  });
  const allowedPaths = new Set(requestedPaths);
  const changes = changeSet.changes.map((change) => {
    if (!safePath(change.path) || !allowedPaths.has(change.path)) throw new Error(`DevBot attempted to change a file outside the approved plan: ${change.path}`);
    return change;
  });
  const originalByPath = new Map(sourceFiles.map((file) => [file.path, file.content]));
  if (!changes.some((change) => originalByPath.get(change.path) !== change.content)) throw new Error("DevBot produced no file changes.");
  const verification = await applyChangesInSandbox(sourceFiles, changes);
  const pull = await createPullRequest(context, changes, verification);

  const mergeApprovalId = await getDatabase().transaction(async (transaction) => {
    await transaction.execute(sql`select set_config('app.user_id', ${payload.userId}, true)`);
    const [pending] = await transaction.select({ id: approvals.id }).from(approvals)
      .where(and(eq(approvals.orgId, payload.orgId), eq(approvals.taskId, context.taskId), eq(approvals.status, "pending"))).limit(1);
    let approvalId = pending?.id;
    if (!approvalId) {
      const [created] = await transaction.insert(approvals).values({
        orgId: payload.orgId,
        taskId: context.taskId,
        requestedFor: payload.userId,
        requestedAction: { type: "merge_pull_request", repositoryId: context.repoId, pullNumber: pull.pullNumber, headSha: pull.headSha, branch: pull.branch, url: pull.pullUrl },
      }).returning({ id: approvals.id });
      approvalId = created.id;
    }
    await transaction.update(tasks).set({
      status: "awaiting_approval",
      result: { stage: "pull_request_ready", pullRequest: pull, verification, approvalId },
      updatedAt: new Date(),
    }).where(and(eq(tasks.id, context.taskId), eq(tasks.orgId, payload.orgId)));
    return approvalId;
  });

  if (process.env.TWILIO_CONTENT_SID && process.env.NEXT_PUBLIC_APP_URL) {
    const phones = await getDatabase().transaction(async (transaction) => {
      await transaction.execute(sql`select set_config('app.user_id', ${payload.userId}, true)`);
      return transaction.select({ phoneNumber: approvalPhoneAllowlist.phoneNumber }).from(approvalPhoneAllowlist)
        .where(and(eq(approvalPhoneAllowlist.orgId, payload.orgId), eq(approvalPhoneAllowlist.userId, payload.userId), sql`${approvalPhoneAllowlist.verifiedAt} is not null`));
    });
    for (const phone of phones) {
      await sendApprovalWhatsApp({ to: phone.phoneNumber, approvalId: mergeApprovalId, taskTitle: `Merge PR: ${redact(context.taskTitle)}` }).catch(() => undefined);
    }
  }
  return { taskId: context.taskId, status: "awaiting_approval", approvalId: mergeApprovalId, pullRequest: pull };
}
