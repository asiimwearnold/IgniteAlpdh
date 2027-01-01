import "server-only";
import { App } from "@octokit/app";
import { z } from "zod";

const appEnvSchema = z.object({
  appId: z.string().regex(/^\d+$/),
  appSlug: z.string().regex(/^[a-zA-Z0-9-]+$/),
  privateKey: z.string().min(1),
  stateSecret: z.string().min(32),
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
});

export function getGitHubAppConfig() {
  const parsed = appEnvSchema.safeParse({
    appId: process.env.GITHUB_APP_ID,
    appSlug: process.env.NEXT_PUBLIC_GITHUB_APP_SLUG,
    privateKey: process.env.GITHUB_APP_PRIVATE_KEY?.replace(/\\n/g, "\n"),
    stateSecret: process.env.GITHUB_APP_STATE_SECRET,
    clientId: process.env.GITHUB_APP_CLIENT_ID,
    clientSecret: process.env.GITHUB_APP_CLIENT_SECRET,
  });
  if (!parsed.success) return null;
  return parsed.data;
}

export function createGitHubApp(config: NonNullable<ReturnType<typeof getGitHubAppConfig>>) {
  return new App({ appId: Number(config.appId), privateKey: config.privateKey });
}
