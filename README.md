# Ignite Alpha

Ignite Alpha is a dark command center for coordinating AI agents across a connected GitHub repository. The app uses Next.js 15, TypeScript, Tailwind, Neon Postgres, Supabase Auth, and Inngest. Long-running agent work belongs in Inngest functions; code execution belongs in a sandbox provider, never in a Next.js request process.

## Local setup

1. Install Node.js 20 or newer.
2. Copy `.env.example` to `.env.local` and add the Neon `DATABASE_URL` plus the Supabase Auth project URL and anon key.
3. Run `npm install` and `npm run dev`.
4. Apply `db/migrations` to Neon as the database owner. Then run the app with a dedicated database role that does not have `BYPASSRLS`.

The dashboard still contains representative activity and metrics. The account and GitHub installation paths use the Neon schema and RLS; other dashboard data should not be treated as live yet.

## Account and GitHub connection setup

The account flow uses Supabase Auth for email magic links and Neon for application data. Supabase creates the account on first sign-in when email sign-ups are enabled; the email is sent by the SMTP provider configured in Supabase Auth, not by this Next.js server. In Supabase, set the Site URL to the app origin and add `http://localhost:3000/auth/callback` to the allowed redirect URLs. Configure production SMTP before inviting real users.

For Neon, `DATABASE_URL` must be a PostgreSQL connection string, not a Neon API key. Create a dedicated read/write database role without `BYPASSRLS` and use its pooled connection string for the app. Apply SQL migrations as the Neon database owner, then grant the app role `USAGE` on `public` and `SELECT, INSERT, UPDATE, DELETE` on the application tables. Each server transaction sets `app.user_id` only after Supabase Auth verifies the session; forced RLS then scopes all tenant reads and writes. Never use the owner/admin connection string as the app's runtime URL or send it to a browser.

For GitHub, create a GitHub App and enable "Request user authorization (OAuth) during installation", add `GITHUB_APP_CLIENT_ID` and `GITHUB_APP_CLIENT_SECRET` to `.env.local`, and set its callback URL to `http://localhost:3000/api/github/setup` for local development and the matching HTTPS URL in production. Grant only `contents:write`, `pull_requests:write`, and `metadata:read`. Fill `GITHUB_APP_ID`, `NEXT_PUBLIC_GITHUB_APP_SLUG`, and `GITHUB_APP_PRIVATE_KEY` in `.env.local`; `GITHUB_APP_STATE_SECRET` is generated when this workspace's local env file is created. The installation route signs a short-lived, one-use state tied to the authenticated user and organization, then imports only repositories granted on GitHub's installation screen. If the installer is not an organization owner, GitHub may send an approval request to an owner; this app does not silently bypass that approval.

Do not commit `.env.local` or share the database URL/private key in chat. The checked-in `.env.example` contains names only.

## Security boundaries

- Every tenant-owned row has an `org_id`; authenticated access is restricted by Neon RLS using a transaction-scoped user identity.
- Keep the Neon connection string server-only. Database writes run in Node server routes after Supabase Auth verifies the user.
- GitHub access uses a GitHub App installation, not a personal access token. Protect `main` with required pull requests and reviews.
- The local dashboard opens the GitHub install flow only when `NEXT_PUBLIC_GITHUB_APP_SLUG` is configured. The signed Setup callback binds the GitHub installation to the authenticated organization before importing repositories.
- Before a merge, the server must load the approval by `approval_id`, verify its organization, task, and approved status, then call the GitHub App client.
- Twilio inbound requests must pass signature validation, be deduplicated on `MessageSid`, and match a registered sender. Business-initiated WhatsApp messages require approved templates. Baileys is not used.
- Run agent code through E2B with 2 vCPU, 4 GB RAM, a 10-minute timeout, and an explicit environment allowlist.
- Configure primary and fallback LLM providers per agent and validate every response against a schema before side effects.
- Neon does not provide Supabase Realtime. The dashboard needs an explicit SSE or polling transport for live task updates; RLS remains enforced by the server-side Neon transaction.

## Business profile shape

The analyst stores a versioned JSON document in `business_profiles.profile` with `value_proposition`, `target_audience`, `brand_tone`, `tech_stack`, and `key_features`; confidence and source paths are stored alongside it. Repository discovery should ignore generated folders, lockfiles, and `.git`, and summarize in chunks when the repository exceeds 2,000 files.
