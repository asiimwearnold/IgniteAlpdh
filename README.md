# Ignite Alpha

Ignite Alpha is a dark command center for coordinating AI agents across a connected GitHub repository. The app uses Next.js 15, TypeScript, Tailwind, Supabase, and Inngest. Long-running agent work belongs in Inngest functions; code execution belongs in a sandbox provider, never in a Next.js request process.

## Local setup

1. Install Node.js 20 or newer and the Supabase CLI.
2. Copy `.env.example` to `.env.local` and add the Supabase project URL and public anon key.
3. Run `npm install` and `npm run dev`.
4. Apply `supabase/migrations` to the target Supabase project.

The dashboard currently uses representative workspace data. Production connections and workflow handlers must be configured before enabling repository writes, model calls, or messaging.

## Security boundaries

- Every tenant-owned row has an `org_id`; authenticated access is restricted by membership RLS.
- Never send the Supabase service role key to a client. Webhook and worker writes are server-only.
- GitHub access uses a GitHub App installation, not a personal access token. Protect `main` with required pull requests and reviews.
- The local dashboard opens the GitHub install flow only when `NEXT_PUBLIC_GITHUB_APP_SLUG` is configured. Repository linking remains incomplete until the signed App setup callback is configured and bound to an authenticated organization.
- Before a merge, the server must load the approval by `approval_id`, verify its organization, task, and approved status, then call the GitHub App client.
- Twilio inbound requests must pass signature validation, be deduplicated on `MessageSid`, and match a registered sender. Business-initiated WhatsApp messages require approved templates. Baileys is not used.
- Run agent code through E2B with 2 vCPU, 4 GB RAM, a 10-minute timeout, and an explicit environment allowlist.
- Configure primary and fallback LLM providers per agent and validate every response against a schema before side effects.

## Business profile shape

The analyst stores a versioned JSON document in `business_profiles.profile` with `value_proposition`, `target_audience`, `brand_tone`, `tech_stack`, and `key_features`; confidence and source paths are stored alongside it. Repository discovery should ignore generated folders, lockfiles, and `.git`, and summarize in chunks when the repository exceeds 2,000 files.
