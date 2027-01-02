# Ignite Alpha architecture review

## Target system

```mermaid
flowchart LR
  B[Browser] -->|magic-link session| A[Supabase Auth]
  B --> N[Next.js App Router]
  N -->|verified user id + RLS transaction| S[(Neon Postgres)]
  N -->|signed event| I[Inngest]
  I -->|durable task writes| S
  I --> G[GitHub App]
  I --> L[LLM adapters]
  I --> E[SandboxProvider / E2B]
  I --> T[Twilio WhatsApp]
  T -->|signed webhook| N
  G -->|signed webhook| N
```

Next.js handles authenticated UI, short requests, and webhook ingress. Supabase Auth sends magic links and verifies user identity; Neon Postgres stores all application data. Each database transaction sets a user id only after server-side Supabase Auth verification, and forced Postgres RLS checks organization membership. Inngest owns durable orchestration and retries. E2B owns all repository code execution. No AI call, clone, build, or test command runs inside a Next.js request. Neon does not supply a Realtime service, so task updates need an explicit SSE or polling transport.

## Important decisions

- **Tenant integrity is enforced twice.** Neon RLS checks the transaction-scoped authenticated user, and composite foreign keys keep a task, approval, profile, and repository in the same organization.
- **Organization bootstrap is atomic.** The onboarding route writes the organization and owner membership in one Neon transaction, avoiding an inaccessible tenant.
- **Database credentials stay on the server.** The browser never receives `DATABASE_URL`. Server routes verify Supabase Auth, then use a dedicated Neon role without `BYPASSRLS` and set `app.user_id` within each transaction.
- **Approval is a durable capability.** Store the exact action in an approval row. A merge handler must require both the requested `approval_id` and `status = 'approved'`, verify org/task/repository identity, and only then call the GitHub App. Never trust a WhatsApp body or callback URL as approval on its own.
- **Approval decisions cannot mutate the action.** Browser clients have no direct update grant on approvals. `decide_approval` locks a pending row, verifies membership and expiry, and only writes the decision fields.
- **External work is idempotent.** Give each task a stable idempotency key, use Inngest event IDs, and keep a unique `MessageSid` inbox record. Webhook signature verification happens before parsing side effects; sender allowlisting happens before approval actions.
- **Profiles are evidence-backed.** Keep structured claims, confidence, source paths, and a version. Discovery filters generated directories before reading files and summarizes bounded chunks for repositories over 2,000 files.
- **Models are adapters, not business logic.** Validate structured output with a schema and route primary-to-fallback on provider errors. Keep context-token budget separate from output-token limits and enforce per-agent budgets before calling providers.

## Review findings and current state

### Fixed in this pass

1. Cross-organization references could be created by service-role code because foreign keys checked IDs but not matching `org_id`. The follow-up migration adds composite tenant foreign keys.
2. There was no supported first-organization path. The onboarding route now creates an organization and owner membership atomically in Neon.
3. The original implementation assumed Supabase Postgres and a service-role key. It now uses Neon Postgres for application data and Supabase only for cookie-backed magic-link Auth.
4. The PostCSS config used Autoprefixer without declaring it, and generated/local files had no ignore rules. Both are corrected.
5. The original migration attempted to register Supabase Realtime tables. That does not apply to Neon; an SSE or polling transport remains required for live dashboard updates.
6. The previous approval update policy allowed an approval request to be rewritten while approving. The follow-up migration removes direct client updates and adds an atomic decision RPC.
7. Assistant task requests now publish an idempotent `ignite/task.created` event to Inngest, and the App Router exposes the registered worker endpoint at `/api/inngest`.
8. DevBot gathers bounded GitHub context, filters credential/config paths and redacts common secret patterns, validates a Gemini/GPT-4o structured plan, and gates execution behind approval. Approved changes execute in E2B; GitHub PR creation creates a separate approval request, and merges check the exact approved action and head SHA. WhatsApp inbound approvals use Twilio signature validation, verified sender enrollment, and MessageSid dedupe.

### Still required before production traffic

- Configure Supabase Auth magic-link settings and SMTP in the project. The local login, callback, and session middleware are implemented.
- Replace representative dashboard content with tenant-scoped Neon queries and loading/empty/error states. Current metrics and project status are placeholders and must not be presented as live data.
- Configure the GitHub App in GitHub and add its credentials to `.env.local`. The signed installation and repo import routes are implemented; GitHub webhook routes remain outstanding. Protect the default branch in GitHub and do not use a PAT.
- Add cancellation and richer durable stage checkpoints; current task planning and approval functions use two retries and persist task/approval outcomes.
- Configure safe dependency provisioning for project-specific test scripts. The sandbox currently has no internet and verifies `git diff --check`; it does not run the repository's test suite.
- Add a phone enrollment verification UI. Until then, seed `approval_phone_allowlist` with a verified E.164 number using the Neon database owner role.
- Configure the approved WhatsApp Content template SID and public webhook URL; outbound messages are only sent using that pre-approved template.
- Add audit logging for approval and merge decisions, retention rules for repository/model data, and operational alerts. Keep secrets out of task payloads and model context.
- Apply and review `db/migrations` against the target Neon Postgres version. The tenant migration relies on PostgreSQL's column-list form of `ON DELETE SET NULL`.
- Configure Supabase Auth Site URL, allowed callback URL, and production SMTP; configure Neon `DATABASE_URL` with an application role that does not have `BYPASSRLS`.

## Rollout order

1. Apply Neon migrations and configure Supabase Auth, GitHub App, Inngest, Gemini/OpenAI, E2B, and Twilio credentials.
2. Protect the repository default branch and add verified reviewer phone rows.
3. Create a DevBot task, review its plan, approve execution, inspect the PR and checks, then approve the merge in Ignite Alpha or through the signed Twilio webhook.
4. Add cancellation, a verified phone enrollment flow, richer test provisioning, GitHub webhooks, and production alerting.
5. Add Business Analyst, AdBot, and SocialBot workflows with their channel-specific approval and publishing integrations.

This repository is currently a foundation and dashboard shell, not a production-ready autonomous agent platform. The source specification supplied so far ends during the business profile example; later feature flows and acceptance criteria should be appended before those parts are implemented.
