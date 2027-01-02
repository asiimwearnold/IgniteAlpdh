// End-to-end test of the GitHub connection flow. Needs `npm run build` and TEST_DATABASE_URL
// (an app role without BYPASSRLS, on an empty migrated database with SSL).
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { generateKeyPairSync, randomUUID } from "node:crypto";

const user = { id: randomUUID(), aud: "authenticated", email: "test@example.com" };
const mock = createServer((req, res) => {
  const path = req.url.split("?")[0];
  const send = (body, status = 200) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  if (path === "/auth/v1/user") return send(user);
  if (path === "/github/login/oauth/access_token") return send({ access_token: "user-token" });
  if (path === "/github/user/installations") return send({ installations: [{ id: 77 }] });
  if (path === "/github/app/installations/77") return send({ id: 77, account: { login: "octo" } });
  if (path === "/github/user/installations/77/repositories") return send({ repositories: [{ id: 5, full_name: "octo/app", default_branch: "main" }] });
  if (path.startsWith("/e/")) return send({ ids: ["1"], status: 200 });
  send({ message: "not found" }, 404);
}).listen(4010);

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs1", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const app = spawn("npx", ["next", "start", "-p", "3200"], {
  stdio: ["ignore", "inherit", "inherit"], detached: true,
  env: { ...process.env, NODE_OPTIONS: `--require ${process.cwd()}/tests/e2e/mock.cjs`, DATABASE_URL: process.env.TEST_DATABASE_URL,
    GITHUB_APP_ID: "1", NEXT_PUBLIC_GITHUB_APP_SLUG: "test-app", GITHUB_APP_PRIVATE_KEY: privateKey.replace(/\n/g, "\\n"),
    GITHUB_APP_STATE_SECRET: "s".repeat(40), GITHUB_APP_CLIENT_ID: "cid", GITHUB_APP_CLIENT_SECRET: "secret", INNGEST_EVENT_KEY: "test", INNGEST_BASE_URL: "http://127.0.0.1:4010", INNGEST_DEV: "0" },
});

const session = { access_token: "a.b.c", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user };
const ref = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname.split(".")[0];
const cookie = `sb-${ref}-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
const call = (path, body, signedIn = true) => fetch(`http://localhost:3200${path}`, {
  method: body ? "POST" : "GET", redirect: "manual",
  headers: { "content-type": "application/json", ...(signedIn ? { cookie } : {}) }, body: body && JSON.stringify(body),
});
let failures = 0;
const check = (name, actual, expected) => {
  const ok = String(actual).includes(expected);
  if (!ok) failures += 1;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : ` (got ${actual})`}`);
};
const go = async (path, signedIn) => (await call(path, undefined, signedIn)).headers.get("location") ?? "no redirect";

try {
  for (let i = 0; i < 60; i += 1) { try { await fetch("http://localhost:3200/login"); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
  const { orgId } = await (await call("/api/onboarding", { organizationName: "Test" })).json();
  const { installUrl } = await (await call("/api/github/install", { orgId })).json();
  const state = new URL(installUrl).searchParams.get("state");
  const callback = `/api/github/setup?code=abc&installation_id=77&setup_action=install&state=${state}`;

  check("signed-out callback resumes after login", await go(callback, false), "next=%2Fapi%2Fgithub%2Fsetup");
  check("callback without code is rejected", await go(`/api/github/setup?installation_id=77&state=${state}`), "github=invalid");
  check("tampered state is rejected", await go(`${callback}x`), "github=expired");
  const auth = await (await call("/api/github/sync", {})).json();
  check("already-installed app connects", await go(`/api/github/setup?code=ghi&state=${new URL(auth.url).searchParams.get("state")}`), "github=connected");
  check("connection succeeds", await go(callback), "github=connected");
  const dashboard = await (await call("/api/dashboard")).json();
  check("dashboard lists the repository", JSON.stringify(dashboard.repositories), "octo/app");
  check("reloading the callback still shows connected", await go(callback), "github=connected");
  for (const agent of ["devbot", "business_analyst"]) {
    const created = await call("/api/tasks", { orgId, repositoryId: dashboard.repositories[0].id, agent, title: "test task", prompt: "do the thing" });
    check(`${agent} task is created`, `${created.status} ${await created.text()}`, "202");
  }
  const { url } = await (await call("/api/github/sync", {})).json();
  check("refresh succeeds", await go(`/api/github/setup?code=def&state=${new URL(url ?? "http://x/?state=none").searchParams.get("state")}`), "github=connected");
} finally {
  process.kill(-app.pid);
  mock.close();
}
process.exitCode = failures ? 1 : 0;
