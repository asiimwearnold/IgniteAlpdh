import "server-only";
import { zodToJsonSchema } from "zod-to-json-schema";
import type { z } from "zod";
import { MODEL_ROUTING, type AgentName, type LLMRequest } from "@/lib/agents/contracts";

type GeminiResponse = {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  error?: { message?: string };
};

type ChatCompletionResponse = {
  choices?: Array<{ message?: { content?: string | null } }>;
  error?: { message?: string };
};

function parseOutput<TSchema extends z.ZodType>(schema: TSchema, raw: string): z.infer<TSchema> {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error("The model returned invalid JSON.");
  }
  const result = schema.safeParse(json);
  if (!result.success) throw new Error("The model response did not match the required output schema.");
  return result.data;
}

function maxOutputTokens<TSchema extends z.ZodType>(request: LLMRequest<TSchema>) {
  return Math.min(8_192, Math.max(256, Math.floor(request.maxOutputTokens)));
}

async function generateGemini<TSchema extends z.ZodType>(
  model: string,
  apiKey: string,
  request: LLMRequest<TSchema>,
): Promise<z.infer<TSchema>> {
  const schema = zodToJsonSchema(request.schema, { target: "jsonSchema7" });
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
    signal: AbortSignal.timeout(90_000),
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: request.system }] },
      contents: [{ role: "user", parts: [{ text: request.input }] }],
      generationConfig: {
        responseMimeType: "application/json",
        responseJsonSchema: schema,
        maxOutputTokens: maxOutputTokens(request),
      },
    }),
  });
  const payload = await response.json() as GeminiResponse;
  if (!response.ok) throw new Error(payload.error?.message ?? `Gemini request failed (${response.status}).`);
  const output = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("");
  if (!output) throw new Error("Gemini returned no structured output.");
  return parseOutput(request.schema, output);
}

async function generateOpenAICompatible<TSchema extends z.ZodType>(
  endpoint: string,
  apiKey: string,
  model: string,
  request: LLMRequest<TSchema>,
  headers: Record<string, string> = {},
): Promise<z.infer<TSchema>> {
  const schema = zodToJsonSchema(request.schema, { target: "jsonSchema7" });
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json", ...headers },
    signal: AbortSignal.timeout(90_000),
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: request.system },
        { role: "user", content: request.input },
      ],
      max_tokens: maxOutputTokens(request),
      response_format: {
        type: "json_schema",
        json_schema: { name: "agent_task_result", strict: true, schema },
      },
    }),
  });
  const payload = await response.json() as ChatCompletionResponse;
  if (!response.ok) throw new Error(payload.error?.message ?? `Model request failed (${response.status}).`);
  const output = payload.choices?.[0]?.message?.content;
  if (!output) throw new Error("The model returned no structured output.");
  return parseOutput(request.schema, output);
}

async function generateWithModel<TSchema extends z.ZodType>(
  model: string,
  request: LLMRequest<TSchema>,
): Promise<z.infer<TSchema>> {
  if (model.startsWith("gemini-")) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("GEMINI_API_KEY is not configured.");
    return generateGemini(model, key, request);
  }
  if (model.startsWith("gpt-")) {
    const key = process.env.OPENAI_API_KEY;
    if (!key) throw new Error("OPENAI_API_KEY is not configured.");
    return generateOpenAICompatible("https://api.openai.com/v1/chat/completions", key, model, request);
  }
  if (model.startsWith("claude-")) {
    const key = process.env.OPENROUTER_API_KEY;
    if (!key) throw new Error("OPENROUTER_API_KEY is not configured.");
    return generateOpenAICompatible(
      "https://openrouter.ai/api/v1/chat/completions",
      key,
      `anthropic/${model}`,
      request,
      { "http-referer": "https://ignitealpha.online", "x-title": "Ignite Alpha" },
    );
  }
  throw new Error(`No model adapter is registered for ${model}.`);
}

export async function generateForAgent<TSchema extends z.ZodType>(
  agent: AgentName,
  request: LLMRequest<TSchema>,
): Promise<z.infer<TSchema>> {
  const route = MODEL_ROUTING[agent as keyof typeof MODEL_ROUTING];
  if (!route) throw new Error(`No model route is configured for ${agent}.`);
  const estimatedContextTokens = Math.ceil((request.system.length + request.input.length) / 4);
  if (estimatedContextTokens > route.maxContextTokens) {
    throw new Error(`Task input exceeds the ${route.maxContextTokens.toLocaleString()} token context budget for ${agent}.`);
  }

  try {
    return await generateWithModel(route.primary, request);
  } catch (primaryError) {
    try {
      return await generateWithModel(route.fallback, request);
    } catch (fallbackError) {
      const primaryMessage = primaryError instanceof Error ? primaryError.message : "Primary provider failed.";
      const fallbackMessage = fallbackError instanceof Error ? fallbackError.message : "Fallback provider failed.";
      throw new Error(`Primary and fallback model requests failed. Primary: ${primaryMessage} Fallback: ${fallbackMessage}`);
    }
  }
}
