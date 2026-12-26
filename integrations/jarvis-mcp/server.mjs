import { createInterface } from "node:readline";

const apiBase = process.env.IGNITE_ALPHA_URL?.replace(/\/$/, "");
const apiToken = process.env.IGNITE_ALPHA_API_TOKEN;

if (!apiBase || !apiToken) {
  console.error("Set IGNITE_ALPHA_URL and IGNITE_ALPHA_API_TOKEN before starting the Ignite Jarvis MCP adapter.");
  process.exit(1);
}

const tools = [
  {
    name: "ignite_create_task",
    description: "Create a task for an Ignite Alpha agent in the configured workspace.",
    inputSchema: {
      type: "object",
      properties: {
        agent: { type: "string", enum: ["devbot", "adbot", "socialbot", "business_analyst"] },
        title: { type: "string", minLength: 1, maxLength: 160 },
        prompt: { type: "string", minLength: 1, maxLength: 12000 },
        repositoryId: { type: "string", format: "uuid" },
      },
      required: ["agent", "title", "prompt"],
      additionalProperties: false,
    },
  },
  {
    name: "ignite_list_tasks",
    description: "List the latest 25 tasks in the configured Ignite Alpha workspace.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "ignite_get_task",
    description: "Read status and result for a task in the configured Ignite Alpha workspace.",
    inputSchema: {
      type: "object",
      properties: { taskId: { type: "string", format: "uuid" } },
      required: ["taskId"],
      additionalProperties: false,
    },
  },
];

function reply(id, result) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
}

function fail(id, code, message) {
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } })}\n`);
}

async function callApi(path, method = "GET", body) {
  const response = await fetch(`${apiBase}/api/assistant/v1${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${apiToken}`,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => ({ error: `Ignite Alpha returned HTTP ${response.status}.` }));
  if (!response.ok) throw new Error(typeof result.error === "string" ? result.error : `Ignite Alpha returned HTTP ${response.status}.`);
  return result;
}

function objectValue(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
}

async function handle(message) {
  if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") return;
  const hasId = Object.hasOwn(message, "id");
  const id = message.id;
  const params = objectValue(message.params);

  if (message.method === "initialize") {
    reply(id, {
      protocolVersion: "2025-03-26",
      capabilities: { tools: {} },
      serverInfo: { name: "ignite-alpha-jarvis", version: "1.0.0" },
    });
    return;
  }
  if (message.method === "notifications/initialized" || message.method === "notifications/cancelled") return;
  if (message.method === "ping") {
    if (hasId) reply(id, {});
    return;
  }
  if (message.method === "tools/list") {
    reply(id, { tools });
    return;
  }
  if (message.method !== "tools/call") {
    if (hasId) fail(id, -32601, "Method not found.");
    return;
  }

  const toolName = params.name;
  const args = objectValue(params.arguments);
  if (typeof toolName !== "string") {
    fail(id, -32602, "Tool name is required.");
    return;
  }

  try {
    let result;
    if (toolName === "ignite_create_task") {
      if (typeof args.agent !== "string" || typeof args.title !== "string" || typeof args.prompt !== "string") {
        throw new Error("agent, title, and prompt are required.");
      }
      result = await callApi("/tasks", "POST", {
        agent: args.agent,
        title: args.title,
        prompt: args.prompt,
        ...(typeof args.repositoryId === "string" ? { repositoryId: args.repositoryId } : {}),
      });
    } else if (toolName === "ignite_list_tasks") {
      result = await callApi("/tasks");
    } else if (toolName === "ignite_get_task") {
      if (typeof args.taskId !== "string") throw new Error("taskId is required.");
      result = await callApi(`/tasks/${encodeURIComponent(args.taskId)}`);
    } else {
      fail(id, -32602, "Unknown Ignite Alpha tool.");
      return;
    }
    reply(id, { content: [{ type: "text", text: JSON.stringify(result) }], isError: false });
  } catch (error) {
    const messageText = error instanceof Error ? error.message : "Ignite Alpha request failed.";
    reply(id, { content: [{ type: "text", text: messageText }], isError: true });
  }
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
  if (!line.trim()) continue;
  try {
    await handle(JSON.parse(line));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Invalid MCP input.");
  }
}
