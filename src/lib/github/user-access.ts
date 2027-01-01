import "server-only";

type Repository = { id: number; full_name: string; default_branch: string | null };

/**
 * Returns the repositories in an installation that the signed-in GitHub user can access.
 * The installation_id in the callback URL is untrusted; GitHub refuses this request
 * if the user has no access to that installation.
 */
export async function listUserInstallationRepositories(
  config: { clientId: string; clientSecret: string },
  code: string,
  installationId: number,
): Promise<Repository[]> {
  const tokenResponse = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ client_id: config.clientId, client_secret: config.clientSecret, code }),
    cache: "no-store",
  });
  const { access_token: token } = (await tokenResponse.json()) as { access_token?: string };
  if (!token) throw new Error("GitHub user authorization failed");

  const repositories: Repository[] = [];
  for (let page = 1; page <= 30; page += 1) {
    const response = await fetch(
      `https://api.github.com/user/installations/${installationId}/repositories?per_page=100&page=${page}`,
      { headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` }, cache: "no-store" },
    );
    if (!response.ok) throw new Error("GitHub user cannot access this installation");
    const data = (await response.json()) as { repositories: Repository[] };
    repositories.push(...data.repositories);
    if (data.repositories.length < 100) break;
  }
  return repositories;
}
