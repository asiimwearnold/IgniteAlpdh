# Ignite Alpha architecture review

## Target system

```mermaid
flowchart LR
  B[Browser] -->|magic-link session| N[Next.js App Router]
  N -->|user JWT + RLS| S[(Supabase Postgres)]
  N -->|signed event| I[Inngest]
  I -->|short state writes| S
  I --> G[GitHub App]
  I --> L[LLM adapters]
  I --> E[SandboxProvider / E2B]
  I --> T[Twilio WhatsApp]
  T -->|signed webhook| N
  G -->|signed webhook| N
```

Next.js handles authenticated UI, short requests, and webhook ingress. Inngest owns durable orchestration and retries. E2B owns all repository code execution. No AI call, clone, build, or test command runs inside a Next.js request. Supabase is the source of truth for tenant membership, task state, approvals, and profile versions. Realtime is a UI transport only; RLS is still the authorization boundary.

## Important decisions

- **Tenant integrity is enforced twice.** RLS checks membership, and composite foreign keys keep a task, approval, profile, and repository in the same organization even for privileged worker writes.
- **Organization bootstrap is atomic.** `create_organization` writes the organization and owner membership in one transaction, avoiding an inaccessible tenant.
- **Privileged credentials stay on the server.** Browser/server session clients use the anon key and user cookies. The service role client is isolated in a `server-only` module and is reserved for verified webhooks and workers.
- **Approval is a durable capability.** Store the exact action in an approval row. A merge handler must require both the requested `approval_id` and `status = 'approved'`, verify org/task/repository identity, and only then call the GitHub App. Never trust a WhatsApp body or callback URL as approval on its own.
- **Approval decisions cannot mutate the action.** Browser clients have no direct update grant on approvals. `decide_approval` locks a pending row, verifies membership and expiry, and only writes the decision fields.
- **External work is idempotent.** Give each task a stable idempotency key, use Inngest event IDs, and keep a unique `MessageSid` inbox record. Webhook signature verification happens before parsing side effects; sender allowlisting happens before approval actions.
- **Profiles are evidence-backed.** Keep structured claims, confidence, source paths, and a version. Discovery filters generated directories before reading files and summarizes bounded chunks for repositories over 2,000 files.
- **Models are adapters, not business logic.** Validate structured output with a schema and route primary-to-fallback on provider errors. Keep context-token budget separate from output-token limits and enforce per-agent budgets before calling providers.

## Review findings and current state

### Fixed in this pass

1. Cross-organization references could be created by service-role code because foreign keys checked IDs but not matching `org_id`. The follow-up migration adds composite tenant foreign keys.
2. There was no supported first-organization path. The migration adds an authenticated atomic bootstrap RPC.
3. Supabase browser, cookie-backed server, and service-role clients had not been separated. Typed construction helpers now establish that boundary.
4. The PostCSS config used Autoprefixer without declaring it, and generated/local files had no ignore rules. Both are corrected.
5. Realtime was in the architecture but tasks and approvals were not added to its publication. The migration adds them idempotently.
6. The previous approval update policy allowed an approval request to be rewritten while approving. The follow-up migration removes direct client updates and adds an atomic decision RPC.

### Still required before production traffic

- Build magic-link login, callback, and session refresh middleware; enforce auth on private routes.
- Replace representative dashboard content with tenant-scoped Supabase queries and loading/empty/error states. Current metrics and project status are placeholders and must not be presented as live data.
- Implement a GitHub App installation and signed webhook routes. Validate installation/repository ownership and branch protection. Do not use a PAT.
- Implement durable Inngest functions for discovery and each agent stage, including cancellation, retry policy, timeouts, and compensation for external side effects.
- Implement actual Gemini/OpenAI/OpenRouter adapters and the E2B provider. Apply the 2 vCPU, 4 GB, 10-minute and explicit env allowlist limits at provider creation, not just at the interface.
- Implement Twilio signature validation, sender enrollment, SID dedupe, approved template sends, and an approval link bound to a pending approval ID.
- Add audit logging for approval and merge decisions, retention rules for repository/model data, and operational alerts. Keep secrets out of task payloads and model context.
- Apply and review both migrations against the target Supabase Postgres version. The second migration relies on PostgreSQL's column-list form of `ON DELETE SET NULL`.

## Rollout order

1. Provision Supabase, magic-link auth, migrations, and org bootstrap.
2. Add GitHub App install flow and read-only discovery; verify profile evidence and tenant boundaries.
3. Add Inngest workers and sandbox-backed DevBot tasks; initially create PRs only.
4. Add approval UI and verified Twilio links; gate every merge on the approval row.
5. Add marketing/social adapters and approved publishing channels after auditing opt-in and template requirements.

This repository is currently a foundation and dashboard shell, not a production-ready autonomous agent platform. The source specification supplied so far ends during the business profile example; later feature flows and acceptance criteria should be appended before those parts are implemented.
