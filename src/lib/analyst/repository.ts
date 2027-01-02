import "server-only";
import { filterDiscoveryPaths } from "@/lib/agents/contracts";
import { createGitHubApp, getGitHubAppConfig } from "@/lib/github/app";

const SECRET = /(^|\/)(\.env(?!\.example)[^/]*|[^/]*(secret|credential)[^/]*|[^/]*\.(pem|key|p12))$/i;
const USEFUL = /(^|\/)(readme[^/]*|package\.json|pyproject\.toml|requirements\.txt|architecture[^/]*\.md|(page|layout)\.(tsx|jsx)|schema\.(ts|prisma|sql))$/i;
const MAX_FILES = 25;
const MAX_FILE_CHARS = 8_000;
const MAX_TOTAL_CHARS = 60_000;

/** Reads a small, bounded set of descriptive files using a read-only token for this one repository. */
export async function readRepository(repo: { fullName: string; branch: string; githubRepoId: number; installationId: number }) {
  const config = getGitHubAppConfig();
  if (!config) throw new Error("GitHub App is not configured");
  const app = createGitHubApp(config);
  const { data: access } = await app.octokit.request("POST /app/installations/{installation_id}/access_tokens", {
    installation_id: repo.installationId,
    repository_ids: [repo.githubRepoId],
    permissions: { contents: "read" },
  });
  const headers = { authorization: `token ${access.token}` };
  const [owner, name] = repo.fullName.split("/");
  const { data: tree } = await app.octokit.request("GET /repos/{owner}/{repo}/git/trees/{tree_sha}", {
    owner, repo: name, tree_sha: repo.branch, recursive: "1", headers,
  });

  const blobs = new Map(tree.tree.filter((item) => item.type === "blob" && item.path && (item.size ?? 0) < 100_000).map((item) => [item.path!, item.sha!]));
  const paths = filterDiscoveryPaths([...blobs.keys()]).filter((path) => !SECRET.test(path));
  // Shallow files first, so the root README and manifest are always read.
  const selected = paths.filter((path) => USEFUL.test(path)).sort((a, b) => a.split("/").length - b.split("/").length).slice(0, MAX_FILES);

  const files: { path: string; text: string }[] = [];
  let total = 0;
  for (const path of selected) {
    if (total >= MAX_TOTAL_CHARS) break;
    const { data } = await app.octokit.request("GET /repos/{owner}/{repo}/git/blobs/{file_sha}", { owner, repo: name, file_sha: blobs.get(path)!, headers });
    const text = Buffer.from(data.content, "base64").toString("utf8").slice(0, Math.min(MAX_FILE_CHARS, MAX_TOTAL_CHARS - total));
    total += text.length;
    files.push({ path, text });
  }
  if (files.length === 0) throw new Error("No README, manifest or page files were found to analyse");
  return { files, paths: paths.slice(0, 400) };
}
