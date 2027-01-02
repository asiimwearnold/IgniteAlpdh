# Jarvis voice integration

Ignite Alpha exposes a small HTTPS API for a local Jarvis MCP adapter. The API token belongs to one Ignite workspace and the user who created it. It can only create tasks and read their status. It cannot approve an action, merge a pull request, or access GitHub credentials.

## Create a connection

1. Sign in to Ignite Alpha and open **Integrations → Connect Jarvis voice assistant** (or visit `/integrations`).
2. Select the workspace, name the connection, and create a token.
3. Copy the token into the local MCP adapter's secret/environment configuration. Do not put it in a prompt, source control, or a shared Jarvis configuration.
4. Revoke it on the same page if the device is lost or the token is exposed.

Before opening the page, run `db/migrations/20241023000000_assistant_api_credentials.sql` against the Neon database. Also grant the existing application role `SELECT, INSERT, UPDATE, DELETE` on `public.integration_credentials`, matching the grants already applied to the other application tables.

Ignite stores only a SHA-256 hash of the full random token. The full token is shown once. Connections are workspace-scoped, so a token cannot name another workspace or repository.

## API contract

Base path: `https://<your-ignite-host>/api/assistant/v1`

Send `Authorization: Bearer <token>` on every request.

### Create a task

`POST /tasks`

```json
{
  "agent": "devbot",
  "title": "Investigate the checkout error",
  "prompt": "Inspect the checkout flow and summarize the likely cause.",
  "repositoryId": "optional-linked-repository-uuid"
}
```

Allowed agents are `devbot`, `adbot`, `socialbot`, and `business_analyst`. A repository, if supplied, must already be linked to the token's workspace. The API returns `202` with the stored task and `execution: "not_configured"` until Inngest workers are installed.

### Read recent tasks

`GET /tasks` returns the latest 25 tasks in the token's workspace.

### Read one task

`GET /tasks/<task-uuid>` returns status and result for one task in the token's workspace.

## Connect the local MCP adapter

This repository includes a dependency-free stdio adapter at `integrations/jarvis-mcp/server.mjs`. In Jarvis Settings, add a local/stdio MCP server with command `node`, argument `<absolute path to this repository>/integrations/jarvis-mcp/server.mjs`, and these environment variables:

```text
IGNITE_ALPHA_URL=https://<your-ignite-host>
IGNITE_ALPHA_API_TOKEN=<token copied from the Integrations page>
```

Restart Jarvis after adding the server. The adapter sends the bearer token only to `IGNITE_ALPHA_URL` and exposes three narrow tools:

- `ignite_create_task(agent, title, prompt, repositoryId?)` → `POST /tasks`
- `ignite_list_tasks()` → `GET /tasks`
- `ignite_get_task(taskId)` → `GET /tasks/<taskId>`

The adapter should keep the bearer token in its local secret store, send it only to the configured Ignite host, and return task IDs/statuses to Jarvis. Keep spoken task creation separate from approval: voice can ask the user to open the Ignite approval page, but must never change an approval or merge a PR.

## Business analyst worker

`business_analyst` tasks require a `repositoryId` and run through Inngest (`/api/inngest`). Set `LLM_API_KEY`, `LLM_BASE_URL` (the OpenAI-compatible base URL of your provider) and `LLM_MODEL`. Locally, set `INNGEST_DEV=1` and run `npx inngest-cli@latest dev -u http://localhost:3000/api/inngest`. In production, set `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY`. The worker sends selected repository files to your model provider. The other agents have no worker yet, and the notes below apply to them.

## Current boundary

The API bridge and credential management are implemented. This repository does not yet contain the Inngest agent worker functions, so newly submitted tasks are persisted as `queued` but are not executed. Jarvis voice conversations work independently in Jarvis; this API makes Ignite task tools available to a local adapter. Once the workers exist, task submission should publish a durable Inngest event using the task ID as its idempotency key.
