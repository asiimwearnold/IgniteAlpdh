import "server-only";

type Repository = { id: number; full_name: string; default_branch: string | null };

export async function exchangeUserCode(config: { clientId: string; clientSecret: string }, code: string) {
  const response = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json" },
    body: JSON.stringify({ client_id: config.clientId, client_secret: config.clientSecret, code }),
    cache: "no-store",
  });
  const data = (await response.json()) as { access_token?: string; error?: string };
  if (!data.access_token) throw new Error(`GitHub user authorization failed: ${data.error ?? response.status}`);
  return data.access_token;
}

async function get<T>(token: string, path: string): Promise<T> {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: { accept: "application/vnd.github+json", authorization: `Bearer ${token}` }, cache: "no-store",
  });
  if (!response.ok) throw new Error(`GitHub user cannot access this resource (${response.status})`);
  return (await response.json()) as T;
}

/** The first installation of this app that the signed-in GitHub user can access. */
export async function findUserInstallation(token: string) {
  const data = await get<{ installations: { id: number }[] }>(token, "/user/installations");
  return data.installations[0]?.id;
}

/** GitHub only returns repositories this user can access, so a forged installation_id is refused. */
export async function listUserInstallationRepositories(token: string, installationId: number) {
  const repositories: Repository[] = [];
  for (let page = 1; page <= 30; page += 1) {
    const data = await get<{ repositories: Repository[] }>(token, `/user/installations/${installationId}/repositories?per_page=100&page=${page}`);
    repositories.push(...data.repositories);
    if (data.repositories.length < 100) break;
  }
  return repositories;
}
